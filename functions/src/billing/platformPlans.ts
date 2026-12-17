/**
 * The SaaS platform's own subscription tiers (what a salon owner pays
 * *you*, the platform operator — distinct from `memberships`, which is a
 * salon charging its own customers). Each key maps to a real Stripe
 * recurring Price id, created once in your Stripe Dashboard. Replace these
 * placeholders before going live; `createPlatformSubscriptionCheckout`
 * throws a clear error if a plan here still has its placeholder value.
 */
export const PLATFORM_PLANS: Record<string, { label: string; stripePriceId: string }> = {
  starter: { label: "Starter — $29/mo", stripePriceId: "price_REPLACE_WITH_STARTER_PRICE_ID" },
  pro: { label: "Pro — $79/mo", stripePriceId: "price_REPLACE_WITH_PRO_PRICE_ID" },
};
