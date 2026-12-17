import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "../firebase";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  roles: Record<string, string>; // tenantId -> role, from the ID token's custom claims
  isSuperAdmin: boolean; // platform-operator claim — see functions/src/superadmin
}

const AuthContext = createContext<AuthContextValue>({ user: null, loading: true, roles: {}, isSuperAdmin: false });

/**
 * Wraps the app, tracking Firebase Auth state and the custom-claim roles
 * set by `createTenant`/`inviteStaff` (Section 4/15 of the requirements
 * doc). Components read `useAuth()` rather than touching `auth` directly.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        // force-refresh so claims set moments ago (e.g. just after createTenant) are picked up
        const token = await u.getIdTokenResult(true);
        setRoles((token.claims.roles as Record<string, string>) ?? {});
        setIsSuperAdmin(token.claims.superAdmin === true);
      } else {
        setRoles({});
        setIsSuperAdmin(false);
      }
      setLoading(false);
    });
  }, []);

  return <AuthContext.Provider value={{ user, loading, roles, isSuperAdmin }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
