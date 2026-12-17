import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc,
} from "firebase/firestore";
import { db } from "../firebase";
import { useBranches } from "../hooks/useBranches";

interface Service {
  id: string;
  name: string;
  category: string;
  durationMinutes: number;
  bufferMinutes: number;
  price: number;
  branchId: string;
}

/**
 * Owner/manager service catalog — Section 7.1 of the requirements doc.
 * Writes go directly through the Firestore client SDK: firestore.rules
 * already allows `isOwnerOrManager(tenantId)` to write a tenant's
 * `services` subcollection, so no Cloud Function round-trip is needed for
 * simple catalog CRUD. Each service belongs to one branch, filterable
 * once a tenant has more than one (Section 7.1 multi-branch).
 */
export default function ServiceManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const branches = useBranches(tenantId);
  const [services, setServices] = useState<Service[]>([]);
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [form, setForm] = useState({ name: "", category: "", durationMinutes: 30, bufferMinutes: 10, price: 0, branchId: "main" });

  useEffect(() => {
    if (!tenantId) return;
    const unsub = onSnapshot(collection(db, "tenants", tenantId, "services"), (snap) => {
      setServices(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
    return unsub;
  }, [tenantId]);

  async function addService(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId || !form.name) return;
    await addDoc(collection(db, "tenants", tenantId, "services"), {
      tenantId,
      branchId: form.branchId,
      name: form.name,
      category: form.category,
      durationMinutes: Number(form.durationMinutes),
      bufferMinutes: Number(form.bufferMinutes),
      price: Number(form.price),
      eligibleStaff: [],
    });
    setForm({ ...form, name: "", category: "", durationMinutes: 30, bufferMinutes: 10, price: 0 });
  }

  async function remove(id: string) {
    if (!tenantId) return;
    await deleteDoc(doc(db, "tenants", tenantId, "services", id));
  }

  async function updatePrice(id: string, price: number) {
    if (!tenantId) return;
    await updateDoc(doc(db, "tenants", tenantId, "services", id), { price });
  }

  const visibleServices = services.filter((s) => branchFilter === "all" || s.branchId === branchFilter);

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Services</h1>

      {branches.length > 1 && (
        <label style={{ display: "block", marginBottom: 12 }}>
          Branch:{" "}
          <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
            <option value="all">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </label>
      )}

      <form onSubmit={addService} style={{ display: "grid", gap: 8, marginBottom: 24, gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr 1fr auto" }}>
        <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input placeholder="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
        <input type="number" placeholder="Duration (min)" value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })} />
        <input type="number" placeholder="Buffer (min)" value={form.bufferMinutes} onChange={(e) => setForm({ ...form, bufferMinutes: Number(e.target.value) })} />
        <input type="number" placeholder="Price" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} />
        {branches.length > 1 ? (
          <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        ) : (
          <span />
        )}
        <button type="submit">Add</button>
      </form>

      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Name</th><th>Category</th><th>Duration</th><th>Buffer</th><th>Price</th><th></th>
          </tr>
        </thead>
        <tbody>
          {visibleServices.map((s) => (
            <tr key={s.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{s.name}</td>
              <td>{s.category}</td>
              <td>{s.durationMinutes} min</td>
              <td>{s.bufferMinutes} min</td>
              <td>
                <input
                  type="number"
                  defaultValue={s.price}
                  style={{ width: 80 }}
                  onBlur={(e) => updatePrice(s.id, Number(e.target.value))}
                />
              </td>
              <td><button onClick={() => remove(s.id)}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
