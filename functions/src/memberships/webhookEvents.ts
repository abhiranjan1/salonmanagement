import Stripe from "stripe";
import { db } from "../lib/firebaseAdmin";
import { MembershipStatus } from "../lib/types";

/**
 * Keeps `customerMemberships` in sync with Stripe subscription state —
 * Section 9 of the requirements doc. Called from the shared webhook
 * (payments/stripe.ts) for `customer.subscription.updated`/`.deleted`.
 * Creation on first checkout is handled by `onCheckoutSessionCompleted`
 * below, invoked for `checkout.session.completed`.
 */
export async function onSubscriptionEvent(event: Stripe.Event) {
  const subscription = event.data.object as Stripe.Subscription;
  const { tenantId, membershipId, customerId } = subscription.metadata as {
    tenantId?: string;
    membershipId?: string;
    customerId?: string;
  };
  if (!tenantId || !membershipId || !customerId) return;

  const status: MembershipStatus =
    event.type === "customer.subscription.deleted"
      ? "canceled"
      : subscription.status === "past_due"
      ? "past_due"
      : "active";

  const existing = await db
    .collection("customerMemberships")
    .where("stripeSubscriptionId", "==", subscription.id)
    .limit(1)
    .get();

  const data = {
    tenantId,
    customerId,
    membershipId,
    status,
    stripeSubscriptionId: subscription.id,
    currentPeriodEnd: new Date(subscription.current_period_end * 1000),
  };

  if (existing.empty) {
    await db.collection("customerMemberships").add(data);
  } else {
    await existing.docs[0].ref.update(data);
  }
}

/** Fires once on the initial Checkout Session completion, before Stripe's subscription webhooks arrive. */
export async function onCheckoutSessionCompleted(session: Stripe.Checkout.Session) {
  if (session.metadata?.purpose !== "membership" || !session.subscription) return;
  const { tenantId, membershipId, customerId } = session.metadata as {
    tenantId: string;
    membershipId: string;
    customerId: string;
  };
  await db.collection("customerMemberships").add({
    tenantId,
    customerId,
    membershipId,
    status: "active",
    stripeSubscriptionId: session.subscription as string,
    currentPeriodEnd: null, // filled in by the subscription.updated event that follows
  });
}
