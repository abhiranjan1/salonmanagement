import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { assertRole } from "../lib/roles";
import { writeAuditLog } from "../lib/auditLog";

/**
 * Manual stock adjustment — Section 10 of the requirements doc ("manual
 * stock adjustments: damage, returns, stock-take"), distinct from the
 * automatic decrement/restore that `checkoutTicket`/`refundPayment` do.
 * `delta` can be negative (damage, shrinkage) or positive (a stock-take
 * correction, a return from a supplier). Always audit-logged since an
 * unexplained stock change is exactly the kind of thing an owner would
 * want a trail for.
 */
export const adjustStock = onCall(
  { region: "us-central1" },
  async (request) => {
    const { tenantId, productId, delta, reason } = request.data as {
      tenantId: string;
      productId: string;
      delta: number;
      reason: string;
    };
    if (!tenantId || !productId || !delta || !reason?.trim()) {
      throw new HttpsError(
        "invalid-argument",
        "tenantId, productId, a non-zero delta, and a reason are all required."
      );
    }

    const actorUid = assertRole(request, tenantId, ["owner", "manager"]);

    const productRef = db.collection("tenants").doc(tenantId).collection("products").doc(productId);

    const newLevel = await db.runTransaction(async (tx) => {
      const snap = await tx.get(productRef);
      if (!snap.exists) throw new HttpsError("not-found", "Product not found.");
      const current = snap.data()!.stockLevel ?? 0;
      const next = current + delta;
      if (next < 0) {
        throw new HttpsError("failed-precondition", `That would take stock below zero (currently ${current}).`);
      }
      tx.update(productRef, { stockLevel: next });
      return next;
    });

    await writeAuditLog({
      tenantId,
      actorUid,
      action: "inventory.adjustStock",
      details: { productId, delta, reason, newLevel },
    });

    return { newLevel };
  }
);
