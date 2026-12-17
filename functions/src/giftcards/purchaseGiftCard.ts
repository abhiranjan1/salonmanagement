import { HttpsError, onCall } from "firebase-functions/v2/https";
import Stripe from "stripe";
import { db, admin } from "../lib/firebaseAdmin";
import { getStripe, stripeSecretKey } from "../payments/stripe";

/**
 * Customer (or gifter) buys a gift card — Section 9 of the requirements
 * doc. A Stripe PaymentIntent tagged `purpose: "gift_card"`; the actual
 * `giftCards` doc (with its redeemable code) is only created once payment
 * succeeds, via `onGiftCardPaymentSucceeded` from the shared webhook.
 */
export const purchaseGiftCard = onCall(
  { secrets: [stripeSecretKey], region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to buy a gift card.");

    const { tenantId, amount, recipientCustomerId } = request.data as {
      tenantId: string;
      amount: number;
      recipientCustomerId?: string;
    };
    if (!tenantId || !amount || amount <= 0) {
      throw new HttpsError("invalid-argument", "A tenant and a positive amount are required.");
    }

    const stripe = getStripe(stripeSecretKey.value());
    const intent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100),
      currency: "usd",
      metadata: {
        purpose: "gift_card",
        tenantId,
        purchaserId: uid,
        recipientCustomerId: recipientCustomerId ?? uid,
        amount: String(amount),
      },
      automatic_payment_methods: { enabled: true },
    });

    return { clientSecret: intent.client_secret };
  }
);

export async function onGiftCardPaymentSucceeded(intent: Stripe.PaymentIntent) {
  const { tenantId, recipientCustomerId, amount } = intent.metadata as {
    tenantId: string;
    recipientCustomerId: string;
    amount: string;
  };
  const value = Number(amount);
  const code = generateGiftCardCode();

  await db.collection("giftCards").add({
    tenantId,
    code,
    initialValue: value,
    balance: value,
    issuedToCustomerId: recipientCustomerId ?? null,
    status: "active",
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

function generateGiftCardCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars (0/O, 1/I)
  let code = "";
  for (let i = 0; i < 10; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}
