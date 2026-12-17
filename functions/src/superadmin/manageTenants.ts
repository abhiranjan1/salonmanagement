import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import { db, auth } from "../lib/firebaseAdmin";

/**
 * Platform-operator (Super Admin) console backend — Section 18 of the
 * requirements doc. The `superAdmin` custom claim is separate from any
 * tenant's `roles` claim and is NOT self-serve: there is no "become super
 * admin" flow in the app, by design (see README "Bootstrapping the first
 * Super Admin"). `grantSuperAdmin` lets an existing super admin promote
 * another account; the very first one must be set once via the Admin SDK
 * outside the app (a one-line script, documented in the README).
 */
function assertSuperAdmin(request: CallableRequest): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  if (request.auth?.token?.superAdmin !== true) {
    throw new HttpsError("permission-denied", "Super Admin only.");
  }
  return uid;
}

export const grantSuperAdmin = onCall({ region: "us-central1" }, async (request) => {
  assertSuperAdmin(request);
  const { email } = request.data as { email: string };
  if (!email) throw new HttpsError("invalid-argument", "Missing email.");
  const user = await auth.getUserByEmail(email);
  await auth.setCustomUserClaims(user.uid, { ...user.customClaims, superAdmin: true });
  return { uid: user.uid };
});

export const setTenantStatus = onCall({ region: "us-central1" }, async (request) => {
  assertSuperAdmin(request);
  const { tenantId, status } = request.data as { tenantId: string; status: "active" | "suspended" };
  if (!tenantId || (status !== "active" && status !== "suspended")) {
    throw new HttpsError("invalid-argument", "Missing tenantId or invalid status.");
  }
  await db.collection("tenants").doc(tenantId).update({ status });
  return { ok: true };
});

export const setTenantPlan = onCall({ region: "us-central1" }, async (request) => {
  assertSuperAdmin(request);
  const { tenantId, plan } = request.data as { tenantId: string; plan: "trial" | "paid" };
  if (!tenantId || (plan !== "trial" && plan !== "paid")) {
    throw new HttpsError("invalid-argument", "Missing tenantId or invalid plan.");
  }
  await db.collection("tenants").doc(tenantId).update({ plan });
  return { ok: true };
});
