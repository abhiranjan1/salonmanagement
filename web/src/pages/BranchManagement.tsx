import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { db } from "../firebase";

interface Branch {
  id: string;
  name: string;
  address?: string;
}

/**
 * Branch management — Section 7.1 of the requirements doc. A tenant
 * created via `createTenant` starts with one branch (id "main"); owners
 * who run more than one location add the rest here. Services, staff and
 * products each carry a `branchId` so the rest of the admin UI and the
 * booking flow can filter by branch once more than one exists.
 */
export default function BranchManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [form, setForm] = useState({ name: "", address: "" });

  useEffect(() => {
    if (!tenantId) return;
    return onSnapshot(collection(db, "tenants", tenantId, "branches"), (snap) => {
      setBranches(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  async function addBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId || !form.name) return;
    await addDoc(collection(db, "tenants", tenantId, "branches"), {
      tenantId,
      name: form.name,
      address: form.address,
      hours: {
        mon: { start: "09:00", end: "18:00" },
        tue: { start: "09:00", end: "18:00" },
        wed: { start: "09:00", end: "18:00" },
        thu: { start: "09:00", end: "18:00" },
        fri: { start: "09:00", end: "18:00" },
        sat: { start: "09:00", end: "18:00" },
        sun: null,
      },
    });
    setForm({ name: "", address: "" });
  }

  async function rename(id: string, name: string) {
    if (!tenantId) return;
    await updateDoc(doc(db, "tenants", tenantId, "branches", id), { name });
  }

  async function remove(id: string) {
    if (!tenantId) return;
    if (id === "main") {
      alert("The default \"main\" branch can't be deleted — services/staff created before multi-branch was set up point at it.");
      return;
    }
    await deleteDoc(doc(db, "tenants", tenantId, "branches", id));
  }

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Branches</h1>

      <form onSubmit={addBranch} style={{ display: "grid", gap: 8, marginBottom: 24, gridTemplateColumns: "1fr 1fr auto" }}>
        <input placeholder="Branch name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input placeholder="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        <button type="submit">Add branch</button>
      </form>

      <ul style={{ listStyle: "none", padding: 0 }}>
        {branches.map((b) => (
          <li key={b.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid #eee" }}>
            <input
              defaultValue={b.name}
              style={{ border: "none", fontWeight: 600 }}
              onBlur={(e) => e.target.value !== b.name && rename(b.id, e.target.value)}
            />
            <span style={{ color: "#666" }}>{b.address}</span>
            <button onClick={() => remove(b.id)}>Delete</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
