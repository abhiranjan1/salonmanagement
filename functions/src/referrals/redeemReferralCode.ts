import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { db, admin } from "../lib/firebaseAdmin";

const REFERRAL_BONUS_POINTS = 100;

/**
 * A new customer enters a friend's referral code — Section 5.5/12 of the
 * requirements doc. Just records the relationship; the actual reward is
 * granted by `onFirstCompletedAppointment` below, once the referred
 * customer's first visit is actually completed (so referrals can't be
 * farmed by signing up and never showing up).
 */
export const redeemReferralCode = onCall(
  { region: "us-central1" },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");

    const { referralCode } = request.data as { referralCode: string };
    if (!referralCode) throw new HttpsError("invalid-argument", "A referral code is required.");

    const customerRef = db.collection("customers").doc(uid);
    const customerSnap = await customerRef.get();
    if (customerSnap.exists && customerSnap.data()?.referredBy) {
      throw new HttpsError("failed-precondition", "A referral code was already applied to this account.");
    }

    const referrerSnap = await db
      .collection("customers")
      .where("referralCode", "==", referralCode)
      .limit(1)
      .get();
    if (referrerSnap.empty) {
      throw new HttpsError("not-found", "Invalid referral code.");
    }
    const referrerId = referrerSnap.docs[0].id;
    if (referrerId === uid) {
      throw new HttpsError("invalid-argument", "You can't refer yourself.");
    }

    await customerRef.set(
      { referredBy: referrerId, referralRewardGranted: false },
      { merge: true }
    );
    return { ok: true };
  }
);

/**
 * Fires on every appointment update; when one flips to "completed" for a
 * customer who was referred and hasn't yet triggered the reward, credits
 * loyalty points to both the referrer and the referred customer.
 */
export const onFirstCompletedAppointment = onDocumentUpdated(
  { document: "appointments/{appointmentId}", region: "us-central1" },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    if (before.status === after.status || after.status !== "completed") return;

    const customerRef = db.collection("customers").doc(after.customerId);
    await db.runTransaction(async (tx) => {
      const customerSnap = await tx.get(customerRef);
      const customer = customerSnap.data();
      if (!customer?.referredBy || customer.referralRewardGranted) return;

      const referrerRef = db.collection("customers").doc(customer.referredBy);
      tx.set(
        customerRef,
        {
          referralRewardGranted: true,
          loyaltyPoints: admin.firestore.FieldValue.increment(REFERRAL_BONUS_POINTS),
        },
        { merge: true }
      );
      tx.set(
        referrerRef,
        { loyaltyPoints: admin.firestore.FieldValue.increment(REFERRAL_BONUS_POINTS) },
        { merge: true }
      );
    });
  }
);
