import { useState } from "react";
import { useParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";
import StripePaymentElementForm from "../components/StripePaymentElementForm";

const PRESET_AMOUNTS = [25, 50, 100, 150];

/** Customer-facing gift card purchase — Section 9 of the requirements doc. */
export default function BuyGiftCardPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { user } = useAuth();
  const [amount, setAmount] = useState(50);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function buy() {
    if (!user) {
      setError("Please sign in to buy a gift card.");
      return;
    }
    if (amount <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    setError(null);
    try {
      const purchaseGiftCard = httpsCallable(functions, "purchaseGiftCard");
      const res = await purchaseGiftCard({ tenantId, amount });
      setClientSecret((res.data as any).clientSecret);
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (clientSecret) {
    return (
      <main style={{ maxWidth: 420, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
        <h1>Gift card — ${amount.toFixed(2)}</h1>
        <StripePaymentElementForm
          clientSecret={clientSecret}
          returnUrl={`${window.location.origin}/salon/${tenantId}/purchase-complete?kind=gift_card`}
          submitLabel={`Pay $${amount.toFixed(2)}`}
        />
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 420, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Buy a gift card</h1>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {PRESET_AMOUNTS.map((a) => (
          <button
            key={a}
            onClick={() => setAmount(a)}
            style={{ fontWeight: amount === a ? "bold" : "normal" }}
          >
            ${a}
          </button>
        ))}
      </div>
      <label>
        Custom amount:{" "}
        <input
          type="number"
          min={1}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
        />
      </label>
      <br />
      <button onClick={buy} style={{ marginTop: 16, padding: 12, width: "100%" }}>
        Continue to payment
      </button>
    </main>
  );
}
