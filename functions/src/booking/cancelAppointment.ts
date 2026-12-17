import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { isOwnerManagerStaffOrReceptionist } from "../lib/roles";

/**
 * Cancels an appointment — the customer who booked it, or any staff member
 * of the tenant, may cancel. This only flips status to "cancelled"; it does
 * NOT process a refund even if the appointment was already paid (refunds
 * are a separate, explicit action — see functions/src/payments/refundPayment.ts).
 * Flipping to "cancelled" is also what `onAppointmentCancelledNotifyWaitlist`
 * (functions/src/waitlist) watches for, to ping anyone waiting for that slot.
 */
export const cancelAppointment = onCall(
  { region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to cancel an appointment.");

    const { appointmentId } = request.data as { appointmentId: string };
    if (!appointmentId) throw new HttpsError("invalid-argument", "Missing appointmentId.");

    const ref = db.collection("appointments").doc(appointmentId);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError("not-found", "Appointment not found.");
    const appt = snap.data()!;

    const isOwningCustomer = appt.customerId === uid;
    const isStaff = isOwnerManagerStaffOrReceptionist(request, appt.tenantId);
    if (!isOwningCustomer && !isStaff) {
      throw new HttpsError("permission-denied", "You can't cancel this appointment.");
    }
    if (appt.status === "cancelled" || appt.status === "completed") {
      throw new HttpsError("failed-precondition", `Appointment is already ${appt.status}.`);
    }

    await ref.update({
      status: "cancelled",
      cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
      cancelledBy: uid,
    });

    return { cancelled: true };
  }
);
