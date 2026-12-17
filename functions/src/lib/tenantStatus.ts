import { HttpsError } from "firebase-functions/v2/https";
import { db } from "./firebaseAdmin";

/**
 * Throws if a tenant has been suspended by a Super Admin (Section 18).
 * Checked on the two revenue-generating entry points (booking, checkout)
 * rather than every function — a suspended salon shouldn't be able to take
 * new bookings or new money, but its existing data stays readable so an
 * owner can see what's there and staff can still exist.
 */
export async function assertTenantActive(tenantId: string): Promise<void> {
  const snap = await db.collection("tenants").doc(tenantId).get();
  if (snap.data()?.status === "suspended") {
    throw new HttpsError("failed-precondition", "This salon's account is currently suspended.");
  }
}
