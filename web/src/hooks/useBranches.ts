import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

export interface Branch {
  id: string;
  name: string;
}

/** Shared across admin pages that need a branch picker (Section 7.1). */
export function useBranches(tenantId: string | undefined) {
  const [branches, setBranches] = useState<Branch[]>([]);

  useEffect(() => {
    if (!tenantId) return;
    return onSnapshot(collection(db, "tenants", tenantId, "branches"), (snap) => {
      setBranches(snap.docs.map((d) => ({ id: d.id, name: (d.data() as any).name })));
    });
  }, [tenantId]);

  return branches;
}
