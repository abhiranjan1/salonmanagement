import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db } from "../lib/firebaseAdmin";
import { bookAppointmentSlot } from "./createAppointment";

export type RecurrenceFrequency = "weekly" | "biweekly" | "monthly";

interface CreateRecurringAppointmentsRequest {
  tenantId: string;
  branchId: string;
  staffId: string; // or "any" — resolved independently for each occurrence
  serviceIds: string[];
  startTimeIso: string; // first occurrence
  frequency: RecurrenceFrequency;
  occurrences: number; // including the first one, max 26
}

const DAY_MS = 24 * 60 * 60 * 1000;

function nextDate(date: Date, frequency: RecurrenceFrequency): Date {
  if (frequency === "weekly") return new Date(date.getTime() + 7 * DAY_MS);
  if (frequency === "biweekly") return new Date(date.getTime() + 14 * DAY_MS);
  // monthly: same day-of-month, next month (handles month-length drift via setMonth).
  const d = new Date(date);
  d.setMonth(d.getMonth() + 1);
  return d;
}

/**
 * Books a repeating series (e.g. "every Tuesday at 2pm for 8 weeks") —
 * Section 8/9 of the requirements doc. Each occurrence is booked
 * independently via `bookAppointmentSlot` (the same atomic, conflict-safe
 * core `createAppointment` uses), tagged with a shared `seriesId`. A
 * future occurrence being already taken does NOT fail the whole series —
 * it's reported back so the customer can see which dates didn't make it
 * and book around them individually.
 */
export const createRecurringAppointments = onCall(
  { region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to book a recurring appointment.");

    const data = request.data as CreateRecurringAppointmentsRequest;
    if (!data?.tenantId || !data?.serviceIds?.length || !data?.startTimeIso || !data?.frequency) {
      throw new HttpsError("invalid-argument", "Missing recurring booking details.");
    }
    const occurrences = Math.min(Math.max(data.occurrences ?? 1, 1), 26);

    const seriesRef = db.collection("appointmentSeries").doc();
    await seriesRef.set({
      tenantId: data.tenantId,
      branchId: data.branchId,
      customerId: uid,
      staffId: data.staffId,
      serviceIds: data.serviceIds,
      frequency: data.frequency,
      occurrencesRequested: occurrences,
      createdAt: new Date(),
    });

    let cursor = new Date(data.startTimeIso);
    const booked: Array<{ appointmentId: string; startTime: string }> = [];
    const failed: string[] = [];

    for (let i = 0; i < occurrences; i++) {
      const result = await bookAppointmentSlot({
        tenantId: data.tenantId,
        branchId: data.branchId,
        staffId: data.staffId,
        customerId: uid,
        serviceIds: data.serviceIds,
        startTime: cursor,
        seriesId: seriesRef.id,
      });
      if (result) {
        booked.push({ appointmentId: result.appointmentId, startTime: result.startTime });
      } else {
        failed.push(cursor.toISOString());
      }
      cursor = nextDate(cursor, data.frequency);
    }

    if (booked.length === 0) {
      throw new HttpsError("already-exists", "None of the requested dates were available.");
    }

    return { seriesId: seriesRef.id, booked, failed };
  }
);
