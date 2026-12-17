import { HttpsError, onCall } from "firebase-functions/v2/https";
import Stripe from "stripe";
import { db, admin } from "../lib/firebaseAdmin";
import { getStripe, stripeSecretKey } from "../payments/stripe";
import { PackageDoc } from "../lib/types";

/**
 * Customer buys a prepaid package of sessions (e.g. "5 haircuts for the
 * price of 4") — Section 9 of the requirements doc. Creates a Stripe
 * PaymentIntent tagged `purpose: "package"`; `onPackagePaymentSucceeded`
 * (called from the shared webhook in payments/stripe.ts) creates the
 * `customerPackages` doc once payment clears.
 */
export const purchasePackage = onCall(
  { secrets: [stripeSecretKey], region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to buy a package.");

    const { tenantId, packageId } = request.data as { tenantId: string; packageId: string };
    if (!tenantId || !packageId) throw new HttpsError("invalid-argument", "Missing package details.");

    const pkgSnap = await db.collection("tenants").doc(tenantId).collection("packages").doc(packageId).get();
    if (!pkgSnap.exists) throw new HttpsError("not-found", "Package not found.");
    const pkg = pkgSnap.data() as PackageDoc;

    const stripe = getStripe(stripeSecretKey.value());
    const intent = await stripe.paymentIntents.create({
      amount: Math.round(pkg.price * 100),
      currency: "usd",
      metadata: { purpose: "package", tenantId, packageId, customerId: uid },
      automatic_payment_methods: { enabled: true },
    });

    return { clientSecret: intent.client_secret };
  }
);

export async function onPackagePaymentSucceeded(intent: Stripe.PaymentIntent) {
  const { tenantId, packageId, customerId } = intent.metadata as {
    tenantId: string;
    packageId: string;
    customerId: string;
  };
  const pkgSnap = await db.collection("tenants").doc(tenantId).collection("packages").doc(packageId).get();
  const pkg = pkgSnap.data() as PackageDoc | undefined;
  if (!pkg) return;

  const expiresAt = new Date(Date.now() + pkg.validityDays * 24 * 60 * 60 * 1000);
  await db.collection("customerPackages").add({
    tenantId,
    customerId,
    packageId,
    serviceId: pkg.serviceId,
    sessionsRemaining: pkg.sessionsIncluded,
    purchasedAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
  });
}
