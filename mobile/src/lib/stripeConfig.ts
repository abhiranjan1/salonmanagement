/**
 * Stripe's *publishable* key (safe to ship in client code — it's the
 * counterpart to the secret key that only `functions/src/payments/stripe.ts`
 * ever sees). Grab it from the Stripe Dashboard → Developers → API keys;
 * use the same mode (test/live) the rest of the app is configured for.
 * `App.tsx` passes this into `<StripeProvider publishableKey=.../>`, which
 * every screen that collects a card (packages, gift cards, appointment
 * payment) needs wrapping them for `useStripe()`'s PaymentSheet to work.
 */
export const STRIPE_PUBLISHABLE_KEY = "pk_REPLACE_WITH_YOUR_STRIPE_PUBLISHABLE_KEY";
