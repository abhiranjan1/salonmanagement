import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { db, admin } from "../lib/firebaseAdmin";
import { WaitlistEntryDoc } from "../lib/types";

/**
 * When an appointment is cancelled, notify whoever's been waiting for
 * that day/staff member — Section 8/9 of the requirements doc. This is a
 * notify-only trigger (no auto-booking): it writes a `notifications` doc
 * telling the customer a slot opened up and to go book it themselves,
 * since auto-booking on their behalf would mean charging them without
 * explicit action. The booking engine's own transaction (createAppointment)
 * still protects against two notified customers racing for the same slot.
 */
export const onAppointmentCancelledNotifyWaitlist = onDocumentUpdated(
  "appointments/{appointmentId}",
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    if (before.status === "cancelled" || after.status !== "cancelled") return;

    const tenantId: string = after.tenantId;
    const branchId: string = after.branchId;
    const staffId: string = after.staffId;
    const serviceIds: string[] = after.serviceIds ?? [];
    const dateIso = (after.startTime.toDate() as Date).toISOString().slice(0, 10);

    const waitlistSnap = await db
      .collection("waitlistEntries")
      .where("tenantId", "==", tenantId)
      .where("branchId", "==", branchId)
      .where("desiredDateIso", "==", dateIso)
      .where("status", "==", "waiting")
      .orderBy("createdAt", "asc")
      .limit(10)
      .get();

    const matches = waitlistSnap.docs.filter((d) => {
      const w = d.data() as WaitlistEntryDoc;
      const staffMatches = w.staffId === "any" || w.staffId === staffId;
      const serviceOverlap = w.serviceIds.some((id) => serviceIds.includes(id));
      return staffMatches && serviceOverlap;
    });

    // Notify the first 3 in line — not everyone, so the front-runners get
    // first crack rather than a stampede on the same freed-up slot.
    const toNotify = matches.slice(0, 3);

    await Promise.all(
      toNotify.map(async (d) => {
        const customerId = (d.data() as WaitlistEntryDoc).customerId;
        await d.ref.update({ status: "notified", notifiedAt: admin.firestore.FieldValue.serverTimestamp() });
        await db.collection("notifications").add({
          userId: customerId,
          tenantId,
          type: "waitlist_opening",
          channel: "push",
          status: "queued",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Mirrors sendAppointmentReminders' pattern: the notifications doc
        // is the audit record, the FCM send below is the actual push.
        const customerSnap = await db.collection("customers").doc(customerId).get();
        const fcmToken = customerSnap.data()?.fcmToken;
        if (fcmToken) {
          await admin.messaging().send({
            token: fcmToken,
            notification: {
              title: "A spot opened up!",
              body: "Someone just cancelled — book now before it's gone.",
            },
            data: { tenantId },
          });
        }
      })
    );
  }
);
