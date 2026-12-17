import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db } from "../lib/firebaseAdmin";
import { getStripe, stripeSecretKey } from "../payments/stripe";
import { MembershipDoc } from "../lib/types";

/**
 * Customer subscribes to a recurring membership (e.g. unlimited blowouts
 * for a monthly fee) — Section 9 of the requirements doc. Unlike a
 * one-off appointment/package/gift-card payment, a subscription is set up
 * through a Stripe Checkout Session (hosted page) rather than
 * PaymentElement, since Checkout Sessions handle the recurring-billing
 * setup (trial, proration, payment-method-on-file) for us.
 */
export const createMembershipCheckout = onCall(
  { secrets: [stripeSecretKey], region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to subscribe.");

    const { tenantId, membershipId, successUrl, cancelUrl } = request.data as {
      tenantId: string;
      membershipId: string;
      successUrl: string;
      cancelUrl: string;
    };
    if (!tenantId || !membershipId || !successUrl || !cancelUrl) {
      throw new HttpsError("invalid-argument", "Missing membership checkout details.");
    }

    const membershipSnap = await db
      .collection("tenants")
      .doc(tenantId)
      .collection("memberships")
      .doc(membershipId)
      .get();
    if (!membershipSnap.exists) throw new HttpsError("not-found", "Membership plan not found.");
    const membership = membershipSnap.data() as MembershipDoc;

    const stripe = getStripe(stripeSecretKey.value());
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: membership.stripePriceId, quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { purpose: "membership", tenantId, membershipId, customerId: uid },
      subscription_data: {
        metadata: { purpose: "membership", tenantId, membershipId, customerId: uid },
      },
    });

    return { checkoutUrl: session.url };
  }
);
