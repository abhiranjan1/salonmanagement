import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { collection, onSnapshot, orderBy, query, where, Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";
import { useBranches } from "../hooks/useBranches";

interface Appointment {
  id: string;
  branchId: string;
  staffId: string;
  customerId: string;
  startTime: Timestamp;
  endTime: Timestamp;
  status: string;
}

/**
 * Salon owner/front-desk master calendar — Section 7.2 of the requirements
 * doc. Real-time via Firestore's `onSnapshot`, so a booking made on a
 * customer's phone appears here within moments with no manual refresh.
 * (Production version needs the RBAC check from firestore.rules to have
 * already granted this user staff access to `tenantId` via custom claims.)
 */
export default function AdminDashboard() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const branches = useBranches(tenantId);
  const [branchFilter, setBranchFilter] = useState("all");
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  useEffect(() => {
    if (!tenantId) return;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const q = query(
      collection(db, "appointments"),
      where("tenantId", "==", tenantId),
      where("startTime", ">=", Timestamp.fromDate(todayStart)),
      orderBy("startTime", "asc")
    );
    const unsub = onSnapshot(q, (snap) => {
      setAppointments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
    return unsub;
  }, [tenantId]);

  const visible = appointments.filter((a) => branchFilter === "all" || a.branchId === branchFilter);

  async function cancel(appointmentId: string) {
    if (!window.confirm("Cancel this appointment?")) return;
    const cancelAppointment = httpsCallable(functions, "cancelAppointment");
    await cancelAppointment({ appointmentId });
  }

  return (
    <main style={{ maxWidth: 800, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Today's calendar</h1>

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

      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Time</th>
            <th>Staff</th>
            <th>Customer</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {visible.map((a) => (
            <tr key={a.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{a.startTime.toDate().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
              <td>{a.staffId}</td>
              <td>{a.customerId}</td>
              <td>{a.status}</td>
              <td>
                {a.status === "confirmed" && (
                  <Link
                    to={`/admin/${tenantId}/checkout?appointmentId=${a.id}&customerId=${a.customerId}&staffId=${a.staffId}&branchId=${a.branchId}`}
                    style={{ marginRight: 12 }}
                  >
                    Check out
                  </Link>
                )}
                {(a.status === "confirmed" || a.status === "pending_payment") && (
                  <button onClick={() => cancel(a.id)}>Cancel</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {visible.length === 0 && <p>No appointments today yet.</p>}
    </main>
  );
}
