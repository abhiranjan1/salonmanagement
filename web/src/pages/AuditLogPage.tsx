import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "../firebase";

interface AuditLogEntry {
  id: string;
  actorUid: string;
  action: string;
  details: Record<string, unknown>;
  createdAt?: { toDate: () => Date };
}

/**
 * Owner/manager-visible audit trail — Section 15/16 of the requirements
 * doc. Covers actions written through a Cloud Function (refunds, staff
 * invite/removal, marketing sends, platform billing) and, since
 * functions/src/audit/auditDirectWrites.ts, direct client writes to
 * services/products/promotions too — this page renders `action`/`details`
 * generically, so it needed no changes to pick those up.
 */
export default function AuditLogPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);

  useEffect(() => {
    if (!tenantId) return;
    const q = query(collection(db, "tenants", tenantId, "auditLogs"), orderBy("createdAt", "desc"), limit(200));
    return onSnapshot(q, (snap) => {
      setEntries(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  return (
    <main style={{ maxWidth: 800, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Audit log</h1>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>When</th><th>Who</th><th>Action</th><th>Details</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{e.createdAt?.toDate().toLocaleString() ?? "…"}</td>
              <td style={{ fontFamily: "monospace", fontSize: 12 }}>{e.actorUid}</td>
              <td>{e.action}</td>
              <td style={{ fontFamily: "monospace", fontSize: 11 }}>{JSON.stringify(e.details)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {entries.length === 0 && <p>No audited actions yet.</p>}
    </main>
  );
}
