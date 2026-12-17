import { db } from "../lib/firebaseAdmin";
import { ServiceDoc, StaffDoc, AppointmentDoc } from "../lib/types";

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/**
 * Computes the open slots for a given staff member on a given date, taking
 * into account working hours, time off, existing appointments and the
 * service's buffer time. This is the single source of truth referenced in
 * Section 8 of the requirements doc — clients never compute this themselves.
 */
export async function getStaffAvailability(params: {
  tenantId: string;
  staffId: string;
  dateIso: string; // "2026-12-20", interpreted in the branch's local time zone
  totalDurationMinutes: number;
  slotGranularityMinutes?: number;
}): Promise<string[]> {
  const { tenantId, staffId, dateIso, totalDurationMinutes } = params;
  const granularity = params.slotGranularityMinutes ?? 15;

  const staffSnap = await db
    .collection("tenants")
    .doc(tenantId)
    .collection("staff")
    .doc(staffId)
    .get();
  if (!staffSnap.exists) return [];
  const staff = staffSnap.data() as StaffDoc;

  const date = new Date(`${dateIso}T00:00:00Z`);
  const dayKey = DAY_KEYS[date.getUTCDay()];
  const hours = staff.workingHours[dayKey];
  if (!hours) return []; // staff doesn't work this day

  const dayStart = toUtcMinutes(dateIso, hours.start);
  const dayEnd = toUtcMinutes(dateIso, hours.end);

  // Existing appointments for this staff member on this date.
  const dayStartTs = new Date(`${dateIso}T00:00:00Z`);
  const dayEndTs = new Date(`${dateIso}T23:59:59Z`);
  const existing = await db
    .collection("appointments")
    .where("tenantId", "==", tenantId)
    .where("staffId", "==", staffId)
    .where("startTime", ">=", dayStartTs)
    .where("startTime", "<=", dayEndTs)
    .where("status", "in", ["confirmed", "pending_payment", "in_progress"])
    .get();

  const busyRanges = existing.docs.map((d) => {
    const a = d.data() as AppointmentDoc;
    return {
      start: minutesSinceMidnightUtc(a.startTime.toDate(), dateIso),
      end: minutesSinceMidnightUtc(a.endTime.toDate(), dateIso),
    };
  });

  // Time off ranges that overlap this date.
  const timeOffRanges = (staff.timeOff ?? [])
    .map((t) => ({ start: new Date(t.start), end: new Date(t.end) }))
    .filter((t) => t.end >= dayStartTs && t.start <= dayEndTs)
    .map((t) => ({
      start: Math.max(0, minutesSinceMidnightUtc(t.start, dateIso)),
      end: Math.min(24 * 60, minutesSinceMidnightUtc(t.end, dateIso)),
    }));

  const blocked = [...busyRanges, ...timeOffRanges];

  const openMinutes = computeOpenSlotMinutes({
    dayStart,
    dayEnd,
    blocked,
    totalDurationMinutes,
    granularity,
  });
  return openMinutes.map((m) => minutesToIso(dateIso, m));
}

/**
 * Pure slot-computation core of `getStaffAvailability`, split out so it can
 * be unit-tested without a live Firestore (see
 * `functions/src/__tests__/availability.test.ts`). Given the staff member's
 * working-hours window for the day (in minutes since midnight), the set of
 * already-blocked minute ranges (existing appointments + time off), the
 * requested service duration, and the slot granularity, returns every
 * candidate start minute whose `[start, start+duration)` window doesn't
 * overlap any blocked range.
 */
export function computeOpenSlotMinutes(params: {
  dayStart: number;
  dayEnd: number;
  blocked: Array<{ start: number; end: number }>;
  totalDurationMinutes: number;
  granularity: number;
}): number[] {
  const { dayStart, dayEnd, blocked, totalDurationMinutes, granularity } = params;
  const slots: number[] = [];
  for (
    let candidate = dayStart;
    candidate + totalDurationMinutes <= dayEnd;
    candidate += granularity
  ) {
    const candidateEnd = candidate + totalDurationMinutes;
    const overlaps = blocked.some(
      (b) => candidate < b.end && candidateEnd > b.start
    );
    if (!overlaps) {
      slots.push(candidate);
    }
  }
  return slots;
}

/** Sums the duration + buffer of every requested service. */
export async function getTotalDuration(
  tenantId: string,
  serviceIds: string[]
): Promise<number> {
  const snaps = await Promise.all(
    serviceIds.map((id) =>
      db.collection("tenants").doc(tenantId).collection("services").doc(id).get()
    )
  );
  return snaps.reduce((sum, snap) => {
    if (!snap.exists) return sum;
    const s = snap.data() as ServiceDoc;
    return sum + s.durationMinutes + s.bufferMinutes;
  }, 0);
}

export function toUtcMinutes(dateIso: string, hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function minutesSinceMidnightUtc(date: Date, dateIso: string): number {
  const midnight = new Date(`${dateIso}T00:00:00Z`);
  return Math.round((date.getTime() - midnight.getTime()) / 60000);
}

export function minutesToIso(dateIso: string, minutes: number): string {
  const midnight = new Date(`${dateIso}T00:00:00Z`);
  return new Date(midnight.getTime() + minutes * 60000).toISOString();
}
