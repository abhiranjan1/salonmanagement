import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { defineSecret } from "firebase-functions/params";
import { db } from "../lib/firebaseAdmin";

const twilioAccountSid = defineSecret("TWILIO_ACCOUNT_SID");
const twilioAuthToken = defineSecret("TWILIO_AUTH_TOKEN");
const twilioFromNumber = defineSecret("TWILIO_FROM_NUMBER");
const twilioWhatsappFrom = defineSecret("TWILIO_WHATSAPP_FROM");
const sendgridApiKey = defineSecret("SENDGRID_API_KEY");
const sendgridFromEmail = defineSecret("SENDGRID_FROM_EMAIL");

/**
 * Fires whenever anything (the reminder scheduler, checkout, booking
 * confirmation) writes a `notifications/{id}` doc with channel "sms",
 * "whatsapp" or "email". Looks up the recipient's contact info and
 * dispatches via Twilio or SendGrid, then records delivery status —
 * centralizing all outbound messaging in one place (Section 11 of the
 * requirements doc), rather than scattering provider calls across every
 * function that wants to notify someone.
 */
export const dispatchNotification = onDocumentCreated(
  {
    document: "notifications/{notificationId}",
    secrets: [twilioAccountSid, twilioAuthToken, twilioFromNumber, twilioWhatsappFrom, sendgridApiKey, sendgridFromEmail],
    region: "us-central1",
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const notification = snap.data();
    if (notification.channel === "push" || notification.status !== "queued") {
      // Push is sent directly by the caller via FCM (see reminders.ts);
      // this dispatcher only owns SMS/WhatsApp/email.
      return;
    }

    // Most notifications are to a customer, looked up by id. A few (like
    // the low-stock alert in inventory/lowStockAlert.ts) are to a staff
    // member/owner instead, and already know the recipient's email/phone
    // directly — `directEmail`/`directPhone` skips the customer lookup
    // for those rather than requiring every staff doc to be shaped like
    // a customer doc.
    let email: string | undefined = notification.directEmail;
    let phone: string | undefined = notification.directPhone;
    if (!email && !phone) {
      const customerSnap = await db.collection("customers").doc(notification.userId).get();
      const customer = customerSnap.data();
      if (!customer) {
        await snap.ref.update({ status: "failed", error: "recipient not found" });
        return;
      }
      email = customer.email;
      phone = customer.phone;
    }

    try {
      if (notification.channel === "sms" || notification.channel === "whatsapp") {
        if (!phone) throw new Error("recipient has no phone number on file");
        await sendViaTwilio({
          to: phone,
          body: notification.message ?? defaultMessage(notification),
          whatsapp: notification.channel === "whatsapp",
        });
      } else if (notification.channel === "email") {
        if (!email) throw new Error("recipient has no email on file");
        await sendViaSendGrid({
          to: email,
          subject: notification.subject ?? "Update from your salon",
          body: notification.message ?? defaultMessage(notification),
        });
      }
      await snap.ref.update({ status: "sent", sentAtActual: new Date().toISOString() });
    } catch (err: any) {
      await snap.ref.update({ status: "failed", error: err.message });
    }
  }
);

function defaultMessage(notification: FirebaseFirestore.DocumentData): string {
  if (notification.type === "appointment_reminder") {
    return notification.leadMinutes >= 24 * 60
      ? "Reminder: you have an appointment tomorrow."
      : "Reminder: your appointment is in 2 hours.";
  }
  return "You have an update from your salon.";
}

async function sendViaTwilio(params: { to: string; body: string; whatsapp: boolean }) {
  const sid = twilioAccountSid.value();
  const token = twilioAuthToken.value();
  const from = params.whatsapp ? `whatsapp:${twilioWhatsappFrom.value()}` : twilioFromNumber.value();
  const to = params.whatsapp ? `whatsapp:${params.to}` : params.to;

  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ From: from, To: to, Body: params.body }).toString(),
  });
  if (!res.ok) throw new Error(`Twilio error ${res.status}: ${await res.text()}`);
}

async function sendViaSendGrid(params: { to: string; subject: string; body: string }) {
  const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sendgridApiKey.value()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: params.to }] }],
      from: { email: sendgridFromEmail.value() },
      subject: params.subject,
      content: [{ type: "text/plain", value: params.body }],
    }),
  });
  if (!res.ok) throw new Error(`SendGrid error ${res.status}: ${await res.text()}`);
}
