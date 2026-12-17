import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";

/**
 * Salon owner onboarding wizard — Section 7.1 and the "owner onboards a
 * new salon" journey (§18.C) of the requirements doc. A single step here
 * (name/address) that calls `createTenant`; a production version would add
 * the multi-step guided wizard (services, staff invites, payment gateway
 * connect) the doc describes, each saving into the tenant created here.
 */
export default function SignupTenantPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      setError("Sign in first.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const createTenant = httpsCallable(functions, "createTenant");
      const res = await createTenant({ name, address });
      const { tenantId } = res.data as { tenantId: string };
      // Refresh the ID token so the new "owner" custom claim is picked up
      // before navigating into the admin dashboard.
      await user.getIdToken(true);
      navigate(`/admin/${tenantId}/services`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <main style={{ maxWidth: 420, margin: "60px auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Set up your salon</h1>
      <form onSubmit={handleCreate} style={{ display: "grid", gap: 10 }}>
        <input placeholder="Salon name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
        <button type="submit" disabled={creating || !name}>
          {creating ? "Creating…" : "Create salon"}
        </button>
      </form>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      <p style={{ color: "#666", fontSize: 14, marginTop: 16 }}>
        Next you'll add your services, invite staff, and connect a payment gateway from the admin dashboard.
      </p>
    </main>
  );
}
