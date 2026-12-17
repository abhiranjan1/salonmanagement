import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { useBranches } from "../hooks/useBranches";

interface Product {
  id: string;
  name: string;
  sku: string;
  stockLevel: number;
  lowStockThreshold: number;
  retailPrice: number;
  branchId: string;
}

/**
 * Inventory & retail management — Section 10 of the requirements doc.
 * Stock is tracked per branch: a product sold at two locations gets its
 * own doc per branch (matching the doc's "per-branch stock levels"
 * requirement) rather than one shared count.
 */
export default function ProductManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const branches = useBranches(tenantId);
  const [products, setProducts] = useState<Product[]>([]);
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [form, setForm] = useState({ name: "", sku: "", retailPrice: 0, stockLevel: 0, lowStockThreshold: 5, branchId: "main" });

  useEffect(() => {
    if (!tenantId) return;
    return onSnapshot(collection(db, "tenants", tenantId, "products"), (snap) => {
      setProducts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId || !form.name) return;
    await addDoc(collection(db, "tenants", tenantId, "products"), {
      tenantId,
      branchId: form.branchId,
      name: form.name,
      sku: form.sku,
      category: "retail",
      costPrice: 0,
      retailPrice: Number(form.retailPrice),
      stockLevel: Number(form.stockLevel),
      lowStockThreshold: Number(form.lowStockThreshold),
      isBackBar: false,
    });
    setForm({ ...form, name: "", sku: "", retailPrice: 0, stockLevel: 0, lowStockThreshold: 5 });
  }

  async function adjustStock(id: string, stockLevel: number) {
    if (!tenantId) return;
    await updateDoc(doc(db, "tenants", tenantId, "products", id), { stockLevel });
  }

  async function remove(id: string) {
    if (!tenantId) return;
    await deleteDoc(doc(db, "tenants", tenantId, "products", id));
  }

  const visibleProducts = products.filter((p) => branchFilter === "all" || p.branchId === branchFilter);

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Inventory</h1>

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

      <form onSubmit={addProduct} style={{ display: "grid", gap: 8, marginBottom: 24, gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr 1fr auto" }}>
        <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input placeholder="SKU" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
        <input type="number" placeholder="Retail price" value={form.retailPrice} onChange={(e) => setForm({ ...form, retailPrice: Number(e.target.value) })} />
        <input type="number" placeholder="Stock" value={form.stockLevel} onChange={(e) => setForm({ ...form, stockLevel: Number(e.target.value) })} />
        <input type="number" placeholder="Low-stock alert at" value={form.lowStockThreshold} onChange={(e) => setForm({ ...form, lowStockThreshold: Number(e.target.value) })} />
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
            <th>Name</th><th>SKU</th><th>Price</th><th>Stock</th><th></th>
          </tr>
        </thead>
        <tbody>
          {visibleProducts.map((p) => (
            <tr key={p.id} style={{ borderBottom: "1px solid #eee", background: p.stockLevel <= p.lowStockThreshold ? "#fff4e5" : undefined }}>
              <td>{p.name}{p.stockLevel <= p.lowStockThreshold && <strong style={{ color: "#b45309" }}> (low stock)</strong>}</td>
              <td>{p.sku}</td>
              <td>{p.retailPrice}</td>
              <td>
                <input type="number" defaultValue={p.stockLevel} style={{ width: 70 }} onBlur={(e) => adjustStock(p.id, Number(e.target.value))} />
              </td>
              <td><button onClick={() => remove(p.id)}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
