import { db, admin } from "./firebaseAdmin";

/**
 * Writes an entry to `tenants/{tenantId}/auditLogs` — Section 15/16 of the
 * requirements doc (owner/manager-visible trail of sensitive actions).
 * Called both from Cloud Functions directly (staff invite/remove, refunds,
 * marketing sends, etc.) and from the `audit/auditDirectWrites.ts` Firestore
 * triggers that cover direct client writes to services/products/promotions
 * — see that file for why those needed a different mechanism than "just
 * call writeAuditLog from the callable" (there is no callable for them).
 */
export async function writeAuditLog(params: {
  tenantId: string;
  actorUid: string;
  action: string;
  details?: Record<string, unknown>;
}) {
  await db
    .collection("tenants")
    .doc(params.tenantId)
    .collection("auditLogs")
    .add({
      actorUid: params.actorUid,
      action: params.action,
      details: params.details ?? {},
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
}

/**
 * Same idea, for sensitive actions that aren't scoped to one tenant — right
 * now just the customer self-service data-rights callables (Section 15:
 * "account deletions logged with actor, timestamp, and before/after
 * values"). Top-level `platformAuditLogs` collection, readable only by
 * super admins (see firestore.rules), written only via the Admin SDK.
 */
export async function writePlatformAuditLog(params: {
  actorUid: string;
  action: string;
  details?: Record<string, unknown>;
}) {
  await db.collection("platformAuditLogs").add({
    actorUid: params.actorUid,
    action: params.action,
    details: params.details ?? {},
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}
