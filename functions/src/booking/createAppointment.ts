import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, admin } from "../lib/firebaseAdmin";
import { CreateAppointmentRequest, ServiceDoc } from "../lib/types";
import { assertTenantActive } from "../lib/tenantStatus";
import { getTotalDuration } from "./availability";

/**
 * Callable Cloud Function: the ONLY way an appointment is created.
 * Implements Section 8 of the requirements doc:
 *  - computes availability server-side
 *  - uses a Firestore transaction to atomically check-and-write, so two
 *    simultaneous requests for the same slot cannot both succeed
 *  - applies the service's buffer time
 *  - supports "any available" staff auto-assignment
 */
export const createAppointment = onCall(
  { region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Sign in to book an appointment.");
    }

    const data = request.data as CreateAppointmentRequest;
    if (!data?.tenantId || !data?.serviceIds?.length || !data?.startTimeIso) {
      throw new HttpsError("invalid-argument", "Missing booking details.");
    }

    const result = await bookAppointmentSlot({
      tenantId: data.tenantId,
      branchId: data.branchId,
      staffId: data.staffId,
      customerId: uid,
      serviceIds: data.serviceIds,
      startTime: new Date(data.startTimeIso),
    });

    if (!result) {
      throw new HttpsError(
        "already-exists",
        "That slot is no longer available. Please pick another time."
      );
    }
    return result;
  }
);

/**
 * The reusable booking core — resolves "any available" staff, then tries
 * each eligible candidate in its own transaction. Used directly by the
 * `createAppointment` callable above, and looped by
 * `createRecurringAppointments` (functions/src/booking/createRecurringAppointments.ts)
 * to book a weekly/biweekly/monthly series one occurrence at a time.
 */
export async function bookAppointmentSlot(params: {
  tenantId: string;
  branchId: string;
  staffId: string; // or "any"
  customerId: string;
  serviceIds: string[];
  startTime: Date;
  seriesId?: string;
}): Promise<{ appointmentId: string; staffId: string; startTime: string; endTime: string } | null> {
  await assertTenantActive(params.tenantId);
  const totalDuration = await getTotalDuration(params.tenantId, params.serviceIds);
  if (totalDuration <= 0) {
    throw new HttpsError("invalid-argument", "Invalid service selection.");
  }

  const endTime = new Date(params.startTime.getTime() + totalDuration * 60000);

  const candidateStaffIds = await resolveCandidateStaff(
    params.tenantId,
    params.serviceIds,
    params.staffId
  );
  if (candidateStaffIds.length === 0) {
    throw new HttpsError(
      "failed-precondition",
      "No staff member can perform all requested services."
    );
  }

  for (const staffId of candidateStaffIds) {
    const appointmentId = await tryBookWithTransaction({
      tenantId: params.tenantId,
      branchId: params.branchId,
      staffId,
      customerId: params.customerId,
      serviceIds: params.serviceIds,
      startTime: params.startTime,
      endTime,
      seriesId: params.seriesId,
    });
    if (appointmentId) {
      return {
        appointmentId,
        staffId,
        startTime: params.startTime.toISOString(),
        endTime: endTime.toISOString(),
      };
    }
  }
  return null;
}

async function resolveCandidateStaff(
  tenantId: string,
  serviceIds: string[],
  requestedStaffId: string
): Promise<string[]> {
  if (requestedStaffId && requestedStaffId !== "any") {
    return [requestedStaffId];
  }
  // "any available": staff eligible for every requested service.
  const serviceSnaps = await Promise.all(
    serviceIds.map((id) =>
      db.collection("tenants").doc(tenantId).collection("services").doc(id).get()
    )
  );
  const eligibleSets = serviceSnaps.map(
    (s) => new Set((s.data() as ServiceDoc | undefined)?.eligibleStaff ?? [])
  );
  if (eligibleSets.length === 0) return [];
  const [first, ...rest] = eligibleSets;
  const intersection = [...first].filter((id) => rest.every((s) => s.has(id)));
  return intersection;
}

/**
 * The atomic core: inside one Firestore transaction, re-check for any
 * overlapping appointment for this staff member, and only write the new
 * appointment if none exists. Firestore transactions retry automatically
 * on contention, so two near-simultaneous calls for the same slot cannot
 * both observe "no conflict" and both write.
 */
async function tryBookWithTransaction(params: {
  tenantId: string;
  branchId: string;
  staffId: string;
  customerId: string;
  serviceIds: string[];
  startTime: Date;
  endTime: Date;
  seriesId?: string;
}): Promise<string | null> {
  const { tenantId, branchId, staffId, customerId, serviceIds, startTime, endTime, seriesId } = params;

  return db.runTransaction(async (tx) => {
    const staffRef = db.collection("tenants").doc(tenantId).collection("staff").doc(staffId);
    const staffSnap = await tx.get(staffRef);
    if (!staffSnap.exists) return null;

    // Overlap check: any confirmed/pending/in_progress appointment for this
    // staff member whose [startTime, endTime) intersects the requested range.
    // Firestore can't express an OR of two inequality ranges in one query, so
    // we fetch same-day appointments and check overlap in memory inside the
    // transaction (bounded by one staff member's one-day load — cheap).
    const dayStart = new Date(startTime);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(startTime);
    dayEnd.setUTCHours(23, 59, 59, 999);

    const existingQuery = db
      .collection("appointments")
      .where("tenantId", "==", tenantId)
      .where("staffId", "==", staffId)
      .where("startTime", ">=", dayStart)
      .where("startTime", "<=", dayEnd)
      .where("status", "in", ["confirmed", "pending_payment", "in_progress"]);
    const existingSnap = await tx.get(existingQuery);

    const hasConflict = existingSnap.docs.some((d) => {
      const a = d.data();
      const aStart = a.startTime.toDate();
      const aEnd = a.endTime.toDate();
      return startTime < aEnd && endTime > aStart;
    });
    if (hasConflict) return null;

    const appointmentRef = db.collection("appointments").doc();
    tx.set(appointmentRef, {
      tenantId,
      branchId,
      customerId,
      staffId,
      serviceIds,
      seriesId: seriesId ?? null,
      startTime: admin.firestore.Timestamp.fromDate(startTime),
      endTime: admin.firestore.Timestamp.fromDate(endTime),
      status: "pending_payment",
      paymentStatus: "unpaid",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return appointmentRef.id;
  });
}
