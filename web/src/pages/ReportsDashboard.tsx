import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  collection,
  getAggregateFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  sum,
  Timestamp,
  where,
} from "firebase/firestore";
import { db } from "../firebase";
import { useBranches } from "../hooks/useBranches";

interface StaffRevenue {
  staffId: string;
  revenue: number;
  ticketCount: number;
}

interface ProductSales {
  refId: string;
  name: string;
  quantitySold: number;
  revenue: number;
}

/**
 * Owner reporting dashboard — Section 13 of the requirements doc: revenue
 * by period or a custom date range, branch filtering for multi-location
 * owners, a staff performance leaderboard, best-selling products, stock
 * valuation, a low-stock count, and CSV export of the tables below (the
 * doc's own words: "Exportable to CSV/PDF", "Date-range filtering and
 * branch filtering for multi-location owners"). Uses Firestore's
 * server-side aggregation queries (`getAggregateFromServer`) for the
 * revenue totals, which stays cheap even as ticket volume grows; the
 * staff/product breakdowns are reduced client-side over a capped window
 * (last 500 tickets) — fine at small-to-medium scale, and the doc's
 * Firestore → BigQuery export (§16) is the documented upgrade path once a
 * tenant outgrows that.
 */
export default function ReportsDashboard() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const branches = useBranches(tenantId);
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [todayRevenue, setTodayRevenue] = useState<number | null>(null);
  const [weekRevenue, setWeekRevenue] = useState<number | null>(null);
  const [monthRevenue, setMonthRevenue] = useState<number | null>(null);
  const [customRevenue, setCustomRevenue] = useState<number | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [staffLeaderboard, setStaffLeaderboard] = useState<StaffRevenue[]>([]);
  const [topProducts, setTopProducts] = useState<ProductSales[]>([]);
  const [lowStockCount, setLowStockCount] = useState<number | null>(null);
  const [stockValuation, setStockValuation] = useState<number | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      const now = new Date();
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);
      const startOfWeek = new Date(startOfToday);
      startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const paymentsRef = collection(db, "payments");
      const branchClause = branchFilter === "all" ? [] : [where("branchId", "==", branchFilter)];

      const [todayAgg, weekAgg, monthAgg] = await Promise.all([
        getAggregateFromServer(
          query(paymentsRef, where("tenantId", "==", tenantId), where("createdAt", ">=", Timestamp.fromDate(startOfToday)), ...branchClause),
          { total: sum("total") }
        ),
        getAggregateFromServer(
          query(paymentsRef, where("tenantId", "==", tenantId), where("createdAt", ">=", Timestamp.fromDate(startOfWeek)), ...branchClause),
          { total: sum("total") }
        ),
        getAggregateFromServer(
          query(paymentsRef, where("tenantId", "==", tenantId), where("createdAt", ">=", Timestamp.fromDate(startOfMonth)), ...branchClause),
          { total: sum("total") }
        ),
      ]);
      setTodayRevenue(todayAgg.data().total ?? 0);
      setWeekRevenue(weekAgg.data().total ?? 0);
      setMonthRevenue(monthAgg.data().total ?? 0);

      if (fromDate && toDate) {
        const customAgg = await getAggregateFromServer(
          query(
            paymentsRef,
            where("tenantId", "==", tenantId),
            where("createdAt", ">=", Timestamp.fromDate(new Date(fromDate))),
            where("createdAt", "<=", Timestamp.fromDate(new Date(toDate + "T23:59:59"))),
            ...branchClause
          ),
          { total: sum("total") }
        );
        setCustomRevenue(customAgg.data().total ?? 0);
      } else {
        setCustomRevenue(null);
      }

      const recentTicketsQuery = branchFilter === "all"
        ? query(paymentsRef, where("tenantId", "==", tenantId), orderBy("createdAt", "desc"), limit(500))
        : query(paymentsRef, where("tenantId", "==", tenantId), where("branchId", "==", branchFilter), orderBy("createdAt", "desc"), limit(500));
      const recentTickets = await getDocs(recentTicketsQuery);

      const byStaff = new Map<string, StaffRevenue>();
      const byProduct = new Map<string, ProductSales>();
      recentTickets.forEach((d) => {
        const data = d.data();
        const entry = byStaff.get(data.staffId) ?? { staffId: data.staffId, revenue: 0, ticketCount: 0 };
        entry.revenue += data.total ?? 0;
        entry.ticketCount += 1;
        byStaff.set(data.staffId, entry);

        (data.lineItems ?? []).forEach((li: any) => {
          if (li.kind !== "product") return;
          const p = byProduct.get(li.refId) ?? { refId: li.refId, name: li.name, quantitySold: 0, revenue: 0 };
          p.quantitySold += li.quantity;
          p.revenue += li.unitPrice * li.quantity;
          byProduct.set(li.refId, p);
        });
      });
      setStaffLeaderboard([...byStaff.values()].sort((a, b) => b.revenue - a.revenue));
      setTopProducts([...byProduct.values()].sort((a, b) => b.quantitySold - a.quantitySold).slice(0, 20));

      // Firestore can't compare one field to another (stockLevel <= lowStockThreshold)
      // server-side, so for low-stock/valuation we just read the product list in
      // full and compute client-side — cheap for a single salon's product catalog.
      const productSnap = await getDocs(collection(db, "tenants", tenantId, "products"));
      const productDocs = productSnap.docs.filter((d) => branchFilter === "all" || d.data().branchId === branchFilter);
      setLowStockCount(productDocs.filter((d) => (d.data().stockLevel ?? 0) <= (d.data().lowStockThreshold ?? 0)).length);
      setStockValuation(productDocs.reduce((sumv, d) => sumv + (d.data().stockLevel ?? 0) * (d.data().costPrice ?? 0), 0));
    })();
  }, [tenantId, branchFilter, fromDate, toDate]);

  function exportCsv(filename: string, rows: Record<string, unknown>[]) {
    if (rows.length === 0) return;
    const headers = Object.keys(rows[0]);
    const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? "")).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Reports</h1>

      <div style={{ display: "flex", gap: 16, marginBottom: 16, alignItems: "end", flexWrap: "wrap" }}>
        {branches.length > 1 && (
          <label>
            Branch:{" "}
            <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
              <option value="all">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
        )}
        <label>From: <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label>
        <label>To: <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></label>
      </div>

      <div style={{ display: "flex", gap: 16, marginBottom: 24, flexWrap: "wrap" }}>
        <Stat label="Today" value={todayRevenue} />
        <Stat label="This week" value={weekRevenue} />
        <Stat label="This month" value={monthRevenue} />
        {customRevenue !== null && <Stat label="Selected range" value={customRevenue} />}
        <Stat label="Low-stock products" value={lowStockCount} isCount />
        <Stat label="Stock valuation" value={stockValuation} />
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3>Staff leaderboard (last 500 tickets)</h3>
        <button onClick={() => exportCsv("staff-leaderboard.csv", staffLeaderboard as any)}>Export CSV</button>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 24 }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Staff ID</th><th>Revenue</th><th>Tickets</th>
          </tr>
        </thead>
        <tbody>
          {staffLeaderboard.map((s) => (
            <tr key={s.staffId} style={{ borderBottom: "1px solid #eee" }}>
              <td>{s.staffId}</td>
              <td>{s.revenue.toFixed(2)}</td>
              <td>{s.ticketCount}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3>Best-selling products (last 500 tickets)</h3>
        <button onClick={() => exportCsv("best-selling-products.csv", topProducts as any)}>Export CSV</button>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Product</th><th>Units sold</th><th>Revenue</th>
          </tr>
        </thead>
        <tbody>
          {topProducts.map((p) => (
            <tr key={p.refId} style={{ borderBottom: "1px solid #eee" }}>
              <td>{p.name}</td>
              <td>{p.quantitySold}</td>
              <td>{p.revenue.toFixed(2)}</td>
            </tr>
          ))}
          {topProducts.length === 0 && (
            <tr><td colSpan={3} style={{ color: "#666" }}>No product sales in this window yet.</td></tr>
          )}
        </tbody>
      </table>
    </main>
  );
}

function Stat({ label, value, isCount }: { label: string; value: number | null; isCount?: boolean }) {
  return (
    <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 16, flex: 1, minWidth: 120 }}>
      <div style={{ fontSize: 12, color: "#666" }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700 }}>
        {value === null ? "…" : isCount ? value : value.toFixed(2)}
      </div>
    </div>
  );
}
