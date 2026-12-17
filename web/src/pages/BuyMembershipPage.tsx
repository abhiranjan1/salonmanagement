import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, onSnapshot, query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";

interface MembershipItem {
  id: string;
  name: string;
  monthlyPrice: number;
  discountPercent: number;
}

/**
 * Customer-facing membership plans — Section 9/12 of the requirements doc.
 * Subscriptions go through a Stripe Checkout Session (hosted page) rather
 * than an embedded PaymentElement, since recurring billing setup is what
 * Checkout Sessions are built for (see functions/src/memberships).
 */
export default function BuyMembershipPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { user } = useAuth();
  const [memberships, setMemberships] = useState<MembershipItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    const q = query(collection(db, "tenants", tenantId, "memberships"));
    return onSnapshot(q, (snap) => {
      setMemberships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  async function subscribe(membershipId: string) {
    if (!user) {
      setError("Please sign in to subscribe.");
      return;
    }
    setError(null);
    setLoadingId(membershipId);
    try {
      const createMembershipCheckout = httpsCallable(functions, "createMembershipCheckout");
      const res = await createMembershipCheckout({
        tenantId,
        membershipId,
        successUrl: `${window.location.origin}/salon/${tenantId}/purchase-complete?kind=membership`,
        cancelUrl: window.location.href,
      });
      window.location.href = (res.data as any).checkoutUrl;
    } catch (err: any) {
      setError(err.message);
      setLoadingId(null);
    }
  }

  return (
    <main style={{ maxWidth: 600, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Memberships</h1>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {memberships.length === 0 && <p>No membership plans available yet.</p>}
      {memberships.map((m) => (
        <div key={m.id} style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{m.name}</h3>
          <p style={{ margin: "4px 0" }}>
            ${m.monthlyPrice.toFixed(2)}/month · {m.discountPercent}% off every visit
          </p>
          <button onClick={() => subscribe(m.id)} disabled={loadingId === m.id}>
            {loadingId === m.id ? "Redirecting…" : "Subscribe"}
          </button>
        </div>
      ))}
    </main>
  );
}
