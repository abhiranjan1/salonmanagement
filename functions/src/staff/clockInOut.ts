import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";

/**
 * Staff clock-in/out — Section 6.1 of the requirements doc. Writes to a
 * top-level `staffShifts` collection (one open doc per staff member at a
 * time; `clockOutAt: null` means still clocked in).
 */
export const clockIn = onCall({ region: "us-central1" }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const { tenantId } = request.data as { tenantId: string };
  if (!tenantId) throw new HttpsError("invalid-argument", "Missing tenantId.");

  const openShift = await db
    .collection("staffShifts")
    .where("tenantId", "==", tenantId)
    .where("staffId", "==", uid)
    .where("clockOutAt", "==", null)
    .limit(1)
    .get();
  if (!openShift.empty) {
    throw new HttpsError("failed-precondition", "Already clocked in.");
  }

  const ref = await db.collection("staffShifts").add({
    tenantId,
    staffId: uid,
    clockInAt: admin.firestore.FieldValue.serverTimestamp(),
    clockOutAt: null,
  });
  return { shiftId: ref.id };
});

export const clockOut = onCall({ region: "us-central1" }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const { tenantId } = request.data as { tenantId: string };
  if (!tenantId) throw new HttpsError("invalid-argument", "Missing tenantId.");

  const openShift = await db
    .collection("staffShifts")
    .where("tenantId", "==", tenantId)
    .where("staffId", "==", uid)
    .where("clockOutAt", "==", null)
    .limit(1)
    .get();
  if (openShift.empty) {
    throw new HttpsError("failed-precondition", "Not currently clocked in.");
  }

  await openShift.docs[0].ref.update({ clockOutAt: admin.firestore.FieldValue.serverTimestamp() });
  return { ok: true };
});
