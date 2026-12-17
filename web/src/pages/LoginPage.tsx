import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { auth, db } from "../firebase";

/**
 * Sign up / sign in — Section 5.1 of the requirements doc (email, Google;
 * Apple Sign-In is required for iOS but is a native-SDK flow, wired up in
 * the mobile app rather than here). On first sign-up, creates the
 * `customers/{uid}` profile doc that `assignReferralCode` then enriches
 * with a referral code.
 */
export default function LoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function ensureCustomerDoc(uid: string, displayName: string) {
    await setDoc(doc(db, "customers", uid), { name: displayName, email }, { merge: true });
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (mode === "signup") {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await ensureCustomerDoc(cred.user.uid, name || email);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
      navigate("/");
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleGoogle() {
    setError(null);
    try {
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      await ensureCustomerDoc(cred.user.uid, cred.user.displayName ?? email);
      navigate("/");
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <main style={{ maxWidth: 360, margin: "60px auto", padding: 24, fontFamily: "sans-serif" }}>
      <h1>{mode === "signup" ? "Create your account" : "Sign in"}</h1>

      <form onSubmit={handleEmailAuth} style={{ display: "grid", gap: 10 }}>
        {mode === "signup" && (
          <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        )}
        <input placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input placeholder="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit">{mode === "signup" ? "Sign up" : "Sign in"}</button>
      </form>

      <button onClick={handleGoogle} style={{ marginTop: 12, width: "100%" }}>
        Continue with Google
      </button>

      {error && <p style={{ color: "crimson" }}>{error}</p>}

      <p style={{ marginTop: 16 }}>
        {mode === "signup" ? "Already have an account?" : "New here?"}{" "}
        <button onClick={() => setMode(mode === "signup" ? "signin" : "signup")}>
          {mode === "signup" ? "Sign in" : "Sign up"}
        </button>
      </p>
    </main>
  );
}
