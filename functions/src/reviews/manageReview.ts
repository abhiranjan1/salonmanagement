import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { assertRole } from "../lib/roles";
import { writeAuditLog } from "../lib/auditLog";

/**
 * Owner/manager posts a public reply to a customer's review — Section 12
 * of the requirements doc ("owner can respond publicly"). Stored on the
 * review itself so both apps can render it inline under the review.
 */
export const respondToReview = onCall(
  { region: "us-central1" },
  async (request) => {
    const { reviewId, response } = request.data as { reviewId: string; response: string };
    if (!reviewId || !response?.trim()) {
      throw new HttpsError("invalid-argument", "A reviewId and non-empty response are required.");
    }

    const reviewRef = db.collection("reviews").doc(reviewId);
    const reviewSnap = await reviewRef.get();
    if (!reviewSnap.exists) throw new HttpsError("not-found", "Review not found.");
    const review = reviewSnap.data()!;

    const actorUid = assertRole(request, review.tenantId, ["owner", "manager"]);

    await reviewRef.update({
      ownerResponse: response.trim(),
      ownerResponseAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await writeAuditLog({
      tenantId: review.tenantId,
      actorUid,
      action: "review.respond",
      details: { reviewId },
    });

    return { ok: true };
  }
);

/**
 * Owner/manager flags a review for platform-level moderation review —
 * Section 12 ("not silently delete, to preserve trust"). This never
 * removes or hides the review; it only marks it for the Super Admin
 * console to triage, so a flagged-but-legitimate review stays visible
 * while it's looked at.
 */
export const flagReview = onCall(
  { region: "us-central1" },
  async (request) => {
    const { reviewId, reason } = request.data as { reviewId: string; reason?: string };
    if (!reviewId) throw new HttpsError("invalid-argument", "A reviewId is required.");

    const reviewRef = db.collection("reviews").doc(reviewId);
    const reviewSnap = await reviewRef.get();
    if (!reviewSnap.exists) throw new HttpsError("not-found", "Review not found.");
    const review = reviewSnap.data()!;

    const actorUid = assertRole(request, review.tenantId, ["owner", "manager"]);

    await reviewRef.update({
      flagged: true,
      flagReason: reason ?? null,
      flaggedBy: actorUid,
      flaggedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await writeAuditLog({
      tenantId: review.tenantId,
      actorUid,
      action: "review.flag",
      details: { reviewId, reason: reason ?? null },
    });

    return { ok: true };
  }
);
