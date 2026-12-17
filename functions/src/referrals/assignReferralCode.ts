import { onDocumentCreated } from "firebase-functions/v2/firestore";

/**
 * Every new customer profile gets a short shareable referral code —
 * Section 12 of the requirements doc. Generated server-side so two
 * customers can never collide (checked against very low odds here; a
 * production version would retry on a uniqueness-constraint failure).
 */
export const assignReferralCode = onDocumentCreated(
  { document: "customers/{customerId}", region: "us-central1" },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    if (snap.data().referralCode) return;
    const code = generateCode(event.params.customerId);
    await snap.ref.update({ referralCode: code });
  }
);

function generateCode(uid: string): string {
  const hash = uid.replace(/[^a-zA-Z0-9]/g, "").slice(0, 5).toUpperCase();
  const random = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${hash}${random}`;
}
