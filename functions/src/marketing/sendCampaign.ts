import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { assertRole } from "../lib/roles";
import { writeAuditLog } from "../lib/auditLog";

type CampaignChannel = "push" | "sms" | "whatsapp" | "email";
type CampaignSegment = "all" | "has_loyalty_points";

/**
 * One-off marketing blast — Section 7.4 of the requirements doc ("marketing
 * campaign builder / audience segmentation"). Deliberately narrow in scope:
 * no scheduling, no templates, no A/B testing — just "write a message, pick
 * who gets it, send it now" via the same `notifications`/`dispatchNotification`
 * pipeline every other notification in this app uses.
 *
 * Consent is non-negotiable: every recipient must have
 * `customers/{id}.consent.marketingOptIn === true` (Section 15, set by the
 * customer themselves in their profile — see CustomerProfile.tsx), whatever
 * segment is chosen. There's no tenant-level override for this.
 *
 * "Audience" is derived from customers who have at least one appointment
 * with this tenant (there's no explicit tenant→customer roster collection
 * in this data model), capped at the most recent 500 appointments — fine
 * for a single salon's customer base, same cap pattern ReportsDashboard
 * uses for its staff leaderboard.
 */
export const sendMarketingCampaign = onCall(
  { region: "us-central1" },
  async (request) => {
    const { tenantId, channel, segment, subject, message } = request.data as {
      tenantId: string;
      channel: CampaignChannel;
      segment: CampaignSegment;
      subject?: string;
      message: string;
    };
    const actorUid = assertRole(request, tenantId, ["owner", "manager"]);

    if (!channel || !segment || !message?.trim()) {
      throw new HttpsError("invalid-argument", "channel, segment and message are required.");
    }

    // Distinct customers who've booked with this tenant, most-recent-first, capped.
    const apptSnap = await db
      .collection("appointments")
      .where("tenantId", "==", tenantId)
      .orderBy("startTime", "desc")
      .limit(500)
      .get();
    const customerIds = [...new Set(apptSnap.docs.map((d) => d.data().customerId as string))];

    const customerSnaps = await Promise.all(customerIds.map((id) => db.collection("customers").doc(id).get()));

    const recipients = customerSnaps
      .filter((snap) => snap.exists)
      .filter((snap) => snap.data()?.consent?.marketingOptIn === true)
      .filter((snap) => (segment === "all" ? true : (snap.data()?.loyaltyPoints ?? 0) > 0));

    if (recipients.length === 0) {
      throw new HttpsError("failed-precondition", "No opted-in customers match this segment.");
    }

    let sentCount = 0;
    await Promise.all(
      recipients.map(async (snap) => {
        const customerId = snap.id;
        if (channel === "push") {
          const fcmToken = snap.data()?.fcmToken;
          if (!fcmToken) return;
          await admin.messaging().send({
            token: fcmToken,
            notification: { title: subject ?? "A message from your salon", body: message },
          });
          sentCount++;
        } else {
          await db.collection("notifications").add({
            userId: customerId,
            tenantId,
            type: "marketing_campaign",
            channel,
            message,
            subject: subject ?? "A message from your salon",
            status: "queued",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          sentCount++;
        }
      })
    );

    const campaignRef = await db.collection("tenants").doc(tenantId).collection("campaigns").add({
      tenantId,
      channel,
      segment,
      subject: subject ?? null,
      message,
      recipientCount: sentCount,
      sentBy: actorUid,
      sentAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await writeAuditLog({
      tenantId,
      actorUid,
      action: "marketing.campaign_sent",
      details: { campaignId: campaignRef.id, channel, segment, recipientCount: sentCount },
    });

    return { campaignId: campaignRef.id, recipientCount: sentCount };
  }
);
