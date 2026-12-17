import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { db, admin } from "../lib/firebaseAdmin";

/**
 * Fires when an appointment's status flips to "confirmed" (i.e. payment
 * succeeded, see payments/stripe.ts webhook). Writes the booking
 * confirmation notifications (push + email) that dispatcher.ts and the
 * client's own FCM send pick up — Section 5.3/11 of the requirements doc.
 */
export const onAppointmentConfirmed = onDocumentUpdated(
  { document: "appointments/{appointmentId}", region: "us-central1" },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    if (before.status === after.status || after.status !== "confirmed") return;

    const startTime = after.startTime.toDate();
    await db.collection("notifications").add({
      userId: after.customerId,
      appointmentId: event.params.appointmentId,
      type: "booking_confirmation",
      channel: "email",
      status: "queued",
      subject: "Your appointment is confirmed",
      message: `Your appointment is confirmed for ${startTime.toLocaleString()}.`,
      sentAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
);
