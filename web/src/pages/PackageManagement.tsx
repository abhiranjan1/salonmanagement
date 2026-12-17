import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { addDoc, collection, deleteDoc, doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

interface ServiceItem {
  id: string;
  name: string;
}

interface PackageItem {
  id: string;
  name: string;
  serviceId: string;
  sessionsIncluded: number;
  price: number;
  validityDays: number;
}

/** Prepaid session packages (e.g. "5 haircuts") — Section 9 of the requirements doc. */
export default function PackageManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [form, setForm] = useState({ name: "", serviceId: "", sessionsIncluded: 5, price: 200, validityDays: 180 });

  useEffect(() => {
    if (!tenantId) return;
    const unsubServices = onSnapshot(collection(db, "tenants", tenantId, "services"), (snap) => {
      setServices(snap.docs.map((d) => ({ id: d.id, name: (d.data() as any).name })));
    });
    const unsubPackages = onSnapshot(collection(db, "tenants", tenantId, "packages"), (snap) => {
      setPackages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
    return () => {
      unsubServices();
      unsubPackages();
    };
  }, [tenantId]);

  async function addPackage(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId || !form.name || !form.serviceId) return;
    await addDoc(collection(db, "tenants", tenantId, "packages"), {
      tenantId,
      name: form.name,
      serviceId: form.serviceId,
      sessionsIncluded: Number(form.sessionsIncluded),
      price: Number(form.price),
      validityDays: Number(form.validityDays),
    });
    setForm({ name: "", serviceId: "", sessionsIncluded: 5, price: 200, validityDays: 180 });
  }

  async function remove(id: string) {
    if (!tenantId) return;
    await deleteDoc(doc(db, "tenants", tenantId, "packages", id));
  }

  return (
    <main style={{ maxWidth: 700, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Packages</h1>
      <p style={{ color: "#666" }}>
        Prepaid session bundles customers buy up front and redeem one session at a time during checkout.
      </p>

      <form onSubmit={addPackage} style={{ display: "grid", gap: 8, marginBottom: 24, gridTemplateColumns: "1.5fr 1.5fr 1fr 1fr 1fr auto" }}>
        <input placeholder="Package name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })}>
          <option value="">Service…</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <input type="number" placeholder="Sessions" value={form.sessionsIncluded} onChange={(e) => setForm({ ...form, sessionsIncluded: Number(e.target.value) })} />
        <input type="number" placeholder="Price" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} />
        <input type="number" placeholder="Valid (days)" value={form.validityDays} onChange={(e) => setForm({ ...form, validityDays: Number(e.target.value) })} />
        <button type="submit">Create</button>
      </form>

      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Name</th><th>Service</th><th>Sessions</th><th>Price</th><th>Validity</th><th></th>
          </tr>
        </thead>
        <tbody>
          {packages.map((p) => (
            <tr key={p.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{p.name}</td>
              <td>{services.find((s) => s.id === p.serviceId)?.name ?? p.serviceId}</td>
              <td>{p.sessionsIncluded}</td>
              <td>${p.price.toFixed(2)}</td>
              <td>{p.validityDays} days</td>
              <td><button onClick={() => remove(p.id)}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
