import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { addDoc, collection, deleteDoc, doc, onSnapshot, Timestamp } from "firebase/firestore";
import { db } from "../firebase";

interface Promotion {
  id: string;
  code: string;
  discountType: "percent" | "flat";
  value: number;
  usageCount: number;
  usageLimit: number;
}

/** Promotions / discount codes — Section 7.4 and 12 of the requirements doc. */
export default function PromotionManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [promos, setPromos] = useState<Promotion[]>([]);
  const [form, setForm] = useState({ code: "", discountType: "percent" as "percent" | "flat", value: 10, usageLimit: 100, days: 30 });

  useEffect(() => {
    if (!tenantId) return;
    return onSnapshot(collection(db, "tenants", tenantId, "promotions"), (snap) => {
      setPromos(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  async function addPromo(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId || !form.code) return;
    const now = new Date();
    const validTo = new Date(now.getTime() + form.days * 24 * 60 * 60 * 1000);
    await addDoc(collection(db, "tenants", tenantId, "promotions"), {
      tenantId,
      code: form.code.toUpperCase(),
      discountType: form.discountType,
      value: Number(form.value),
      validFrom: Timestamp.fromDate(now),
      validTo: Timestamp.fromDate(validTo),
      usageLimit: Number(form.usageLimit),
      usageCount: 0,
    });
    setForm({ code: "", discountType: "percent", value: 10, usageLimit: 100, days: 30 });
  }

  async function remove(id: string) {
    if (!tenantId) return;
    await deleteDoc(doc(db, "tenants", tenantId, "promotions", id));
  }

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Promotions</h1>

      <form onSubmit={addPromo} style={{ display: "grid", gap: 8, marginBottom: 24, gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr auto" }}>
        <input placeholder="Code (e.g. WELCOME10)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value as any })}>
          <option value="percent">% off</option>
          <option value="flat">Flat amount off</option>
        </select>
        <input type="number" placeholder="Value" value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
        <input type="number" placeholder="Usage limit" value={form.usageLimit} onChange={(e) => setForm({ ...form, usageLimit: Number(e.target.value) })} />
        <input type="number" placeholder="Valid for (days)" value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })} />
        <button type="submit">Create</button>
      </form>

      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Code</th><th>Discount</th><th>Used</th><th></th>
          </tr>
        </thead>
        <tbody>
          {promos.map((p) => (
            <tr key={p.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{p.code}</td>
              <td>{p.discountType === "percent" ? `${p.value}%` : p.value}</td>
              <td>{p.usageCount} / {p.usageLimit}</td>
              <td><button onClick={() => remove(p.id)}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
