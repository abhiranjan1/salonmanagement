import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";

interface Tenant {
  id: string;
  name?: string;
  status?: "active" | "suspended";
  plan?: "trial" | "paid";
  billingStatus?: "none" | "active" | "past_due" | "canceled";
}

/**
 * Platform-operator (Super Admin) console — Section 18 of the requirements
 * doc: tenant list, suspend/activate, basic plan view. Gated client-side on
 * the `superAdmin` custom claim (AuthContext); the real enforcement is
 * server-side in setTenantStatus/setTenantPlan, which check the same claim
 * from the caller's ID token, not anything this page sends.
 */
export default function SuperAdminConsole() {
  const { user, isSuperAdmin, loading } = useAuth();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [grantEmail, setGrantEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!isSuperAdmin) return;
    return onSnapshot(collection(db, "tenants"), (snap) => {
      setTenants(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [isSuperAdmin]);

  if (loading) return null;
  if (!user || !isSuperAdmin) {
    return <p style={{ padding: 24 }}>You don't have access to this page.</p>;
  }

  async function toggleStatus(tenant: Tenant) {
    const setTenantStatus = httpsCallable(functions, "setTenantStatus");
    await setTenantStatus({ tenantId: tenant.id, status: tenant.status === "suspended" ? "active" : "suspended" });
  }

  async function togglePlan(tenant: Tenant) {
    const setTenantPlan = httpsCallable(functions, "setTenantPlan");
    await setTenantPlan({ tenantId: tenant.id, plan: tenant.plan === "paid" ? "trial" : "paid" });
  }

  async function grantSuperAdmin(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    try {
      const grant = httpsCallable(functions, "grantSuperAdmin");
      await grant({ email: grantEmail });
      setStatus(`Granted Super Admin to ${grantEmail}.`);
      setGrantEmail("");
    } catch (err: any) {
      setStatus(err.message);
    }
  }

  return (
    <main style={{ maxWidth: 800, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Super Admin console</h1>

      <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 32 }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Tenant</th><th>Status</th><th>Plan</th><th>Billing</th><th></th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((t) => (
            <tr key={t.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{t.name ?? t.id}</td>
              <td>{t.status ?? "active"}</td>
              <td>{t.plan ?? "trial"}</td>
              <td>{t.billingStatus ?? "none"}</td>
              <td>
                <button onClick={() => toggleStatus(t)} style={{ marginRight: 8 }}>
                  {t.status === "suspended" ? "Activate" : "Suspend"}
                </button>
                <button onClick={() => togglePlan(t)}>
                  {t.plan === "paid" ? "Mark as trial" : "Mark as paid"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {tenants.length === 0 && <p>No tenants yet.</p>}

      <h3>Grant Super Admin</h3>
      <form onSubmit={grantSuperAdmin} style={{ display: "flex", gap: 8 }}>
        <input
          placeholder="Email of an existing account"
          value={grantEmail}
          onChange={(e) => setGrantEmail(e.target.value)}
        />
        <button type="submit">Grant</button>
      </form>
      {status && <p>{status}</p>}
    </main>
  );
}
