import Stripe from "stripe";
import { db } from "../lib/firebaseAdmin";

type BillingStatus = "none" | "active" | "past_due" | "canceled";

/**
 * Keeps a tenant's platform-billing state in sync with Stripe — Section 18.
 * Deliberately does NOT touch the tenant's `status` (active/suspended)
 * field, which stays a manual Super Admin decision (see
 * superadmin/manageTenants.ts): a failed or lapsed payment sets
 * `billingStatus` to `past_due`/`canceled` and `plan` back to `trial`, but
 * doesn't lock the salon out on its own — that avoids an unreliable
 * webhook accidentally suspending a paying customer. A Super Admin who
 * sees `billingStatus: "past_due"` in the console can suspend manually.
 */
export async function onPlatformCheckoutSessionCompleted(session: Stripe.Checkout.Session) {
  if (session.metadata?.purpose !== "platform_subscription" || !session.subscription) return;
  const { tenantId, planKey } = session.metadata as { tenantId: string; planKey: string };
  await db.collection("tenants").doc(tenantId).update({
    plan: "paid",
    planKey,
    billingStatus: "active" as BillingStatus,
    stripeSubscriptionId: session.subscription as string,
  });
}

export async function onPlatformSubscriptionEvent(event: Stripe.Event) {
  const subscription = event.data.object as Stripe.Subscription;
  if (subscription.metadata?.purpose !== "platform_subscription") return;
  const { tenantId } = subscription.metadata as { tenantId: string };
  if (!tenantId) return;

  const billingStatus: BillingStatus =
    event.type === "customer.subscription.deleted"
      ? "canceled"
      : subscription.status === "past_due"
      ? "past_due"
      : subscription.status === "active" || subscription.status === "trialing"
      ? "active"
      : "canceled";

  await db.collection("tenants").doc(tenantId).update({
    billingStatus,
    plan: billingStatus === "active" ? "paid" : "trial",
  });
}
