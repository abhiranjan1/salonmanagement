import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../firebase";

type ReminderChannel = "push" | "sms" | "whatsapp" | "email";

/**
 * Lets an owner/manager pick which channel appointment reminders go out
 * on — Section 9/11 of the requirements doc ("tenant-configurable reminder
 * channel"). `sendAppointmentReminders` (functions/src/notifications/reminders.ts)
 * reads this same field at send time. Writes straight to the tenant doc,
 * which Security Rules already restrict to owner/manager.
 */
export default function NotificationSettings() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [channel, setChannel] = useState<ReminderChannel>("push");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!tenantId) return;
    getDoc(doc(db, "tenants", tenantId)).then((snap) => {
      const existing = snap.data()?.notificationPreferences?.reminderChannel as ReminderChannel | undefined;
      if (existing) setChannel(existing);
    });
  }, [tenantId]);

  async function save() {
    if (!tenantId) return;
    await setDoc(
      doc(db, "tenants", tenantId),
      { notificationPreferences: { reminderChannel: channel } },
      { merge: true }
    );
    setSaved(true);
  }

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Notification settings</h1>
      <p style={{ color: "#666" }}>
        Choose how appointment reminders are sent. SMS and WhatsApp require the customer to have a phone number on
        file (set from their profile page).
      </p>
      <label style={{ display: "block", marginBottom: 16 }}>
        Reminder channel
        <select
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value as ReminderChannel);
            setSaved(false);
          }}
          style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
        >
          <option value="push">Push notification</option>
          <option value="sms">SMS</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="email">Email</option>
        </select>
      </label>
      <button onClick={save}>Save</button>
      {saved && <p style={{ color: "#2a7" }}>Saved.</p>}
    </main>
  );
}
