import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { addDoc, collection, deleteDoc, doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

interface MembershipItem {
  id: string;
  name: string;
  monthlyPrice: number;
  discountPercent: number;
  stripePriceId: string;
}

/**
 * Recurring membership plans — Section 9/12 of the requirements doc. The
 * Stripe recurring Price for each plan is created once in the Stripe
 * Dashboard (Products → Add recurring price) and its id pasted in here;
 * Cloud Functions never create Prices on the fly, so billing amounts stay
 * under the owner's direct control in Stripe.
 */
export default function MembershipManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [memberships, setMemberships] = useState<MembershipItem[]>([]);
  const [form, setForm] = useState({ name: "", monthlyPrice: 49, discountPercent: 10, stripePriceId: "" });

  useEffect(() => {
    if (!tenantId) return;
    return onSnapshot(collection(db, "tenants", tenantId, "memberships"), (snap) => {
      setMemberships(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  async function addMembership(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId || !form.name || !form.stripePriceId) return;
    await addDoc(collection(db, "tenants", tenantId, "memberships"), {
      tenantId,
      name: form.name,
      monthlyPrice: Number(form.monthlyPrice),
      discountPercent: Number(form.discountPercent),
      stripePriceId: form.stripePriceId,
    });
    setForm({ name: "", monthlyPrice: 49, discountPercent: 10, stripePriceId: "" });
  }

  async function remove(id: string) {
    if (!tenantId) return;
    await deleteDoc(doc(db, "tenants", tenantId, "memberships", id));
  }

  return (
    <main style={{ maxWidth: 700, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Memberships</h1>
      <p style={{ color: "#666" }}>
        Create the recurring Price in your Stripe Dashboard first, then add the plan here with its Price id (starts with "price_").
      </p>

      <form onSubmit={addMembership} style={{ display: "grid", gap: 8, marginBottom: 24, gridTemplateColumns: "1.5fr 1fr 1fr 1.5fr auto" }}>
        <input placeholder="Plan name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input type="number" placeholder="Monthly price" value={form.monthlyPrice} onChange={(e) => setForm({ ...form, monthlyPrice: Number(e.target.value) })} />
        <input type="number" placeholder="Discount %" value={form.discountPercent} onChange={(e) => setForm({ ...form, discountPercent: Number(e.target.value) })} />
        <input placeholder="Stripe Price id" value={form.stripePriceId} onChange={(e) => setForm({ ...form, stripePriceId: e.target.value })} />
        <button type="submit">Create</button>
      </form>

      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Name</th><th>Price</th><th>Discount</th><th>Stripe Price id</th><th></th>
          </tr>
        </thead>
        <tbody>
          {memberships.map((m) => (
            <tr key={m.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{m.name}</td>
              <td>${m.monthlyPrice.toFixed(2)}/mo</td>
              <td>{m.discountPercent}%</td>
              <td style={{ fontFamily: "monospace", fontSize: 12 }}>{m.stripePriceId}</td>
              <td><button onClick={() => remove(m.id)}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
