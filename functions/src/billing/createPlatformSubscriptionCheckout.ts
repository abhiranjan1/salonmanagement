import { HttpsError, onCall } from "firebase-functions/v2/https";
import { assertRole } from "../lib/roles";
import { getStripe, stripeSecretKey } from "../payments/stripe";
import { PLATFORM_PLANS } from "./platformPlans";

/**
 * A salon owner subscribes their tenant to the platform itself — Section
 * 18 of the requirements doc ("subscription billing for the SaaS model").
 * Same Stripe Checkout Session pattern as `createMembershipCheckout`
 * (memberships/createMembershipCheckout.ts), just billing the tenant owner
 * instead of one of their customers. `onPlatformSubscriptionEvent`
 * (billing/webhookEvents.ts, wired into the shared stripeWebhook) updates
 * the tenant's `billingStatus`/`plan` once Stripe confirms payment.
 */
export const createPlatformSubscriptionCheckout = onCall(
  { secrets: [stripeSecretKey], region: "us-central1" },
  async (request) => {
    const { tenantId, planKey, successUrl, cancelUrl } = request.data as {
      tenantId: string;
      planKey: string;
      successUrl: string;
      cancelUrl: string;
    };
    assertRole(request, tenantId, ["owner"]);

    const plan = PLATFORM_PLANS[planKey];
    if (!plan) throw new HttpsError("invalid-argument", "Unknown plan.");
    if (plan.stripePriceId.startsWith("price_REPLACE_WITH")) {
      throw new HttpsError(
        "failed-precondition",
        "This plan's Stripe Price id hasn't been configured yet (functions/src/billing/platformPlans.ts)."
      );
    }
    if (!successUrl || !cancelUrl) {
      throw new HttpsError("invalid-argument", "Missing successUrl/cancelUrl.");
    }

    const stripe = getStripe(stripeSecretKey.value());
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: plan.stripePriceId, quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { purpose: "platform_subscription", tenantId, planKey },
      subscription_data: {
        metadata: { purpose: "platform_subscription", tenantId, planKey },
      },
    });

    return { checkoutUrl: session.url };
  }
);
