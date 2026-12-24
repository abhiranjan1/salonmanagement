import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { httpsCallable } from "firebase/functions";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db, functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";
import { useBranches } from "../hooks/useBranches";
import AvailabilityPicker from "../components/AvailabilityPicker";

interface Service {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  eligibleStaff: string[];
  branchId: string;
}

interface Staff {
  id: string;
  name: string;
  branchId: string;
}

/**
 * Customer booking flow — Section 5.3 of the requirements doc:
 * select service(s) -> select stylist -> select slot -> confirm -> pay.
 * Services and stylists are now read live from Firestore (tenants/{id}/services
 * and /staff) instead of the raw-text-id placeholder.
 */
export default function BookingPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [search] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const branches = useBranches(tenantId);
  const [branchId, setBranchId] = useState("main");
  const [services, setServices] = useState<Service[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [staffId, setStaffId] = useState(() => search.get("staffId") ?? "any");
  const [dateIso, setDateIso] = useState(new Date().toISOString().slice(0, 10));
  const [confirmed, setConfirmed] = useState<{ appointmentId: string; startTime: string } | null>(null);
  const [recurringResult, setRecurringResult] = useState<{ booked: number; failed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<"weekly" | "biweekly" | "monthly">("weekly");
  const [occurrences, setOccurrences] = useState(4);
  const [waitlistStatus, setWaitlistStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    (async () => {
      const [serviceSnap, staffSnap] = await Promise.all([
        getDocs(collection(db, "tenants", tenantId, "services")),
        getDocs(collection(db, "tenants", tenantId, "staff")),
      ]);
      setServices(serviceSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      setStaffList(staffSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    })();
  }, [tenantId]);

  // Section 17's data model lists `preferredStylistId` on the customer doc.
  // A customer can visit several tenants, so we key it per-tenant rather
  // than have one salon's preference clobber another's; checkoutTicket
  // writes this after every staff-specific (non-"any") checkout.
  useEffect(() => {
    if (!user || !tenantId) return;
    getDoc(doc(db, "customers", user.uid)).then((snap) => {
      const preferred = snap.data()?.preferredStylistByTenant?.[tenantId];
      if (preferred) setStaffId((current) => (current === "any" ? preferred : current));
    });
  }, [user, tenantId]);

  const branchServices = useMemo(() => services.filter((s) => s.branchId === branchId), [services, branchId]);
  const branchStaff = useMemo(() => staffList.filter((s) => s.branchId === branchId), [staffList, branchId]);

  // Only offer stylists eligible for every selected service, at this branch.
  const eligibleStaff = useMemo(() => {
    if (selectedServiceIds.length === 0) return branchStaff;
    const selected = branchServices.filter((s) => selectedServiceIds.includes(s.id));
    return branchStaff.filter((member) => selected.every((s) => s.eligibleStaff?.includes(member.id)));
  }, [branchStaff, branchServices, selectedServiceIds]);

  function toggleService(id: string) {
    setSelectedServiceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const totalPrice = branchServices
    .filter((s) => selectedServiceIds.includes(s.id))
    .reduce((sum, s) => sum + s.price, 0);

  async function handlePick(startTimeIso: string) {
    if (!tenantId) return;
    if (!user) {
      setError("Please sign in before booking.");
      return;
    }
    setBooking(true);
    setError(null);
    try {
      if (repeat) {
        const createRecurringAppointments = httpsCallable(functions, "createRecurringAppointments");
        const res = await createRecurringAppointments({
          tenantId,
          branchId,
          staffId,
          serviceIds: selectedServiceIds,
          startTimeIso,
          frequency,
          occurrences,
        });
        const data = res.data as { booked: Array<{ appointmentId: string }>; failed: string[] };
        setRecurringResult({ booked: data.booked.length, failed: data.failed.length });
      } else {
        const createAppointment = httpsCallable(functions, "createAppointment");
        const res = await createAppointment({
          tenantId,
          branchId,
          staffId,
          serviceIds: selectedServiceIds,
          startTimeIso,
        });
        const data = res.data as { appointmentId: string; startTime: string };
        setConfirmed({ appointmentId: data.appointmentId, startTime: data.startTime });
      }
    } catch (err: any) {
      setError(err.message ?? "That slot was just taken — pick another time.");
    } finally {
      setBooking(false);
    }
  }

  async function handleJoinWaitlist() {
    if (!tenantId) return;
    if (!user) {
      setError("Please sign in before joining the waitlist.");
      return;
    }
    setWaitlistStatus(null);
    try {
      const joinWaitlist = httpsCallable(functions, "joinWaitlist");
      await joinWaitlist({
        tenantId,
        branchId,
        staffId,
        serviceIds: selectedServiceIds,
        desiredDateIso: dateIso,
      });
      setWaitlistStatus("You're on the waitlist — we'll notify you if a spot opens up.");
    } catch (err: any) {
      setWaitlistStatus(err.message);
    }
  }

  if (recurringResult) {
    return (
      <main style={{ maxWidth: 480, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
        <h1>Series booked</h1>
        <p>
          {recurringResult.booked} appointment{recurringResult.booked === 1 ? "" : "s"} held
          {recurringResult.failed > 0 && `, ${recurringResult.failed} date(s) weren't available`}.
        </p>
        <p>Head to My Bookings to pay for and confirm each one.</p>
        <Link to="/bookings">Go to My Bookings</Link>
      </main>
    );
  }

  if (confirmed) {
    const amountCents = Math.round(totalPrice * 100);
    return (
      <main style={{ maxWidth: 480, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
        <h1>Booking held</h1>
        <p>
          Appointment <code>{confirmed.appointmentId}</code> at{" "}
          {new Date(confirmed.startTime).toLocaleString()}.
        </p>
        <p>Your slot is held but not yet confirmed — pay now to secure it.</p>
        <button
          style={{ padding: 12, width: "100%" }}
          onClick={() =>
            navigate(`/salon/${tenantId}/pay/${confirmed.appointmentId}?amountCents=${amountCents}&currency=usd`)
          }
        >
          Pay {totalPrice.toFixed(2)} now
        </button>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>Book an appointment</h1>
      {!user && (
        <p>
          <Link to="/login">Sign in</Link> to book an appointment.
        </p>
      )}
      <p style={{ fontSize: 14 }}>
        <Link to={`/salon/${tenantId}/packages`}>Buy a package</Link>
        {" · "}
        <Link to={`/salon/${tenantId}/memberships`}>Memberships</Link>
        {" · "}
        <Link to={`/salon/${tenantId}/gift-cards`}>Gift cards</Link>
      </p>

      {branches.length > 1 && (
        <label style={{ display: "block", marginBottom: 12 }}>
          Location
          <select
            style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setSelectedServiceIds([]);
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </label>
      )}

      <h3>Services</h3>
      <div style={{ marginBottom: 16 }}>
        {branchServices.map((s) => (
          <label key={s.id} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid #eee" }}>
            <span>
              <input
                type="checkbox"
                checked={selectedServiceIds.includes(s.id)}
                onChange={() => toggleService(s.id)}
                style={{ marginRight: 8 }}
              />
              {s.name} ({s.durationMinutes} min)
            </span>
            <span>{s.price}</span>
          </label>
        ))}
        {branchServices.length === 0 && <p>No services yet for this location.</p>}
      </div>

      <label style={{ display: "block", marginBottom: 12 }}>
        Stylist
        <select
          style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
          value={staffId}
          onChange={(e) => setStaffId(e.target.value)}
        >
          <option value="any">Any available</option>
          {eligibleStaff.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>

      <label style={{ display: "block", marginBottom: 12 }}>
        Date
        <input
          type="date"
          style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
          value={dateIso}
          onChange={(e) => setDateIso(e.target.value)}
        />
      </label>

      <label style={{ display: "block", marginBottom: 12 }}>
        <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} style={{ marginRight: 8 }} />
        Repeat this booking
      </label>
      {repeat && (
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <select value={frequency} onChange={(e) => setFrequency(e.target.value as any)}>
            <option value="weekly">Weekly</option>
            <option value="biweekly">Every 2 weeks</option>
            <option value="monthly">Monthly</option>
          </select>
          <input
            type="number"
            min={2}
            max={26}
            value={occurrences}
            onChange={(e) => setOccurrences(Number(e.target.value))}
            style={{ width: 60 }}
          />
          <span>times</span>
        </div>
      )}

      {selectedServiceIds.length > 0 && (
        <AvailabilityPicker
          tenantId={tenantId!}
          staffId={staffId}
          serviceIds={selectedServiceIds}
          dateIso={dateIso}
          onPick={handlePick}
          noSlotsContent={
            <button onClick={handleJoinWaitlist}>Join waitlist for this day</button>
          }
        />
      )}

      {waitlistStatus && <p>{waitlistStatus}</p>}
      {booking && <p>Booking…</p>}
      {error && <p style={{ color: "crimson" }}>{error}</p>}
    </main>
  );
}
