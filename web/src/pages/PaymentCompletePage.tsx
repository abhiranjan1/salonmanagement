import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

/**
 * Stripe redirects here after payment. The appointment's `status` flips to
 * "confirmed" only once `stripeWebhook` processes the
 * `payment_intent.succeeded` event server-side (this can lag the redirect
 * by a second or two), so this page listens for that change live instead
 * of assuming success from the redirect alone.
 */
export default function PaymentCompletePage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!appointmentId) return;
    return onSnapshot(doc(db, "appointments", appointmentId), (snap) => {
      setStatus(snap.data()?.status ?? null);
    });
  }, [appointmentId]);

  return (
    <main style={{ maxWidth: 420, margin: "60px auto", padding: 24, fontFamily: "sans-serif", textAlign: "center" }}>
      {status === "confirmed" ? (
        <>
          <h1>You're all set 🎉</h1>
          <p>Your appointment is confirmed. We'll send you a reminder beforehand.</p>
        </>
      ) : (
        <>
          <h1>Confirming your payment…</h1>
          <p>This usually takes just a moment.</p>
        </>
      )}
      <p style={{ marginTop: 24 }}>
        <Link to="/bookings">View my bookings</Link>
      </p>
    </main>
  );
}
