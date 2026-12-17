import { HttpsError } from "firebase-functions/v2/https";
import { assertRole, hasRole, isOwnerManagerStaffOrReceptionist } from "../lib/roles";
import type { CallableRequest } from "firebase-functions/v2/https";

function fakeRequest(uid: string | undefined, roles: Record<string, string>): CallableRequest {
  return {
    auth: uid ? { uid, token: { roles } as any } : undefined,
  } as CallableRequest;
}

describe("assertRole", () => {
  it("returns the uid when the caller holds an allowed role", () => {
    const req = fakeRequest("u1", { tenantA: "owner" });
    expect(assertRole(req, "tenantA", ["owner", "manager"])).toBe("u1");
  });

  it("throws unauthenticated when there's no signed-in user", () => {
    const req = fakeRequest(undefined, {});
    expect(() => assertRole(req, "tenantA", ["owner"])).toThrow(HttpsError);
  });

  it("throws permission-denied when the caller's role for this tenant isn't allowed", () => {
    const req = fakeRequest("u1", { tenantA: "staff" });
    expect(() => assertRole(req, "tenantA", ["owner", "manager"])).toThrow(HttpsError);
  });

  it("throws permission-denied when the caller has a role, but for a different tenant", () => {
    const req = fakeRequest("u1", { tenantB: "owner" });
    expect(() => assertRole(req, "tenantA", ["owner"])).toThrow(HttpsError);
  });
});

describe("hasRole", () => {
  it("is a non-throwing true/false check", () => {
    expect(hasRole(fakeRequest("u1", { tenantA: "manager" }), "tenantA", ["owner", "manager"])).toBe(true);
    expect(hasRole(fakeRequest("u1", { tenantA: "staff" }), "tenantA", ["owner", "manager"])).toBe(false);
    expect(hasRole(fakeRequest(undefined, {}), "tenantA", ["owner"])).toBe(false);
  });
});

describe("isOwnerManagerStaffOrReceptionist", () => {
  it("accepts any of the four front-of-house roles", () => {
    for (const role of ["owner", "manager", "staff", "receptionist"]) {
      expect(isOwnerManagerStaffOrReceptionist(fakeRequest("u1", { tenantA: role }), "tenantA")).toBe(true);
    }
  });

  it("rejects a role outside that set", () => {
    expect(isOwnerManagerStaffOrReceptionist(fakeRequest("u1", { tenantA: "customer" }), "tenantA")).toBe(false);
  });
});
