import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { assertRole } from "../lib/roles";
import { writeAuditLog } from "../lib/auditLog";
import { getStripe, stripeSecretKey } from "./stripe";

/**
 * Refunds a payment, in full or in part — Section 9/15 of the requirements
 * doc. `amount` is optional; omit it (or pass the full remaining amount)
 * for a full refund. Cumulative refunds are tracked on the ticket so it
 * can be partially refunded more than once, up to its total.
 *
 * Two payment shapes exist in the `payments` collection:
 *  - An appointment deposit/payment (has `gatewayRef`, a Stripe PaymentIntent
 *    id) — refunded for real through the Stripe API, which natively
 *    supports a partial `amount`.
 *  - A `checkoutTicket` sale (card/cash/gift_card recorded for bookkeeping,
 *    no Stripe PaymentIntent was ever created for it) — "refunded" here
 *    means reversing our own records; actually returning the customer's
 *    money for a card/cash sale is the front desk's job outside this app.
 *    The bookkeeping reversal (stock, package session, gift-card balance)
 *    is inherently all-or-nothing — there's no sane per-dollar allocation
 *    of "which unit of stock un-sells" — so it only runs once the
 *    cumulative refund reaches the ticket's full total; a partial refund
 *    before that just records the amount and prorates the loyalty-points
 *    clawback (the one piece that scales cleanly with the dollar amount).
 */
export interface RefundPlan {
  ticketTotal: number;
  alreadyRefunded: number;
  remaining: number;
  refundAmount: number;
  newRefundedTotal: number;
  isFullRefund: boolean;
  newStatus: "refunded" | "partially_refunded";
  pointsToClaw: number;
}

/**
 * Pure refund-math core of `refundPayment`, split out so it can be unit
 * tested without a live Firestore/Stripe (see
 * `functions/src/__tests__/refundPayment.test.ts`). Throws the same
 * `HttpsError`s the callable would for an invalid amount or an
 * already-fully-refunded ticket; the callable itself does only I/O once
 * this plan is computed.
 */
export function computeRefundPlan(params: {
  ticketTotal: number;
  alreadyRefunded: number;
  requestedAmount?: number;
  pointsEarned?: number;
}): RefundPlan {
  const { ticketTotal, requestedAmount, pointsEarned } = params;
  const alreadyRefunded = params.alreadyRefunded ?? 0;
  const remaining = Math.round((ticketTotal - alreadyRefunded) * 100) / 100;
  if (remaining <= 0) {
    throw new HttpsError("failed-precondition", "Nothing left to refund on this payment.");
  }

  const refundAmount =
    requestedAmount != null ? Math.round(requestedAmount * 100) / 100 : remaining;
  if (refundAmount <= 0 || refundAmount > remaining + 0.01) {
    throw new HttpsError(
      "invalid-argument",
      `Refund amount must be between 0.01 and ${remaining.toFixed(2)} (what's left on this ticket).`
    );
  }

  const newRefundedTotal = Math.round((alreadyRefunded + refundAmount) * 100) / 100;
  const isFullRefund = newRefundedTotal >= ticketTotal - 0.01;
  const newStatus = isFullRefund ? "refunded" : "partially_refunded";
  const pointsToClaw = pointsEarned ? Math.floor(pointsEarned * (refundAmount / ticketTotal)) : 0;

  return {
    ticketTotal,
    alreadyRefunded,
    remaining,
    refundAmount,
    newRefundedTotal,
    isFullRefund,
    newStatus,
    pointsToClaw,
  };
}

export const refundPayment = onCall(
  { secrets: [stripeSecretKey], region: "us-central1" },
  async (request) => {
    const { ticketId, amount, reason } = request.data as { ticketId: string; amount?: number; reason?: string };
    if (!ticketId) throw new HttpsError("invalid-argument", "Missing ticketId.");

    const ticketRef = db.collection("payments").doc(ticketId);
    const ticketSnap = await ticketRef.get();
    if (!ticketSnap.exists) throw new HttpsError("not-found", "Payment not found.");
    const ticket = ticketSnap.data()!;

    const actorUid = assertRole(request, ticket.tenantId, ["owner", "manager"]);

    if (ticket.status === "refunded") {
      throw new HttpsError("failed-precondition", "This payment was already refunded in full.");
    }

    const ticketTotal: number = ticket.total ?? (ticket.amount ? ticket.amount / 100 : 0);
    const plan = computeRefundPlan({
      ticketTotal,
      alreadyRefunded: ticket.refundedAmount ?? 0,
      requestedAmount: amount,
      pointsEarned: ticket.pointsEarned,
    });
    const { refundAmount, newRefundedTotal, isFullRefund, newStatus } = plan;

    if (ticket.gatewayRef) {
      // Appointment payment — real Stripe refund, which handles a partial
      // `amount` (in the currency's smallest unit) natively.
      const stripe = getStripe(stripeSecretKey.value());
      await stripe.refunds.create({
        payment_intent: ticket.gatewayRef as string,
        amount: Math.round(refundAmount * 100),
      });
      await ticketRef.update({
        status: newStatus,
        refundedAmount: newRefundedTotal,
        refundedAt: admin.firestore.FieldValue.serverTimestamp(),
        refundedBy: actorUid,
        refundReason: reason ?? null,
      });
      if (ticket.appointmentId && isFullRefund) {
        await db.collection("appointments").doc(ticket.appointmentId).update({
          paymentStatus: "refunded",
        });
      }
    } else {
      // Checkout-ticket sale — reverse our own bookkeeping; no live
      // PaymentIntent exists for card/cash tickets taken at checkout.
      // Loyalty points are clawed back proportionally to the refunded
      // amount; stock/package/gift-card reversal only happens on the
      // refund that brings the ticket to fully refunded (see doc comment).
      const pointsToClaw = plan.pointsToClaw;

      await db.runTransaction(async (tx) => {
        let productSnaps: FirebaseFirestore.DocumentSnapshot[] = [];
        let productRefs: Array<{ ref: FirebaseFirestore.DocumentReference; quantity: number }> = [];
        let customerPackageSnap: FirebaseFirestore.DocumentSnapshot | null = null;
        let giftCardSnaps: Array<FirebaseFirestore.QueryDocumentSnapshot | null> = [];
        let giftCardPayments: Array<{ method: string; amount: number; giftCardCode?: string }> = [];

        if (isFullRefund) {
          // --- reads (only needed for the full-reversal path) ---
          const lineItems = (ticket.lineItems ?? []) as Array<{ kind: string; refId: string; quantity: number }>;
          productRefs = lineItems
            .filter((li) => li.kind === "product")
            .map((li) => ({ ref: db.collection("tenants").doc(ticket.tenantId).collection("products").doc(li.refId), quantity: li.quantity }));
          productSnaps = await Promise.all(productRefs.map((p) => tx.get(p.ref)));

          const packageRedemption = ticket.packageRedemption as
            | { customerPackageId: string; serviceLineItemRefId: string }
            | null
            | undefined;
          customerPackageSnap = packageRedemption
            ? await tx.get(db.collection("customerPackages").doc(packageRedemption.customerPackageId))
            : null;

          giftCardPayments = ((ticket.payments ?? []) as Array<{ method: string; amount: number; giftCardCode?: string }>).filter(
            (p) => p.method === "gift_card" && p.giftCardCode
          );
          giftCardSnaps = await Promise.all(
            giftCardPayments.map(async (gp) => {
              const q = await db.collection("giftCards").where("tenantId", "==", ticket.tenantId).where("code", "==", gp.giftCardCode).limit(1).get();
              return q.empty ? null : q.docs[0];
            })
          );
        }

        // --- writes ---
        if (isFullRefund) {
          productSnaps.forEach((snap, i) => {
            if (!snap.exists) return;
            const current = snap.data()?.stockLevel ?? 0;
            tx.update(productRefs[i].ref, { stockLevel: current + productRefs[i].quantity });
          });

          if (customerPackageSnap?.exists) {
            const remainingSessions = customerPackageSnap.data()?.sessionsRemaining ?? 0;
            tx.update(customerPackageSnap.ref, { sessionsRemaining: remainingSessions + 1 });
          }

          giftCardSnaps.forEach((snap, i) => {
            if (!snap) return;
            const card = snap.data();
            tx.update(snap.ref, { balance: card.balance + giftCardPayments[i].amount, status: "active" });
          });

          if (ticket.appointmentId) {
            tx.update(db.collection("appointments").doc(ticket.appointmentId), { paymentStatus: "refunded" });
          }
        }

        if (ticket.customerId && pointsToClaw > 0) {
          tx.set(
            db.collection("customers").doc(ticket.customerId),
            { loyaltyPoints: admin.firestore.FieldValue.increment(-pointsToClaw) },
            { merge: true }
          );
        }

        tx.update(ticketRef, {
          status: newStatus,
          refundedAmount: newRefundedTotal,
          refundedAt: admin.firestore.FieldValue.serverTimestamp(),
          refundedBy: actorUid,
          refundReason: reason ?? null,
        });
      });
    }

    await writeAuditLog({
      tenantId: ticket.tenantId,
      actorUid,
      action: isFullRefund ? "payment.refunded" : "payment.partially_refunded",
      details: { ticketId, refundAmount, newRefundedTotal, ticketTotal, hadStripeRefund: !!ticket.gatewayRef, reason: reason ?? null },
    });

    return { refunded: true, fullyRefunded: isFullRefund, refundedAmount: refundAmount, totalRefunded: newRefundedTotal };
  }
);
