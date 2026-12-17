import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";

/**
 * Customer leaves a rating + review after a visit — Section 5.5/12 of the
 * requirements doc. Tied to a specific completed appointment so a review
 * can't be posted for a visit that never happened, and so a tenant can
 * respond to it against the right stylist/service.
 */
export const addReview = onCall(
  { region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to leave a review.");

    const { appointmentId, rating, text, photoUrls } = request.data as {
      appointmentId: string;
      rating: number;
      text?: string;
      photoUrls?: string[];
    };
    if (!appointmentId || !rating || rating < 1 || rating > 5) {
      throw new HttpsError("invalid-argument", "A completed appointment id and a 1-5 rating are required.");
    }

    const apptSnap = await db.collection("appointments").doc(appointmentId).get();
    const appt = apptSnap.data();
    if (!apptSnap.exists || appt?.customerId !== uid) {
      throw new HttpsError("permission-denied", "Not your appointment.");
    }
    if (appt.status !== "completed") {
      throw new HttpsError("failed-precondition", "You can only review a completed appointment.");
    }

    const existing = await db
      .collection("reviews")
      .where("appointmentId", "==", appointmentId)
      .limit(1)
      .get();
    if (!existing.empty) {
      throw new HttpsError("already-exists", "You've already reviewed this appointment.");
    }

    const reviewRef = await db.collection("reviews").add({
      tenantId: appt.tenantId,
      appointmentId,
      customerId: uid,
      staffId: appt.staffId,
      rating,
      text: text ?? "",
      photos: photoUrls ?? [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return { reviewId: reviewRef.id };
  }
);
