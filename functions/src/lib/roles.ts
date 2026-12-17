import { HttpsError } from "firebase-functions/v2/https";
import { CallableRequest } from "firebase-functions/v2/https";
import { Role } from "./types";

/** Throws unless the caller holds one of `allowed` roles for `tenantId`. */
export function assertRole(
  request: CallableRequest,
  tenantId: string,
  allowed: Role[]
): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const roles = (request.auth?.token as any)?.roles as Record<string, Role> | undefined;
  const role = roles?.[tenantId];
  if (!role || !allowed.includes(role)) {
    throw new HttpsError("permission-denied", `Requires one of: ${allowed.join(", ")}.`);
  }
  return uid;
}

/** Non-throwing check: does the caller hold one of `allowed` roles for `tenantId`? */
export function hasRole(request: CallableRequest, tenantId: string, allowed: Role[]): boolean {
  const roles = (request.auth?.token as any)?.roles as Record<string, Role> | undefined;
  const role = roles?.[tenantId];
  return !!role && allowed.includes(role);
}

/** Convenience: is the caller any kind of staff member (not just owner/manager) for `tenantId`? */
export function isOwnerManagerStaffOrReceptionist(request: CallableRequest, tenantId: string): boolean {
  return hasRole(request, tenantId, ["owner", "manager", "staff", "receptionist"]);
}
