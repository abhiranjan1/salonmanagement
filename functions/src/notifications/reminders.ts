import { onSchedule } from "firebase-functions/v2/scheduler";
import { db, admin } from "../lib/firebaseAdmin";

type ReminderChannel = "push" | "sms" | "whatsapp" | "email";

/**
 * Runs every 15 minutes. Finds confirmed appointments starting in roughly
 * 24 hours or 2 hours (the default reminder lead times from Section 11 of
 * the requirements doc — configurable per tenant in a later iteration) and
 * sends a reminder via whichever channel the tenant has configured
 * (`tenants/{id}.notificationPreferences.reminderChannel`, settable in the
 * admin "Notification settings" page — defaults to push if unset).
 * Push is sent directly here via FCM; sms/whatsapp/email are handed off to
 * `dispatchNotification` by writing a queued `notifications` doc, the same
 * centralized dispatcher checkout/booking-confirmation use.
 */
export const sendAppointmentReminders = onSchedule(
  { schedule: "every 15 minutes", region: "us-central1" },
  async () => {
    const now = Date.now();
    const leadTimesMinutes = [24 * 60, 2 * 60];
    const windowMinutes = 15;
    const tenantChannelCache = new Map<string, ReminderChannel>();

    async function getReminderChannel(tenantId: string): Promise<ReminderChannel> {
      if (tenantChannelCache.has(tenantId)) return tenantChannelCache.get(tenantId)!;
      const tenantSnap = await db.collection("tenants").doc(tenantId).get();
      const channel = (tenantSnap.data()?.notificationPreferences?.reminderChannel as ReminderChannel) ?? "push";
      tenantChannelCache.set(tenantId, channel);
      return channel;
    }

    for (const leadMinutes of leadTimesMinutes) {
      const windowStart = new Date(now + (leadMinutes - windowMinutes / 2) * 60000);
      const windowEnd = new Date(now + (leadMinutes + windowMinutes / 2) * 60000);

      const snap = await db
        .collection("appointments")
        .where("status", "==", "confirmed")
        .where("startTime", ">=", windowStart)
        .where("startTime", "<=", windowEnd)
        .get();

      await Promise.all(
        snap.docs.map(async (doc) => {
          const appt = doc.data();
          const alreadySent = await db
            .collection("notifications")
            .where("appointmentId", "==", doc.id)
            .where("leadMinutes", "==", leadMinutes)
            .limit(1)
            .get();
          if (!alreadySent.empty) return;

          const channel = await getReminderChannel(appt.tenantId);
          const body =
            leadMinutes === 24 * 60 ? "You have an appointment tomorrow." : "Your appointment is in 2 hours.";

          await db.collection("notifications").add({
            userId: appt.customerId,
            appointmentId: doc.id,
            tenantId: appt.tenantId,
            type: "appointment_reminder",
            leadMinutes,
            channel,
            message: body,
            subject: "Upcoming appointment",
            status: "queued",
            sentAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          if (channel === "push") {
            const tokenSnap = await db.collection("customers").doc(appt.customerId).get();
            const fcmToken = tokenSnap.data()?.fcmToken;
            if (fcmToken) {
              await admin.messaging().send({
                token: fcmToken,
                notification: { title: "Upcoming appointment", body },
                data: { appointmentId: doc.id },
              });
            }
            // Non-push channels (sms/whatsapp/email) are left as "queued" —
            // dispatchNotification (functions/src/notifications/dispatcher.ts)
            // picks them up via its onDocumentCreated trigger and sends them.
          }
        })
      );
    }
  }
);
