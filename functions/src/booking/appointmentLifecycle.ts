import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { isOwnerManagerStaffOrReceptionist } from "../lib/roles";

/**
 * Staff appointment-lifecycle actions — Section 6.1 of the requirements
 * doc ("staff mobile: start/complete appointment, add visit notes").
 * These are separate from `checkoutTicket` (which also sets status
 * "completed" once payment is captured) — a stylist can mark a visit
 * started/finished from their phone without touching the POS, and
 * `checkoutTicket` re-setting "completed" afterward is a no-op.
 */
export const startAppointment = onCall({ region: "us-central1" }, async (request) => {
  const { appointmentId } = request.data as { appointmentId: string };
  const appt = await requireStaffOwnedAppointment(request, appointmentId);
  if (appt.status !== "confirmed") {
    throw new HttpsError("failed-precondition", `Can't start an appointment that is ${appt.status}.`);
  }
  await db.collection("appointments").doc(appointmentId).update({ status: "in_progress" });
  return { ok: true };
});

export const finishAppointment = onCall({ region: "us-central1" }, async (request) => {
  const { appointmentId } = request.data as { appointmentId: string };
  const appt = await requireStaffOwnedAppointment(request, appointmentId);
  if (appt.status !== "in_progress" && appt.status !== "confirmed") {
    throw new HttpsError("failed-precondition", `Can't finish an appointment that is ${appt.status}.`);
  }
  await db.collection("appointments").doc(appointmentId).update({ status: "completed" });
  return { ok: true };
});

export const addAppointmentNotes = onCall({ region: "us-central1" }, async (request) => {
  const { appointmentId, notes } = request.data as { appointmentId: string; notes: string };
  if (typeof notes !== "string") throw new HttpsError("invalid-argument", "notes must be a string.");
  await requireStaffOwnedAppointment(request, appointmentId);
  await db.collection("appointments").doc(appointmentId).update({
    staffNotes: notes,
    staffNotesUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

async function requireStaffOwnedAppointment(request: CallableRequest, appointmentId: string) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  if (!appointmentId) throw new HttpsError("invalid-argument", "Missing appointmentId.");

  const snap = await db.collection("appointments").doc(appointmentId).get();
  if (!snap.exists) throw new HttpsError("not-found", "Appointment not found.");
  const appt = snap.data()!;

  const isAssignedStaff = appt.staffId === uid;
  const isManagerial = isOwnerManagerStaffOrReceptionist(request, appt.tenantId);
  if (!isAssignedStaff && !isManagerial) {
    throw new HttpsError("permission-denied", "Not your appointment.");
  }
  return appt;
}
