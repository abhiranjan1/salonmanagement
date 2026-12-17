import { useState } from "react";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { stripePromise } from "../stripe";

/**
 * Shared Stripe Elements checkout form, factored out of PaymentPage so
 * package and gift-card purchases (Section 9 of the requirements doc)
 * don't duplicate the confirm/redirect logic. Appointment payments
 * (PaymentPage.tsx) could be migrated to this too, but are left as-is to
 * avoid touching a flow that's already verified working.
 */
export default function StripePaymentElementForm({
  clientSecret,
  returnUrl,
  submitLabel = "Pay",
}: {
  clientSecret: string;
  returnUrl: string;
  submitLabel?: string;
}) {
  return (
    <Elements stripe={stripePromise} options={{ clientSecret }}>
      <InnerForm returnUrl={returnUrl} submitLabel={submitLabel} />
    </Elements>
  );
}

function InnerForm({ returnUrl, submitLabel }: { returnUrl: string; submitLabel: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setSubmitting(true);
    setError(null);

    const { error: confirmError } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: returnUrl },
    });

    if (confirmError) {
      setError(confirmError.message ?? "Payment failed — please try again.");
      setSubmitting(false);
    } else {
      window.location.href = returnUrl;
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <PaymentElement />
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      <button type="submit" disabled={!stripe || submitting} style={{ marginTop: 16, width: "100%", padding: 12 }}>
        {submitting ? "Processing…" : submitLabel}
      </button>
    </form>
  );
}
