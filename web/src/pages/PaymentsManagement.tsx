import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";

interface Ticket {
  id: string;
  customerId: string;
  staffId: string;
  total?: number;
  amount?: number; // appointment-payment tickets store cents here
  currency?: string;
  status: string;
  gatewayRef?: string;
  refundedAmount?: number;
}

/**
 * Recent payments/tickets with a refund action — Section 9/15 of the
 * requirements doc. Supports both a full refund and a partial refund by
 * entering a smaller amount (`refundPayment` tracks cumulative refunds on
 * the ticket, so it can be called more than once up to the full total —
 * see that function's own comment for exactly what reverses on a partial
 * vs. a full refund).
 */
export default function PaymentsManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refundAmounts, setRefundAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    const q = query(collection(db, "payments"), where("tenantId", "==", tenantId), orderBy("createdAt", "desc"), limit(100));
    return onSnapshot(q, (snap) => {
      setTickets(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  function remaining(t: Ticket): number {
    const amount = t.total ?? (t.amount ? t.amount / 100 : 0);
    return Math.round((amount - (t.refundedAmount ?? 0)) * 100) / 100;
  }

  async function refund(ticket: Ticket) {
    const left = remaining(ticket);
    const input = refundAmounts[ticket.id];
    const refundAmount = input ? Number(input) : left;
    if (!window.confirm(`Refund $${refundAmount.toFixed(2)} of this payment? This cannot be undone.`)) return;
    setError(null);
    setBusyId(ticket.id);
    try {
      const refundPayment = httpsCallable(functions, "refundPayment");
      await refundPayment({ ticketId: ticket.id, amount: refundAmount });
      setRefundAmounts((prev) => ({ ...prev, [ticket.id]: "" }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Payments</h1>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Amount</th><th>Customer</th><th>Status</th><th>Refunded</th><th></th>
          </tr>
        </thead>
        <tbody>
          {tickets.map((t) => {
            const amount = t.total ?? (t.amount ? t.amount / 100 : 0);
            const left = remaining(t);
            const canRefund = t.status === "succeeded" || t.status === "partially_refunded";
            return (
              <tr key={t.id} style={{ borderBottom: "1px solid #eee" }}>
                <td>{amount.toFixed(2)}</td>
                <td>{t.customerId}</td>
                <td>{t.status}</td>
                <td>{(t.refundedAmount ?? 0).toFixed(2)}</td>
                <td>
                  {canRefund && (
                    <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        type="number"
                        placeholder={left.toFixed(2)}
                        value={refundAmounts[t.id] ?? ""}
                        onChange={(e) => setRefundAmounts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                        style={{ width: 70 }}
                        min={0.01}
                        max={left}
                        step={0.01}
                      />
                      <button onClick={() => refund(t)} disabled={busyId === t.id}>
                        {busyId === t.id ? "Refunding…" : "Refund"}
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {tickets.length === 0 && <p>No payments yet.</p>}
    </main>
  );
}
