import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { assertRole } from "../lib/roles";
import { assertTenantActive } from "../lib/tenantStatus";
import {
  CheckoutRequest,
  PromotionDoc,
  LoyaltyConfig,
  CustomerPackageDoc,
  GiftCardDoc,
} from "../lib/types";

/**
 * Front-desk / stylist checkout — Section 7.2 and 9 of the requirements
 * doc: itemized ticket (services + products + tips + tax), discounts/promo
 * codes, package-session redemption, gift-card payment, active-membership
 * discount, split payment across methods, retail stock decrement, loyalty
 * points award, a digital receipt emailed to the customer, and marking the
 * appointment completed. One transaction so stock, package sessions,
 * gift-card balances and points can never drift from the recorded sale.
 */
export const checkoutTicket = onCall(
  { region: "us-central1" },
  async (request) => {
    assertRole(request, (request.data as CheckoutRequest).tenantId, [
      "owner",
      "manager",
      "staff",
      "receptionist",
    ]);

    const data = request.data as CheckoutRequest;
    if (!data.lineItems?.length) {
      throw new HttpsError("invalid-argument", "A ticket needs at least one line item.");
    }
    await assertTenantActive(data.tenantId);

    // A service redeemed from a purchased package is covered in full —
    // subtract its price from the subtotal rather than charging for it.
    const redeemedLineItem = data.packageRedemption
      ? data.lineItems.find(
          (li) => li.kind === "service" && li.refId === data.packageRedemption!.serviceLineItemRefId
        )
      : undefined;
    const packageCoveredAmount = redeemedLineItem ? redeemedLineItem.unitPrice * redeemedLineItem.quantity : 0;

    const rawSubtotal = data.lineItems.reduce((sum, li) => sum + li.unitPrice * li.quantity, 0);
    const subtotal = rawSubtotal - packageCoveredAmount;

    let discount = data.discountFlat ?? 0;
    if (data.discountPercent) discount += subtotal * (data.discountPercent / 100);

    let promoRef: FirebaseFirestore.DocumentReference | null = null;
    if (data.promoCode) {
      const promoSnap = await db
        .collection("tenants")
        .doc(data.tenantId)
        .collection("promotions")
        .where("code", "==", data.promoCode)
        .limit(1)
        .get();
      if (promoSnap.empty) {
        throw new HttpsError("not-found", "Promo code not found.");
      }
      const promo = promoSnap.docs[0].data() as PromotionDoc;
      const now = admin.firestore.Timestamp.now();
      if (now < promo.validFrom || now > promo.validTo || promo.usageCount >= promo.usageLimit) {
        throw new HttpsError("failed-precondition", "That promo code is no longer valid.");
      }
      // Per-customer usage cap (Section 12) — counts this customer's past
      // tickets that used this code. Reads before the transaction below
      // since it's a plain count, not part of the atomic stock/points write.
      if (promo.perCustomerLimit && data.customerId) {
        const priorUses = await db
          .collection("payments")
          .where("tenantId", "==", data.tenantId)
          .where("customerId", "==", data.customerId)
          .where("promoCode", "==", data.promoCode)
          .where("status", "in", ["succeeded", "partially_refunded"])
          .get();
        if (priorUses.size >= promo.perCustomerLimit) {
          throw new HttpsError("failed-precondition", "You've already used this promo code the maximum number of times.");
        }
      }
      discount += promo.discountType === "percent" ? subtotal * (promo.value / 100) : promo.value;
      promoRef = promoSnap.docs[0].ref;
    }

    // Active-membership discount (Section 9/12) — applied automatically,
    // on top of any promo code, if the customer holds one for this tenant.
    let membershipDiscountPercent = 0;
    if (data.customerId) {
      const membershipSnap = await db
        .collection("customerMemberships")
        .where("tenantId", "==", data.tenantId)
        .where("customerId", "==", data.customerId)
        .where("status", "==", "active")
        .limit(1)
        .get();
      if (!membershipSnap.empty) {
        const membershipDoc = await db
          .collection("tenants")
          .doc(data.tenantId)
          .collection("memberships")
          .doc(membershipSnap.docs[0].data().membershipId)
          .get();
        membershipDiscountPercent = membershipDoc.data()?.discountPercent ?? 0;
      }
    }
    discount += subtotal * (membershipDiscountPercent / 100);

    const taxable = Math.max(0, subtotal - discount);
    const tax = taxable * (data.taxRatePercent / 100);
    const total = taxable + tax + (data.tip ?? 0);

    const paymentsTotal = data.payments.reduce((s, p) => s + p.amount, 0);
    if (Math.abs(paymentsTotal - total) > 0.01) {
      throw new HttpsError(
        "invalid-argument",
        `Payments (${paymentsTotal.toFixed(2)}) don't match the ticket total (${total.toFixed(2)}).`
      );
    }

    const giftCardPayments = data.payments.filter((p) => p.method === "gift_card");
    for (const gp of giftCardPayments) {
      if (!gp.giftCardCode) {
        throw new HttpsError("invalid-argument", "A gift-card payment needs a code.");
      }
    }

    const ticketId = await db.runTransaction(async (tx) => {
      // --- READS (Firestore transactions require every read before any write) ---
      const productLineItems = data.lineItems.filter((li) => li.kind === "product");
      const productRefs = productLineItems.map((li) =>
        db.collection("tenants").doc(data.tenantId).collection("products").doc(li.refId)
      );

      const customerPackageRef = data.packageRedemption
        ? db.collection("customerPackages").doc(data.packageRedemption.customerPackageId)
        : null;

      const giftCardSnaps = await Promise.all(
        giftCardPayments.map(async (gp) => {
          const q = await db
            .collection("giftCards")
            .where("tenantId", "==", data.tenantId)
            .where("code", "==", gp.giftCardCode)
            .limit(1)
            .get();
          return q.empty ? null : q.docs[0];
        })
      );

      const [productSnaps, tenantSnap, customerPackageSnap] = await Promise.all([
        Promise.all(productRefs.map((r) => tx.get(r))),
        tx.get(db.collection("tenants").doc(data.tenantId)),
        customerPackageRef ? tx.get(customerPackageRef) : Promise.resolve(null),
      ]);

      // --- VALIDATION (no writes yet) ---
      productSnaps.forEach((snap, i) => {
        const li = productLineItems[i];
        const current = snap.data()?.stockLevel ?? 0;
        if (current < li.quantity) {
          throw new HttpsError("failed-precondition", `Not enough stock for ${li.name}.`);
        }
      });

      if (data.packageRedemption) {
        const pkg = customerPackageSnap?.data() as CustomerPackageDoc | undefined;
        if (!pkg || pkg.customerId !== data.customerId) {
          throw new HttpsError("not-found", "Package not found for this customer.");
        }
        if (pkg.sessionsRemaining <= 0) {
          throw new HttpsError("failed-precondition", "No sessions remaining on this package.");
        }
        if (pkg.expiresAt.toDate() < new Date()) {
          throw new HttpsError("failed-precondition", "This package has expired.");
        }
      }

      giftCardSnaps.forEach((snap, i) => {
        const gp = giftCardPayments[i];
        if (!snap) throw new HttpsError("not-found", `Gift card ${gp.giftCardCode} not found.`);
        const card = snap.data() as GiftCardDoc;
        if (card.status !== "active" || card.balance < gp.amount) {
          throw new HttpsError("failed-precondition", `Gift card ${gp.giftCardCode} has insufficient balance.`);
        }
      });

      const loyalty = (tenantSnap.data()?.loyalty as LoyaltyConfig | undefined) ?? {
        pointsPerCurrencyUnit: 0.1,
        redemptionValuePerPoint: 1,
      };
      const pointsEarned = Math.floor(taxable * loyalty.pointsPerCurrencyUnit);

      // --- WRITES ---
      productSnaps.forEach((snap, i) => {
        const li = productLineItems[i];
        const current = snap.data()?.stockLevel ?? 0;
        tx.update(snap.ref, { stockLevel: current - li.quantity });
      });

      if (promoRef) {
        tx.update(promoRef, { usageCount: admin.firestore.FieldValue.increment(1) });
      }

      if (customerPackageRef && customerPackageSnap) {
        const pkg = customerPackageSnap.data() as CustomerPackageDoc;
        tx.update(customerPackageRef, { sessionsRemaining: pkg.sessionsRemaining - 1 });
      }

      giftCardSnaps.forEach((snap, i) => {
        if (!snap) return;
        const gp = giftCardPayments[i];
        const card = snap.data() as GiftCardDoc;
        const newBalance = card.balance - gp.amount;
        tx.update(snap.ref, {
          balance: newBalance,
          status: newBalance <= 0 ? "depleted" : "active",
        });
      });

      if (data.customerId && (pointsEarned > 0 || (data.staffId && data.staffId !== "any"))) {
        const customerRef = db.collection("customers").doc(data.customerId);
        const customerUpdate: Record<string, unknown> = {};
        if (pointsEarned > 0) {
          customerUpdate.loyaltyPoints = admin.firestore.FieldValue.increment(pointsEarned);
        }
        // Section 17's data model: `preferredStylistId`. Kept per-tenant
        // since one customer can visit several salons — this is what
        // BookingPage.tsx reads back to default the stylist picker.
        if (data.staffId && data.staffId !== "any") {
          customerUpdate[`preferredStylistByTenant.${data.tenantId}`] = data.staffId;
        }
        tx.set(customerRef, customerUpdate, { merge: true });
      }

      const ticketRef = db.collection("payments").doc();
      tx.set(ticketRef, {
        tenantId: data.tenantId,
        branchId: data.branchId,
        appointmentId: data.appointmentId ?? null,
        customerId: data.customerId,
        staffId: data.staffId,
        lineItems: data.lineItems,
        packageRedemption: data.packageRedemption ?? null,
        promoCode: data.promoCode ?? null,
        subtotal,
        discount,
        membershipDiscountPercent,
        tax,
        tip: data.tip ?? 0,
        total,
        pointsEarned,
        payments: data.payments,
        status: "succeeded",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      if (data.appointmentId) {
        tx.update(db.collection("appointments").doc(data.appointmentId), {
          status: "completed",
          paymentStatus: "paid",
        });
      }

      return ticketRef.id;
    });

    // Digital receipt, emailed — Section 9 of the requirements doc
    // ("Invoicing: digital receipt/invoice generated per transaction,
    // emailed and stored in customer's booking history"). The ticket
    // itself (`payments/{ticketId}`, just written above) IS the stored
    // record; this just also emails it, through the same `notifications`
    // dispatcher every other channel in this app uses (see
    // notifications/dispatcher.ts) rather than calling SendGrid directly
    // from here. A missing/invalid email just fails that one notification
    // doc — it never blocks or fails the checkout itself.
    await db.collection("notifications").add({
      userId: data.customerId,
      channel: "email",
      type: "receipt",
      subject: "Your receipt",
      message: formatReceiptEmail({ ticketId, data, subtotal, discount, tax, total }),
      status: "queued",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return { ticketId, subtotal, discount, tax, total };
  }
);

function formatReceiptEmail(params: {
  ticketId: string;
  data: CheckoutRequest;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
}): string {
  const { ticketId, data, subtotal, discount, tax, total } = params;
  const lines = data.lineItems
    .map((li) => `  ${li.quantity} x ${li.name} — $${(li.unitPrice * li.quantity).toFixed(2)}`)
    .join("\n");
  return [
    "Thanks for your visit! Here's your receipt.",
    "",
    lines,
    "",
    `Subtotal: $${subtotal.toFixed(2)}`,
    discount > 0 ? `Discount: -$${discount.toFixed(2)}` : null,
    `Tax: $${tax.toFixed(2)}`,
    data.tip ? `Tip: $${data.tip.toFixed(2)}` : null,
    `Total: $${total.toFixed(2)}`,
    "",
    `Receipt #${ticketId}`,
  ]
    .filter((line) => line !== null)
    .join("\n");
}
