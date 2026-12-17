import { PLATFORM_PLANS } from "../billing/platformPlans";

describe("PLATFORM_PLANS", () => {
  it("has a label and a Price id for every plan key", () => {
    for (const [key, plan] of Object.entries(PLATFORM_PLANS)) {
      expect(plan.label.length).toBeGreaterThan(0);
      expect(plan.stripePriceId.length).toBeGreaterThan(0);
      expect(key.length).toBeGreaterThan(0);
    }
  });

  it("flags every shipped plan as still using its placeholder Price id", () => {
    // Documents the current state honestly: until the project owner pastes
    // in real Stripe Price ids, createPlatformSubscriptionCheckout should
    // refuse every plan. If this test starts failing because someone
    // replaced a placeholder, that's a sign to also update this test
    // (and a reminder the other plans still need doing).
    for (const plan of Object.values(PLATFORM_PLANS)) {
      expect(plan.stripePriceId.startsWith("price_REPLACE_WITH")).toBe(true);
    }
  });
});
