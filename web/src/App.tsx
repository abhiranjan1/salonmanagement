import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, getDocs, limit, query } from "firebase/firestore";
import { db } from "./firebase";
import { useAuth } from "./auth/AuthContext";

interface Tenant {
  id: string;
  name: string;
  address?: string;
}

/** Salon discovery / home page — Section 5.2 of the requirements doc. */
export default function App() {
  const { user } = useAuth();
  const [salons, setSalons] = useState<Tenant[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const snap = await getDocs(query(collection(db, "tenants"), limit(20)));
      setSalons(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      setLoading(false);
    })();
  }, []);

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <nav style={{ display: "flex", justifyContent: "flex-end", gap: 16, marginBottom: 16 }}>
        {user ? (
          <>
            <Link to="/bookings">My bookings</Link>
            <Link to="/profile">My profile</Link>
          </>
        ) : (
          <Link to="/login">Sign in</Link>
        )}
        <Link to="/become-a-partner">List your salon</Link>
      </nav>
      <h1>Find a salon</h1>
      {loading && <p>Loading salons…</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {salons.map((s) => (
          <li key={s.id} style={{ padding: "12px 0", borderBottom: "1px solid #eee" }}>
            <Link to={`/salon/${s.id}`}>
              <strong>{s.name}</strong>
              {s.address && <div style={{ color: "#666", fontSize: 14 }}>{s.address}</div>}
            </Link>
          </li>
        ))}
      </ul>
      {!loading && salons.length === 0 && (
        <p>No salons yet — seed a `tenants` document in the Firestore emulator to see one here.</p>
      )}
    </main>
  );
}
