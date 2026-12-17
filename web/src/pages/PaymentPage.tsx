import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { functions } from "../firebase";
import { stripePromise } from "../stripe";

/**
 * Collects payment for a just-created appointment — the missing link
 * between "booking confirmed" and an actually-paid, confirmed appointment
 * (Section 5.3/5.4/9 of the requirements doc). Calls `createPaymentIntent`
 * for a client secret, then mounts Stripe's PaymentElement to collect card
 * details — card data goes straight to Stripe, never through our servers.
 * On success, `stripeWebhook` (server-side) flips the appointment to
 * "confirmed" and `onAppointmentConfirmed` sends the confirmation email —
 * this page just waits for and reflects that outcome.
 */
export default function PaymentPage() {
  const { tenantId, appointmentId } = useParams<{ tenantId: string; appointmentId: string }>();
  const [search] = useSearchParams();
  const amountCents = Number(search.get("amountCents") ?? 0);
  const currency = search.get("currency") ?? "usd";

  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!appointmentId || !amountCents) return;
    const createPaymentIntent = httpsCallable(functions, "createPaymentIntent");
    createPaymentIntent({ appointmentId, amountCents, currency })
      .then((res) => setClientSecret((res.data as any).clientSecret))
      .catch((err) => setError(err.message));
  }, [appointmentId, amountCents, currency]);

  if (error) return <p style={{ color: "crimson", padding: 24 }}>{error}</p>;
  if (!clientSecret) return <p style={{ padding: 24 }}>Preparing payment…</p>;

  return (
    <main style={{ maxWidth: 420, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Pay for your appointment</h1>
      <Elements stripe={stripePromise} options={{ clientSecret }}>
        <CheckoutForm tenantId={tenantId!} appointmentId={appointmentId!} />
      </Elements>
    </main>
  );
}

function CheckoutForm({ tenantId, appointmentId }: { tenantId: string; appointmentId: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setSubmitting(true);
    setError(null);

    const { error: confirmError } = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/salon/${tenantId}/pay/${appointmentId}/complete`,
      },
    });

    if (confirmError) {
      setError(confirmError.message ?? "Payment failed — please try again.");
      setSubmitting(false);
    } else {
      // Stripe redirects on success before this line normally runs; this
      // branch covers payment methods that don't require a redirect.
      navigate(`/salon/${tenantId}/pay/${appointmentId}/complete`);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <PaymentElement />
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      <button type="submit" disabled={!stripe || submitting} style={{ marginTop: 16, width: "100%", padding: 12 }}>
        {submitting ? "Processing…" : "Pay"}
      </button>
    </form>
  );
}
