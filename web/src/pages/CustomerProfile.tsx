import { useEffect, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { signOut } from "firebase/auth";
import { auth, db, functions } from "../firebase";
import { useAuth } from "../auth/AuthContext";

interface CustomerDoc {
  name?: string;
  loyaltyPoints?: number;
  referralCode?: string;
  phone?: string;
  consent?: { marketingOptIn?: boolean; photoUseOptIn?: boolean };
}

/**
 * Customer profile — Section 5.1/5.5 of the requirements doc. Also where a
 * customer sets their phone number (needed if a salon's reminders go out
 * by SMS/WhatsApp — see NotificationSettings.tsx) and their marketing/
 * photo-use consent (Section 15 — data rights / consent management).
 * These write straight to their own `customers/{uid}` doc, which Security
 * Rules already restrict to the signed-in owner (`isSelf`).
 */
export default function CustomerProfile() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<CustomerDoc | null>(null);
  const [referralInput, setReferralInput] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [photoUseOptIn, setPhotoUseOptIn] = useState(false);

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "customers", user.uid)).then((snap) => {
      const data = snap.data() ?? null;
      setProfile(data);
      setPhone(data?.phone ?? "");
      setMarketingOptIn(!!data?.consent?.marketingOptIn);
      setPhotoUseOptIn(!!data?.consent?.photoUseOptIn);
    });
  }, [user]);

  async function applyReferral(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    try {
      const redeemReferralCode = httpsCallable(functions, "redeemReferralCode");
      await redeemReferralCode({ referralCode: referralInput });
      setStatus("Referral code applied — you'll both get bonus points after your first visit.");
    } catch (err: any) {
      setStatus(err.message);
    }
  }

  async function saveContactAndConsent() {
    if (!user) return;
    await setDoc(
      doc(db, "customers", user.uid),
      { phone, consent: { marketingOptIn, photoUseOptIn } },
      { merge: true }
    );
    setStatus("Saved.");
  }

  if (!user) return <p style={{ padding: 24 }}>Sign in to view your profile.</p>;

  return (
    <main style={{ maxWidth: 420, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>{profile?.name ?? user.email}</h1>
      <p>Loyalty points: <strong>{profile?.loyaltyPoints ?? 0}</strong></p>
      <p>Your referral code: <code>{profile?.referralCode ?? "generating…"}</code> — share it with friends!</p>

      <form onSubmit={applyReferral} style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <input placeholder="Got a referral code?" value={referralInput} onChange={(e) => setReferralInput(e.target.value)} />
        <button type="submit">Apply</button>
      </form>

      <h3 style={{ marginTop: 24 }}>Contact & preferences</h3>
      <label style={{ display: "block", marginBottom: 8 }}>
        Phone (for SMS/WhatsApp reminders)
        <input
          type="tel"
          placeholder="+1 555 123 4567"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
        />
      </label>
      <label style={{ display: "block", marginBottom: 8 }}>
        <input type="checkbox" checked={marketingOptIn} onChange={(e) => setMarketingOptIn(e.target.checked)} style={{ marginRight: 8 }} />
        I'd like to receive promotions and marketing messages
      </label>
      <label style={{ display: "block", marginBottom: 8 }}>
        <input type="checkbox" checked={photoUseOptIn} onChange={(e) => setPhotoUseOptIn(e.target.checked)} style={{ marginRight: 8 }} />
        The salon may use before/after photos of my visit for marketing
      </label>
      <button onClick={saveContactAndConsent}>Save</button>

      {status && <p>{status}</p>}

      <h3 style={{ marginTop: 24 }}>Your data</h3>
      <p style={{ fontSize: 13, color: "#666" }}>
        Download a copy of everything we hold about you, or request that your account be deleted (Section 15).
      </p>
      <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
        <button onClick={downloadMyData}>Download my data</button>
        <button onClick={deleteMyAccount} style={{ color: "#b00" }}>Delete my account</button>
      </div>

      <button style={{ marginTop: 24, display: "block" }} onClick={() => signOut(auth)}>Sign out</button>
    </main>
  );

  async function downloadMyData() {
    setStatus(null);
    try {
      const exportMyData = httpsCallable(functions, "exportMyData");
      const result = await exportMyData();
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-data.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setStatus(err.message);
    }
  }

  async function deleteMyAccount() {
    if (!window.confirm("This permanently removes your personal details and signs you out. Appointment and payment history is kept for accounting records but is no longer linked to your name. Continue?")) {
      return;
    }
    setStatus(null);
    try {
      const requestAccountDeletion = httpsCallable(functions, "requestAccountDeletion");
      await requestAccountDeletion();
      await signOut(auth);
    } catch (err: any) {
      setStatus(err.message);
    }
  }
}
