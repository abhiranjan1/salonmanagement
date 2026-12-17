import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, auth, admin } from "../lib/firebaseAdmin";

/**
 * SaaS onboarding entry point — Section 18.C of the requirements doc
 * ("Salon owner onboards a new salon"). Creates the tenant document, a
 * default "main" branch, and grants the calling user the "owner" custom
 * claim for that tenant so Firestore rules and subsequent callable
 * functions recognize them immediately (no separate approval step for
 * the self-serve SaaS flow).
 */
export const createTenant = onCall(
  { region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to create a salon account.");

    const { name, address, timeZone } = request.data as {
      name: string;
      address?: string;
      timeZone?: string;
    };
    if (!name) throw new HttpsError("invalid-argument", "Salon name is required.");

    const tenantRef = db.collection("tenants").doc();
    await tenantRef.set({
      name,
      address: address ?? null,
      timeZone: timeZone ?? "UTC",
      status: "active",
      subscriptionPlan: "trial",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      ownerUid: uid,
    });

    await tenantRef.collection("branches").doc("main").set({
      tenantId: tenantRef.id,
      name: "Main branch",
      address: address ?? null,
      hours: defaultHours(),
    });

    // Merge with any existing roles the user already has for other tenants.
    const userRecord = await auth.getUser(uid);
    const existingRoles = (userRecord.customClaims as any)?.roles ?? {};
    await auth.setCustomUserClaims(uid, {
      ...userRecord.customClaims,
      roles: { ...existingRoles, [tenantRef.id]: "owner" },
    });

    await tenantRef.collection("staff").doc(uid).set({
      tenantId: tenantRef.id,
      branchId: "main",
      name: userRecord.displayName ?? "Owner",
      role: "owner",
      workingHours: defaultHours(),
      timeOff: [],
    });

    return { tenantId: tenantRef.id };
  }
);

function defaultHours() {
  const open = { start: "09:00", end: "18:00" };
  return { mon: open, tue: open, wed: open, thu: open, fri: open, sat: open, sun: null };
}
