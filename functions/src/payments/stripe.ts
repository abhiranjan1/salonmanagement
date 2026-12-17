import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import Stripe from "stripe";
import { db, admin } from "../lib/firebaseAdmin";

export const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");

export function getStripe(key: string): Stripe {
  return new Stripe(key, { apiVersion: "2024-04-10" });
}

/**
 * Creates a Stripe PaymentIntent for a deposit or full payment on an
 * appointment. Card data is handled entirely by Stripe's client SDK and
 * tokenized — it never reaches our servers (Section 9/15 of the spec).
 * Package and gift-card purchases use their own callables
 * (functions/src/packages, functions/src/giftcards) which create their
 * PaymentIntent with a different `metadata.purpose`, handled below in the
 * same webhook.
 */
export const createPaymentIntent = onCall(
  { secrets: [stripeSecretKey], region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to pay.");

    const { appointmentId, amountCents, currency } = request.data as {
      appointmentId: string;
      amountCents: number;
      currency: string;
    };
    if (!appointmentId || !amountCents || !currency) {
      throw new HttpsError("invalid-argument", "Missing payment details.");
    }

    const apptSnap = await db.collection("appointments").doc(appointmentId).get();
    if (!apptSnap.exists || apptSnap.data()?.customerId !== uid) {
      throw new HttpsError("permission-denied", "Not your appointment.");
    }

    const stripe = getStripe(stripeSecretKey.value());
    const intent = await stripe.paymentIntents.create({
      amount: amountCents,
      currency,
      metadata: { purpose: "appointment", appointmentId, customerId: uid },
      automatic_payment_methods: { enabled: true },
    });

    return { clientSecret: intent.client_secret };
  }
);

/**
 * Stripe webhook: dispatches by `metadata.purpose` so one endpoint covers
 * appointment payments, package purchases, and gift-card purchases
 * (Section 9 of the requirements doc). Subscription events for memberships
 * are handled in the same handler (functions/src/memberships).
 */
export const stripeWebhook = onRequest(
  { secrets: [stripeSecretKey, stripeWebhookSecret], region: "us-central1" },
  async (req, res) => {
    const stripe = getStripe(stripeSecretKey.value());
    const signature = req.headers["stripe-signature"] as string;

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(
        req.rawBody,
        signature,
        stripeWebhookSecret.value()
      );
    } catch (err) {
      res.status(400).send(`Webhook signature verification failed.`);
      return;
    }

    if (event.type === "payment_intent.succeeded") {
      const intent = event.data.object as Stripe.PaymentIntent;
      await handlePaymentIntentSucceeded(intent);
    }

    if (event.type === "payment_intent.payment_failed") {
      const intent = event.data.object as Stripe.PaymentIntent;
      const appointmentId = intent.metadata?.appointmentId;
      if (appointmentId) {
        await db.collection("appointments").doc(appointmentId).update({
          paymentStatus: "unpaid",
        });
      }
    }

    // Membership (subscription) lifecycle — see functions/src/memberships/webhookEvents.ts.
    if (
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      const { onSubscriptionEvent } = await import("../memberships/webhookEvents");
      await onSubscriptionEvent(event);

      // Platform (SaaS) billing lifecycle — see functions/src/billing/webhookEvents.ts.
      // Both handlers check metadata.purpose themselves and no-op if it's
      // not theirs, so it's safe to run both on the same event.
      const { onPlatformSubscriptionEvent } = await import("../billing/webhookEvents");
      await onPlatformSubscriptionEvent(event);
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const { onCheckoutSessionCompleted } = await import("../memberships/webhookEvents");
      await onCheckoutSessionCompleted(session);

      const { onPlatformCheckoutSessionCompleted } = await import("../billing/webhookEvents");
      await onPlatformCheckoutSessionCompleted(session);
    }

    res.json({ received: true });
  }
);

async function handlePaymentIntentSucceeded(intent: Stripe.PaymentIntent) {
  const purpose = intent.metadata?.purpose ?? "appointment";

  if (purpose === "appointment") {
    const appointmentId = intent.metadata?.appointmentId;
    if (!appointmentId) return;
    await db.collection("appointments").doc(appointmentId).update({
      status: "confirmed",
      paymentStatus: "paid",
    });
    await db.collection("payments").add({
      appointmentId,
      customerId: intent.metadata?.customerId,
      amount: intent.amount,
      currency: intent.currency,
      method: "card",
      status: "succeeded",
      gatewayRef: intent.id,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return;
  }

  if (purpose === "package") {
    const { onPackagePaymentSucceeded } = await import("../packages/purchasePackage");
    await onPackagePaymentSucceeded(intent);
    return;
  }

  if (purpose === "gift_card") {
    const { onGiftCardPaymentSucceeded } = await import("../giftcards/purchaseGiftCard");
    await onGiftCardPaymentSucceeded(intent);
    return;
  }
}
