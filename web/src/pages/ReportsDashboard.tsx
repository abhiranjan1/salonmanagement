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

interface StaffRevenue {
  staffId: string;
  revenue: number;
  ticketCount: number;
}

/**
 * Owner reporting dashboard — Section 13 of the requirements doc: revenue
 * by period, staff performance leaderboard, and a low-stock count. Uses
 * Firestore's server-side aggregation queries (`getAggregateFromServer`)
 * for the revenue totals, which stays cheap even as ticket volume grows;
 * the staff leaderboard is reduced client-side over a capped window
 * (last 500 tickets) — fine at small-to-medium scale, and the doc's
 * Firestore → BigQuery export (§16) is the documented upgrade path once a
 * tenant outgrows that.
 */
export default function ReportsDashboard() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [todayRevenue, setTodayRevenue] = useState<number | null>(null);
  const [weekRevenue, setWeekRevenue] = useState<number | null>(null);
  const [monthRevenue, setMonthRevenue] = useState<number | null>(null);
  const [staffLeaderboard, setStaffLeaderboard] = useState<StaffRevenue[]>([]);
  const [lowStockCount, setLowStockCount] = useState<number | null>(null);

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
      const [todayAgg, weekAgg, monthAgg] = await Promise.all([
        getAggregateFromServer(
          query(paymentsRef, where("tenantId", "==", tenantId), where("createdAt", ">=", Timestamp.fromDate(startOfToday))),
          { total: sum("total") }
        ),
        getAggregateFromServer(
          query(paymentsRef, where("tenantId", "==", tenantId), where("createdAt", ">=", Timestamp.fromDate(startOfWeek))),
          { total: sum("total") }
        ),
        getAggregateFromServer(
          query(paymentsRef, where("tenantId", "==", tenantId), where("createdAt", ">=", Timestamp.fromDate(startOfMonth))),
          { total: sum("total") }
        ),
      ]);
      setTodayRevenue(todayAgg.data().total ?? 0);
      setWeekRevenue(weekAgg.data().total ?? 0);
      setMonthRevenue(monthAgg.data().total ?? 0);

      const recentTickets = await getDocs(
        query(paymentsRef, where("tenantId", "==", tenantId), orderBy("createdAt", "desc"), limit(500))
      );
      const byStaff = new Map<string, StaffRevenue>();
      recentTickets.forEach((d) => {
        const data = d.data();
        const entry = byStaff.get(data.staffId) ?? { staffId: data.staffId, revenue: 0, ticketCount: 0 };
        entry.revenue += data.total ?? 0;
        entry.ticketCount += 1;
        byStaff.set(data.staffId, entry);
      });
      setStaffLeaderboard([...byStaff.values()].sort((a, b) => b.revenue - a.revenue));

      // Firestore can't compare one field to another (stockLevel <= lowStockThreshold)
      // server-side, so for low-stock we just read the product list in full and
      // filter client-side — cheap for a single salon's product catalog.
      const productSnap = await getDocs(collection(db, "tenants", tenantId, "products"));
      setLowStockCount(productSnap.docs.filter((d) => (d.data().stockLevel ?? 0) <= (d.data().lowStockThreshold ?? 0)).length);
    })();
  }, [tenantId]);

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Reports</h1>

      <div style={{ display: "flex", gap: 16, marginBottom: 24 }}>
        <Stat label="Today" value={todayRevenue} />
        <Stat label="This week" value={weekRevenue} />
        <Stat label="This month" value={monthRevenue} />
        <Stat label="Low-stock products" value={lowStockCount} isCount />
      </div>

      <h3>Staff leaderboard (last 500 tickets)</h3>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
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
    </main>
  );
}

function Stat({ label, value, isCount }: { label: string; value: number | null; isCount?: boolean }) {
  return (
    <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 16, flex: 1 }}>
      <div style={{ fontSize: 12, color: "#666" }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700 }}>
        {value === null ? "…" : isCount ? value : value.toFixed(2)}
      </div>
    </div>
  );
}
