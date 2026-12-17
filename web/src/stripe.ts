import { loadStripe } from "@stripe/stripe-js";

// Loaded lazily and once; `loadStripe` returns the same cached promise on
// repeat calls. The publishable key is safe to expose client-side (Stripe's
// own design) — the secret key stays server-side in functions/src/payments/stripe.ts.
export const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY ?? "");
