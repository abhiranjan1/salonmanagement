import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { db, auth, admin } from "../lib/firebaseAdmin";

/**
 * Low-stock alerts — Section 10 of the requirements doc ("threshold-based
 * notifications to owner/manager"), proactive rather than something the
 * owner only discovers by opening the Reports page. Fires once at the
 * moment stock crosses at-or-below `lowStockThreshold` (not on every write
 * while it stays low, and not again once it's restocked and dips again
 * until it has actually gone back above threshold first) — otherwise a
 * product sitting at zero stock would re-notify on every unrelated field
 * edit to that product doc.
 */
export const onProductStockLow = onDocumentUpdated(
  "tenants/{tenantId}/products/{productId}",
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    const threshold = after.lowStockThreshold ?? 0;
    const wasLow = (before.stockLevel ?? 0) <= threshold;
    const isLow = (after.stockLevel ?? 0) <= threshold;
    if (!isLow || wasLow) return; // only notify on the crossing, not every write while low

    const tenantId = event.params.tenantId;
    const tenantSnap = await db.collection("tenants").doc(tenantId).get();
    const ownerUid = tenantSnap.data()?.ownerUid;
    if (!ownerUid) return;

    const ownerUser = await auth.getUser(ownerUid).catch(() => null);
    if (!ownerUser?.email) return;

    await db.collection("notifications").add({
      userId: ownerUid,
      channel: "email",
      type: "low_stock",
      directEmail: ownerUser.email,
      subject: `Low stock: ${after.name}`,
      message: `${after.name} is down to ${after.stockLevel} units (threshold: ${threshold}). Time to reorder.`,
      status: "queued",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
);
