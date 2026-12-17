import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";

interface Campaign {
  id: string;
  channel: string;
  segment: string;
  subject?: string;
  message: string;
  recipientCount: number;
  sentAt?: { toDate: () => Date };
}

/**
 * Marketing campaign / bulk-send — Section 7.4 of the requirements doc.
 * Every send only reaches customers who've opted in to marketing messages
 * (Section 15 consent) — see `sendMarketingCampaign`'s own comment for why
 * that's enforced server-side with no override here.
 */
export default function MarketingCampaigns() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [channel, setChannel] = useState<"push" | "sms" | "whatsapp" | "email">("email");
  const [segment, setSegment] = useState<"all" | "has_loyalty_points">("all");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  useEffect(() => {
    if (!tenantId) return;
    const q = query(collection(db, "tenants", tenantId, "campaigns"), orderBy("sentAt", "desc"), limit(50));
    return onSnapshot(q, (snap) => {
      setCampaigns(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  async function send() {
    if (!tenantId || !message.trim()) return;
    if (!window.confirm("Send this campaign now? This can't be undone.")) return;
    setSending(true);
    setStatus(null);
    try {
      const sendMarketingCampaign = httpsCallable(functions, "sendMarketingCampaign");
      const res = await sendMarketingCampaign({ tenantId, channel, segment, subject: subject || undefined, message });
      const data = res.data as { recipientCount: number };
      setStatus(`Sent to ${data.recipientCount} customer${data.recipientCount === 1 ? "" : "s"}.`);
      setMessage("");
      setSubject("");
    } catch (err: any) {
      setStatus(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <main style={{ maxWidth: 700, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Marketing campaigns</h1>
      <p style={{ color: "#666" }}>
        Only reaches customers who've opted in to marketing messages in their profile — opting out always wins.
      </p>

      <label style={{ display: "block", marginBottom: 8 }}>
        Channel
        <select value={channel} onChange={(e) => setChannel(e.target.value as any)} style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}>
          <option value="email">Email</option>
          <option value="sms">SMS</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="push">Push notification</option>
        </select>
      </label>
      <label style={{ display: "block", marginBottom: 8 }}>
        Audience
        <select value={segment} onChange={(e) => setSegment(e.target.value as any)} style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}>
          <option value="all">All opted-in customers</option>
          <option value="has_loyalty_points">Opted-in customers with loyalty points</option>
        </select>
      </label>
      {channel === "email" && (
        <label style={{ display: "block", marginBottom: 8 }}>
          Subject
          <input value={subject} onChange={(e) => setSubject(e.target.value)} style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }} />
        </label>
      )}
      <label style={{ display: "block", marginBottom: 8 }}>
        Message
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          style={{ display: "block", width: "100%", padding: 8, marginTop: 4, minHeight: 100 }}
        />
      </label>
      <button onClick={send} disabled={sending || !message.trim()}>
        {sending ? "Sending…" : "Send campaign"}
      </button>
      {status && <p>{status}</p>}

      <h3 style={{ marginTop: 32 }}>Past campaigns</h3>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>When</th><th>Channel</th><th>Segment</th><th>Recipients</th><th>Message</th>
          </tr>
        </thead>
        <tbody>
          {campaigns.map((c) => (
            <tr key={c.id} style={{ borderBottom: "1px solid #eee" }}>
              <td>{c.sentAt?.toDate().toLocaleString() ?? "…"}</td>
              <td>{c.channel}</td>
              <td>{c.segment}</td>
              <td>{c.recipientCount}</td>
              <td style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {campaigns.length === 0 && <p>No campaigns sent yet.</p>}
    </main>
  );
}
