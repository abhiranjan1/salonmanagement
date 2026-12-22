import { useEffect, useState } from "react";
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc, where } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../auth/AuthContext";

interface NotificationEntry {
  id: string;
  type?: string;
  subject?: string;
  message?: string;
  read?: boolean;
  createdAt?: { toDate: () => Date };
}

/**
 * In-app notification center — Section 11 of the requirements doc ("In-app
 * notification center: all of the above [push/SMS/email/WhatsApp],
 * persisted and marked read/unread"). Every channel already writes to the
 * same `notifications/{id}` collection (see notifications/dispatcher.ts),
 * so this is purely a read + mark-read UI over data that already exists —
 * no new write path except flipping `read`, which Security Rules allow a
 * user to do to their own notification and nothing else.
 */
export default function NotificationsPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<NotificationEntry[]>([]);

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    return onSnapshot(q, (snap) => {
      setEntries(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [user]);

  const markRead = (id: string) => updateDoc(doc(db, "notifications", id), { read: true });
  const unreadCount = entries.filter((e) => !e.read).length;

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Notifications {unreadCount > 0 && <span style={{ fontSize: 14, color: "#b00" }}>({unreadCount} unread)</span>}</h1>
      {entries.length === 0 && <p>You're all caught up.</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {entries.map((e) => (
          <li
            key={e.id}
            onClick={() => !e.read && markRead(e.id)}
            style={{
              padding: "12px 16px",
              marginBottom: 8,
              borderRadius: 8,
              background: e.read ? "#f7f7f7" : "#eef3ff",
              cursor: e.read ? "default" : "pointer",
              border: "1px solid #e2e2e2",
            }}
          >
            <div style={{ fontWeight: e.read ? 400 : 600 }}>{e.subject ?? e.type ?? "Update"}</div>
            <div style={{ fontSize: 14, color: "#444", whiteSpace: "pre-wrap" }}>{e.message}</div>
            <div style={{ fontSize: 12, color: "#999", marginTop: 4 }}>
              {e.createdAt?.toDate().toLocaleString() ?? "…"}
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
