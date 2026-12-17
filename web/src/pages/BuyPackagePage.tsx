import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, onSnapshot, query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";
import StripePaymentElementForm from "../components/StripePaymentElementForm";

interface PackageItem {
  id: string;
  name: string;
  serviceId: string;
  sessionsIncluded: number;
  price: number;
  validityDays: number;
}

/** Customer-facing package store — Section 9 of the requirements doc. */
export default function BuyPackagePage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { user } = useAuth();
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [selected, setSelected] = useState<PackageItem | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    const q = query(collection(db, "tenants", tenantId, "packages"));
    return onSnapshot(q, (snap) => {
      setPackages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  async function buy(pkg: PackageItem) {
    if (!user) {
      setError("Please sign in to buy a package.");
      return;
    }
    setError(null);
    setSelected(pkg);
    try {
      const purchasePackage = httpsCallable(functions, "purchasePackage");
      const res = await purchasePackage({ tenantId, packageId: pkg.id });
      setClientSecret((res.data as any).clientSecret);
    } catch (err: any) {
      setError(err.message);
    }
  }

  if (selected && clientSecret) {
    return (
      <main style={{ maxWidth: 420, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
        <h1>Buy {selected.name}</h1>
        <p>{selected.sessionsIncluded} sessions · ${selected.price.toFixed(2)}</p>
        <StripePaymentElementForm
          clientSecret={clientSecret}
          returnUrl={`${window.location.origin}/salon/${tenantId}/purchase-complete?kind=package`}
          submitLabel={`Pay $${selected.price.toFixed(2)}`}
        />
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 600, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Packages</h1>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {packages.length === 0 && <p>No packages available yet.</p>}
      {packages.map((p) => (
        <div key={p.id} style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{p.name}</h3>
          <p style={{ margin: "4px 0" }}>
            {p.sessionsIncluded} sessions · ${p.price.toFixed(2)} · valid {p.validityDays} days
          </p>
          <button onClick={() => buy(p)}>Buy</button>
        </div>
      ))}
    </main>
  );
}
