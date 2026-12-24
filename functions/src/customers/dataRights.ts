import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, auth, admin } from "../lib/firebaseAdmin";
import { writePlatformAuditLog } from "../lib/auditLog";

/**
 * Self-service data rights — Section 15 of the requirements doc ("Data
 * subject rights: support data export and account/data deletion
 * requests"). Both are customer-only (any signed-in user acting on their
 * own uid; there's no tenant to scope this to, since a customer's data can
 * span several salons in this multi-tenant setup) and both are
 * platform-level audit-logged, since neither action belongs to one
 * tenant's `auditLogs` subcollection.
 */

const CUSTOMER_COLLECTIONS: Array<{ name: string; field: string }> = [
  { name: "appointments", field: "customerId" },
  { name: "payments", field: "customerId" },
  { name: "reviews", field: "customerId" },
  { name: "customerPackages", field: "customerId" },
  { name: "customerMemberships", field: "customerId" },
  { name: "giftCards", field: "issuedToCustomerId" },
];

export const exportMyData = onCall({ region: "us-central1" }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");

  const profileSnap = await db.collection("customers").doc(uid).get();
  const data: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    profile: profileSnap.exists ? { id: profileSnap.id, ...profileSnap.data() } : null,
  };

  for (const { name, field } of CUSTOMER_COLLECTIONS) {
    const snap = await db.collection(name).where(field, "==", uid).get();
    data[name] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  await writePlatformAuditLog({ actorUid: uid, action: "customer.exportMyData", details: {} });

  return data;
});

export const requestAccountDeletion = onCall({ region: "us-central1" }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");

  const customerRef = db.collection("customers").doc(uid);
  const before = (await customerRef.get()).data() ?? null;

  // Anonymize rather than hard-delete the Firestore doc: appointments,
  // payments and reviews elsewhere still reference this customerId, and
  // financial records (payments/refunds) have their own retention
  // requirements independent of this request. What we can and do remove
  // immediately is every piece of personal data on the profile itself,
  // plus the ability to sign back in.
  await customerRef.set(
    {
      name: "Deleted user",
      email: admin.firestore.FieldValue.delete(),
      phone: admin.firestore.FieldValue.delete(),
      notes: admin.firestore.FieldValue.delete(),
      fcmTokens: admin.firestore.FieldValue.delete(),
      consent: { marketingOptIn: false, photoUseOptIn: false },
      deletedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await auth.updateUser(uid, { disabled: true }).catch(() => {
    // Best-effort — if the auth user is already gone there's nothing left to disable.
  });

  await writePlatformAuditLog({
    actorUid: uid,
    action: "customer.requestAccountDeletion",
    details: { before, after: { deletedAt: "now", name: "Deleted user" } },
  });

  return { ok: true };
});
