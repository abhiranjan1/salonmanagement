import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";
import { useBranches } from "../hooks/useBranches";

interface Staff {
  id: string;
  name: string;
  role: string;
  branchId: string;
  commissionPercent?: number;
}

const DEFAULT_HOURS = {
  mon: { start: "09:00", end: "18:00" },
  tue: { start: "09:00", end: "18:00" },
  wed: { start: "09:00", end: "18:00" },
  thu: { start: "09:00", end: "18:00" },
  fri: { start: "09:00", end: "18:00" },
  sat: { start: "09:00", end: "18:00" },
  sun: null,
};

/**
 * Owner/manager staff roster — Section 7.1/7.6 of the requirements doc.
 * Unlike services (plain Firestore writes), inviting staff must go through
 * the `inviteStaff` Cloud Function because it also sets the Firebase Auth
 * custom claim that Firestore Security Rules and other callable functions
 * check for role-based access (Section 15).
 */
export default function StaffManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const branches = useBranches(tenantId);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [form, setForm] = useState({ email: "", name: "", role: "staff", branchId: "main" });
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    const unsub = onSnapshot(collection(db, "tenants", tenantId, "staff"), (snap) => {
      setStaff(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
    return unsub;
  }, [tenantId]);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId) return;
    setStatus("Inviting…");
    try {
      const inviteStaff = httpsCallable(functions, "inviteStaff");
      await inviteStaff({
        tenantId,
        branchId: form.branchId,
        email: form.email,
        name: form.name,
        role: form.role,
        workingHours: DEFAULT_HOURS,
      });
      setStatus(`Added ${form.name}.`);
      setForm({ ...form, email: "", name: "", role: "staff" });
    } catch (err: any) {
      setStatus(err.message);
    }
  }

  async function remove(staffUid: string) {
    if (!tenantId) return;
    const removeStaff = httpsCallable(functions, "removeStaff");
    await removeStaff({ tenantId, staffUid });
  }

  async function setCommission(staffUid: string, commissionPercent: number) {
    if (!tenantId) return;
    await updateDoc(doc(db, "tenants", tenantId, "staff", staffUid), { commissionPercent });
  }

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Staff</h1>

      <form onSubmit={invite} style={{ display: "grid", gap: 8, marginBottom: 24, gridTemplateColumns: "1fr 1fr 1fr auto" }}>
        <input placeholder="Email (must already have an account)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input placeholder="Display name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="staff">Staff / stylist</option>
          <option value="receptionist">Receptionist</option>
          <option value="manager">Manager</option>
        </select>
        {branches.length > 1 && (
          <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        )}
        <button type="submit">Invite</button>
      </form>
      {status && <p>{status}</p>}

      <ul style={{ listStyle: "none", padding: 0 }}>
        {staff.map((s) => (
          <li key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid #eee" }}>
            <span>{s.name} — {s.role}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <label style={{ fontSize: 13 }}>
                Commission %{" "}
                <input
                  type="number"
                  defaultValue={s.commissionPercent ?? 0}
                  style={{ width: 50 }}
                  onBlur={(e) => setCommission(s.id, Number(e.target.value))}
                />
              </label>
              <button onClick={() => remove(s.id)}>Remove</button>
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
