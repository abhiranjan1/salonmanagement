import { HttpsError, onCall } from "firebase-functions/v2/https";
import { db, auth } from "../lib/firebaseAdmin";
import { assertRole } from "../lib/roles";
import { writeAuditLog } from "../lib/auditLog";
import { Role } from "../lib/types";

/**
 * Owner/manager invites a staff member by email — Section 7.6 of the
 * requirements doc ("Invite staff/managers with role-scoped permissions").
 * The invited person must already have (or will create) an account with
 * this email; we look them up by email, set their custom claim for this
 * tenant, and create their `staff` Firestore doc. A full product would
 * send an email invite link for a not-yet-registered address — stubbed
 * here as a clear error telling the admin to ask the person to sign up
 * first, which keeps this function's auth model simple and correct.
 */
export const inviteStaff = onCall(
  { region: "us-central1" },
  async (request) => {
    const { tenantId, branchId, email, name, role, workingHours } = request.data as {
      tenantId: string;
      branchId: string;
      email: string;
      name: string;
      role: Exclude<Role, "owner">;
      workingHours: Record<string, { start: string; end: string } | null>;
    };
    const actorUid = assertRole(request, tenantId, ["owner", "manager"]);

    if (!email || !name || !role) {
      throw new HttpsError("invalid-argument", "email, name and role are required.");
    }
    if (role === ("owner" as Role)) {
      throw new HttpsError("invalid-argument", "Use transferOwnership to grant the owner role.");
    }

    let userRecord;
    try {
      userRecord = await auth.getUserByEmail(email);
    } catch {
      throw new HttpsError(
        "not-found",
        `No account found for ${email}. Ask them to sign up in the app first, then invite them again.`
      );
    }

    const existingRoles = (userRecord.customClaims as any)?.roles ?? {};
    await auth.setCustomUserClaims(userRecord.uid, {
      ...userRecord.customClaims,
      roles: { ...existingRoles, [tenantId]: role },
    });

    await db
      .collection("tenants")
      .doc(tenantId)
      .collection("staff")
      .doc(userRecord.uid)
      .set({
        tenantId,
        branchId: branchId ?? "main",
        name,
        role,
        workingHours,
        timeOff: [],
      });

    await writeAuditLog({
      tenantId,
      actorUid,
      action: "staff.invited",
      details: { invitedUid: userRecord.uid, email, role },
    });

    return { uid: userRecord.uid };
  }
);

/** Removes a staff member's role claim and (optionally) their staff doc. */
export const removeStaff = onCall(
  { region: "us-central1" },
  async (request) => {
    const { tenantId, staffUid } = request.data as { tenantId: string; staffUid: string };
    const actorUid = assertRole(request, tenantId, ["owner", "manager"]);

    const userRecord = await auth.getUser(staffUid);
    const roles = { ...((userRecord.customClaims as any)?.roles ?? {}) };
    const removedRole = roles[tenantId];
    delete roles[tenantId];
    await auth.setCustomUserClaims(staffUid, { ...userRecord.customClaims, roles });

    await db.collection("tenants").doc(tenantId).collection("staff").doc(staffUid).delete();

    await writeAuditLog({
      tenantId,
      actorUid,
      action: "staff.removed",
      details: { removedUid: staffUid, removedRole: removedRole ?? null },
    });

    return { ok: true };
  }
);
