import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";

interface Appointment {
  id: string;
  tenantId: string;
  staffId: string;
  serviceIds: string[];
  startTime: Timestamp;
  status: string;
  paymentStatus: string;
}

/**
 * "My bookings" — closes the loop on the customer journey (Section 5.5 of
 * the requirements doc): see upcoming/past appointments, resume payment on
 * one that's still held, and leave a review once a visit is completed.
 */
export default function MyBookings() {
  const { user } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, "appointments"),
      where("customerId", "==", user.uid),
      orderBy("startTime", "desc")
    );
    return onSnapshot(q, (snap) => {
      setAppointments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "reviews"), where("customerId", "==", user.uid));
    return onSnapshot(q, (snap) => {
      setReviewed(new Set(snap.docs.map((d) => d.data().appointmentId)));
    });
  }, [user]);

  if (!user) return <p style={{ padding: 24 }}><Link to="/login">Sign in</Link> to see your bookings.</p>;

  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>My bookings</h1>
      {appointments.map((a) => (
        <BookingRow key={a.id} appointment={a} alreadyReviewed={reviewed.has(a.id)} />
      ))}
      {appointments.length === 0 && <p>No bookings yet — find a salon to get started.</p>}
    </main>
  );
}

function BookingRow({ appointment, alreadyReviewed }: { appointment: Appointment; alreadyReviewed: boolean }) {
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [amountCents, setAmountCents] = useState<number | null>(null);

  useEffect(() => {
    if (appointment.status !== "pending_payment") return;
    (async () => {
      const serviceSnaps = await Promise.all(
        appointment.serviceIds.map((id) =>
          getDoc(doc(db, "tenants", appointment.tenantId, "services", id))
        )
      );
      const total = serviceSnaps.reduce((sum, s) => sum + (s.data()?.price ?? 0), 0);
      setAmountCents(Math.round(total * 100));
    })();
  }, [appointment]);

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    try {
      const addReview = httpsCallable(functions, "addReview");
      await addReview({ appointmentId: appointment.id, rating, text: reviewText });
      setStatus("Thanks for your feedback!");
      setShowReviewForm(false);
    } catch (err: any) {
      setStatus(err.message);
    }
  }

  return (
    <div style={{ border: "1px solid #eee", borderRadius: 8, padding: 16, marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>{appointment.startTime.toDate().toLocaleString()}</strong>
        <span>{appointment.status}</span>
      </div>

      {appointment.status === "pending_payment" && amountCents !== null && (
        <Link
          to={`/salon/${appointment.tenantId}/pay/${appointment.id}?amountCents=${amountCents}&currency=usd`}
          style={{ display: "inline-block", marginTop: 8, marginRight: 12 }}
        >
          Pay now to confirm
        </Link>
      )}

      {(appointment.status === "pending_payment" || appointment.status === "confirmed") && (
        <button
          onClick={async () => {
            if (!window.confirm("Cancel this appointment?")) return;
            setStatus(null);
            try {
              const cancelAppointment = httpsCallable(functions, "cancelAppointment");
              await cancelAppointment({ appointmentId: appointment.id });
            } catch (err: any) {
              setStatus(err.message);
            }
          }}
          style={{ marginTop: 8 }}
        >
          Cancel
        </button>
      )}

      {appointment.status === "completed" && !alreadyReviewed && (
        <div style={{ marginTop: 8 }}>
          {!showReviewForm ? (
            <button onClick={() => setShowReviewForm(true)}>Leave a review</button>
          ) : (
            <form onSubmit={submitReview}>
              <div style={{ marginBottom: 8 }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    style={{ color: n <= rating ? "#f59e0b" : "#ccc", fontSize: 20, border: "none", background: "none" }}
                  >
                    ★
                  </button>
                ))}
              </div>
              <textarea
                placeholder="Tell us about your visit (optional)"
                value={reviewText}
                onChange={(e) => setReviewText(e.target.value)}
                style={{ width: "100%", minHeight: 60 }}
              />
              <button type="submit">Submit review</button>
            </form>
          )}
        </div>
      )}
      {appointment.status === "completed" && alreadyReviewed && <p style={{ color: "#666" }}>You've reviewed this visit.</p>}

      {/* Section 18's key user flow ends every visit with a "rebooking
          prompt" — nothing previously surfaced one. staffId carries
          through so "book again" defaults to the same stylist. */}
      {appointment.status === "completed" && (
        <Link
          to={`/salon/${appointment.tenantId}/book?staffId=${appointment.staffId}`}
          style={{ display: "inline-block", marginTop: 8 }}
        >
          Book again
        </Link>
      )}
      {status && <p>{status}</p>}
    </div>
  );
}
