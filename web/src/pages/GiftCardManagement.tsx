import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase";

interface GiftCard {
  id: string;
  code: string;
  initialValue: number;
  balance: number;
  status: "active" | "depleted";
}

/**
 * Read-only view of issued gift cards — Section 9 of the requirements doc.
 * Gift cards can only be created by a real Stripe payment (purchaseGiftCard
 * callable + webhook), never written directly by a client, so there's no
 * "issue manually" button here — a complimentary/comped gift card would
 * need a separate admin-only Cloud Function, which is not yet built.
 */
export default function GiftCardManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [cards, setCards] = useState<GiftCard[]>([]);

  useEffect(() => {
    if (!tenantId) return;
    const q = query(collection(db, "giftCards"), where("tenantId", "==", tenantId), orderBy("createdAt", "desc"));
    return onSnapshot(q, (snap) => {
      setCards(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  return (
    <main style={{ maxWidth: 700, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Gift cards</h1>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #ccc" }}>
            <th>Code</th><th>Initial value</th><th>Balance</th><th>Status</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => (
            <tr key={c.id} style={{ borderBottom: "1px solid #eee" }}>
              <td style={{ fontFamily: "monospace" }}>{c.code}</td>
              <td>${c.initialValue.toFixed(2)}</td>
              <td>${c.balance.toFixed(2)}</td>
              <td>{c.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {cards.length === 0 && <p>No gift cards issued yet.</p>}
    </main>
  );
}
