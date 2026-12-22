import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";

interface Review {
  id: string;
  staffId: string;
  rating: number;
  text?: string;
  photos?: string[];
  ownerResponse?: string;
  flagged?: boolean;
  flagReason?: string;
  createdAt?: { toDate: () => Date };
}

/**
 * Owner/manager review management — Section 12 of the requirements doc:
 * "owner can respond publicly" and review moderation ("flag inappropriate
 * reviews for platform review — not silently delete, to preserve trust").
 * There was previously no salon-facing place to even see reviews come in
 * (only the customer's own "already reviewed?" check on MyBookings read
 * this collection) — this is that missing page.
 */
export default function ReviewManagement() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!tenantId) return;
    const q = query(collection(db, "reviews"), where("tenantId", "==", tenantId), orderBy("createdAt", "desc"));
    return onSnapshot(q, (snap) => {
      setReviews(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [tenantId]);

  const respond = httpsCallable(functions, "respondToReview");
  const flag = httpsCallable(functions, "flagReview");

  async function submitResponse(reviewId: string) {
    const response = responseDrafts[reviewId]?.trim();
    if (!response) return;
    await respond({ reviewId, response });
    setResponseDrafts({ ...responseDrafts, [reviewId]: "" });
  }

  async function submitFlag(reviewId: string) {
    const reason = window.prompt("Why are you flagging this review for platform review?");
    if (!reason?.trim()) return;
    await flag({ reviewId, reason: reason.trim() });
  }

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Reviews</h1>
      {reviews.length === 0 && <p>No reviews yet.</p>}
      {reviews.map((r) => (
        <div key={r.id} style={{ border: "1px solid #eee", borderRadius: 8, padding: 16, marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <strong>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</strong>
            <span style={{ fontSize: 12, color: "#999" }}>{r.createdAt?.toDate().toLocaleDateString() ?? ""}</span>
          </div>
          <p>{r.text}</p>
          {r.photos && r.photos.length > 0 && (
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              {r.photos.map((url, i) => (
                <img key={i} src={url} alt="" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 4 }} />
              ))}
            </div>
          )}
          {r.flagged && (
            <p style={{ color: "#b45309", fontSize: 13 }}>
              Flagged for platform review{r.flagReason ? `: ${r.flagReason}` : ""}
            </p>
          )}
          {r.ownerResponse ? (
            <div style={{ background: "#f7f7f7", borderRadius: 6, padding: 10, marginTop: 8 }}>
              <strong style={{ fontSize: 13 }}>Your response:</strong>
              <p style={{ margin: "4px 0 0" }}>{r.ownerResponse}</p>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input
                placeholder="Write a public response…"
                style={{ flex: 1 }}
                value={responseDrafts[r.id] ?? ""}
                onChange={(e) => setResponseDrafts({ ...responseDrafts, [r.id]: e.target.value })}
              />
              <button onClick={() => submitResponse(r.id)}>Respond</button>
            </div>
          )}
          {!r.flagged && (
            <button onClick={() => submitFlag(r.id)} style={{ marginTop: 8, fontSize: 12 }}>
              Flag for platform review
            </button>
          )}
        </div>
      ))}
    </main>
  );
}
