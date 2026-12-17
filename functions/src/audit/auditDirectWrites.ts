import { onDocumentWrittenWithAuthContext } from "firebase-functions/v2/firestore";
import { writeAuditLog } from "../lib/auditLog";

/**
 * Closes the audit-logging gap documented in `lib/auditLog.ts` and the
 * README: `services`, `products`, and `promotions` are edited directly by
 * owner/manager clients (enforced by firestore.rules' `isOwnerOrManager`
 * check), with no Cloud Function in the loop to call `writeAuditLog` from.
 * Rather than rearchitect those three as callables — a bigger, riskier
 * change just to get logging — this listens for the writes themselves via
 * `onDocumentWrittenWithAuthContext`, which (unlike the plain
 * `onDocumentWritten`) includes `event.authId`/`event.authType`: the uid
 * of whoever made the write through the client SDK, straight from
 * Firestore's own auth context, no extra plumbing required.
 *
 * `authType` is `"unauthenticated"` for a client with no signed-in user
 * (shouldn't happen — the rules require `isOwnerOrManager`, but defense in
 * depth costs nothing here) and `"system"` for a write made with the Admin
 * SDK (a Cloud Function, the Firebase console, or an admin script) — those
 * are logged too, with `actorUid: "system"` (no real uid to report), rather
 * than silently skipped, so the audit trail doesn't have an unexplained gap
 * for admin-originated changes.
 */
export function describeChange(
  before: { exists: boolean } | undefined,
  after: { exists: boolean } | undefined
): "created" | "updated" | "deleted" {
  if (!before?.exists) return "created";
  if (!after?.exists) return "deleted";
  return "updated";
}

export const auditServiceWrites = onDocumentWrittenWithAuthContext(
  "tenants/{tenantId}/services/{serviceId}",
  async (event) => {
    const change = describeChange(event.data?.before, event.data?.after);
    await writeAuditLog({
      tenantId: event.params.tenantId,
      actorUid: event.authId ?? "system",
      action: `service.${change}`,
      details: {
        serviceId: event.params.serviceId,
        authType: event.authType,
        after: event.data?.after?.exists ? event.data.after.data() : null,
      },
    });
  }
);

export const auditProductWrites = onDocumentWrittenWithAuthContext(
  "tenants/{tenantId}/products/{productId}",
  async (event) => {
    const change = describeChange(event.data?.before, event.data?.after);
    await writeAuditLog({
      tenantId: event.params.tenantId,
      actorUid: event.authId ?? "system",
      action: `product.${change}`,
      details: {
        productId: event.params.productId,
        authType: event.authType,
        after: event.data?.after?.exists ? event.data.after.data() : null,
      },
    });
  }
);

export const auditPromotionWrites = onDocumentWrittenWithAuthContext(
  "tenants/{tenantId}/promotions/{promoId}",
  async (event) => {
    const change = describeChange(event.data?.before, event.data?.after);
    await writeAuditLog({
      tenantId: event.params.tenantId,
      actorUid: event.authId ?? "system",
      action: `promotion.${change}`,
      details: {
        promoId: event.params.promoId,
        authType: event.authType,
        after: event.data?.after?.exists ? event.data.after.data() : null,
      },
    });
  }
);
