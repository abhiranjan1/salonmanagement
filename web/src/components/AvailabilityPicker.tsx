import { useEffect, useState, type ReactNode } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";

interface Props {
  tenantId: string;
  staffId: string; // or "any"
  serviceIds: string[];
  dateIso: string; // "2026-12-20"
  onPick: (startTimeIso: string) => void;
  /** Rendered instead of the default "no slots" message, e.g. a "Join waitlist" button (Section 8/9). */
  noSlotsContent?: ReactNode;
}

/**
 * Calls the `getAvailability` Cloud Function — slots are always computed
 * server-side (Section 8 of the requirements doc), never guessed client-side.
 */
export default function AvailabilityPicker({ tenantId, staffId, serviceIds, dateIso, onPick, noSlotsContent }: Props) {
  const [slots, setSlots] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!serviceIds.length) return;
    setLoading(true);
    setError(null);
    const getAvailability = httpsCallable(functions, "getAvailability");
    getAvailability({ tenantId, staffId, dateIso, serviceIds })
      .then((res) => setSlots((res.data as any).slots))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [tenantId, staffId, dateIso, serviceIds.join(",")]);

  if (loading) return <p>Loading available times…</p>;
  if (error) return <p style={{ color: "crimson" }}>{error}</p>;
  if (slots.length === 0) {
    return (
      <div>
        <p>No open slots this day — try another date.</p>
        {noSlotsContent}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {slots.map((slot) => (
        <button
          key={slot}
          onClick={() => onPick(slot)}
          style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #ccc", background: "#fff" }}
        >
          {new Date(slot).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </button>
      ))}
    </div>
  );
}
