import { describeChange } from "../audit/auditDirectWrites";

describe("describeChange", () => {
  it("reports 'created' when the doc didn't exist before", () => {
    expect(describeChange({ exists: false }, { exists: true })).toBe("created");
    expect(describeChange(undefined, { exists: true })).toBe("created");
  });

  it("reports 'deleted' when the doc doesn't exist after", () => {
    expect(describeChange({ exists: true }, { exists: false })).toBe("deleted");
    expect(describeChange({ exists: true }, undefined)).toBe("deleted");
  });

  it("reports 'updated' when the doc existed both before and after", () => {
    expect(describeChange({ exists: true }, { exists: true })).toBe("updated");
  });
});
