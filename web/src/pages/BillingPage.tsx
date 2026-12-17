import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";

interface TenantBilling {
  plan?: "trial" | "paid";
  planKey?: string;
  billingStatus?: "none" | "active" | "past_due" | "canceled";
}

const PLAN_OPTIONS = [
  { key: "starter", label: "Starter — $29/mo" },
  { key: "pro", label: "Pro — $79/mo" },
];

/**
 * Tenant owner's platform billing page — Section 18 of the requirements
 * doc. This is the salon paying the platform (you), separate from
 * `BuyMembershipPage.tsx` where the salon's own customers subscribe to the
 * salon. Subscribing redirects to a Stripe Checkout Session (same pattern
 * as `BuyMembershipPage`); `createPlatformSubscriptionCheckout` will error
 * clearly if the chosen plan's Stripe Price id hasn't been configured yet.
 */
export default function BillingPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [billing, setBilling] = useState<TenantBilling | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    return onSnapshot(doc(db, "tenants", tenantId), (snap) => setBilling(snap.data() as TenantBilling));
  }, [tenantId]);

  async function subscribe(planKey: string) {
    if (!tenantId) return;
    setError(null);
    setLoadingKey(planKey);
    try {
      const createPlatformSubscriptionCheckout = httpsCallable(functions, "createPlatformSubscriptionCheckout");
      const res = await createPlatformSubscriptionCheckout({
        tenantId,
        planKey,
        successUrl: `${window.location.origin}/admin/${tenantId}/billing`,
        cancelUrl: window.location.href,
      });
      window.location.href = (res.data as any).checkoutUrl;
    } catch (err: any) {
      setError(err.message);
      setLoadingKey(null);
    }
  }

  return (
    <main style={{ maxWidth: 600, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Billing</h1>
      <p>
        Current plan: <strong>{billing?.plan ?? "trial"}</strong>
        {billing?.billingStatus && billing.billingStatus !== "none" && ` (${billing.billingStatus})`}
      </p>
      {error && <p style={{ color: "crimson" }}>{error}</p>}

      {PLAN_OPTIONS.map((p) => (
        <div key={p.key} style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{p.label}</h3>
          <button onClick={() => subscribe(p.key)} disabled={loadingKey === p.key}>
            {loadingKey === p.key ? "Redirecting…" : billing?.planKey === p.key ? "Current plan" : "Subscribe"}
          </button>
        </div>
      ))}
    </main>
  );
}
