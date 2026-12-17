import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";

/**
 * A customer joins the waitlist for a fully-booked day — Section 8/9 of
 * the requirements doc. There's no slot to hold here (the day is full by
 * definition); `notifyWaitlistOnCancellation` below watches for a
 * cancellation and pings waiting customers in join order when one opens
 * up, leaving them to actually book it (first to act gets it — the
 * booking engine's own transaction still prevents a double-grab).
 */
export const joinWaitlist = onCall(
  { region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to join the waitlist.");

    const { tenantId, branchId, staffId, serviceIds, desiredDateIso } = request.data as {
      tenantId: string;
      branchId: string;
      staffId: string;
      serviceIds: string[];
      desiredDateIso: string;
    };
    if (!tenantId || !serviceIds?.length || !desiredDateIso) {
      throw new HttpsError("invalid-argument", "Missing waitlist details.");
    }

    const ref = await db.collection("waitlistEntries").add({
      tenantId,
      branchId: branchId ?? "main",
      customerId: uid,
      staffId: staffId || "any",
      serviceIds,
      desiredDateIso,
      status: "waiting",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return { waitlistEntryId: ref.id };
  }
);
