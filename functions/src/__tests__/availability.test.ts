import {
  computeOpenSlotMinutes,
  toUtcMinutes,
  minutesSinceMidnightUtc,
  minutesToIso,
} from "../booking/availability";

describe("toUtcMinutes", () => {
  it("converts HH:MM to minutes since midnight", () => {
    expect(toUtcMinutes("2026-12-20", "09:00")).toBe(540);
    expect(toUtcMinutes("2026-12-20", "17:30")).toBe(1050);
    expect(toUtcMinutes("2026-12-20", "00:00")).toBe(0);
  });
});

describe("minutesSinceMidnightUtc / minutesToIso round-trip", () => {
  it("round-trips a minute offset through an ISO timestamp and back", () => {
    const dateIso = "2026-12-20";
    const iso = minutesToIso(dateIso, 630); // 10:30
    const back = minutesSinceMidnightUtc(new Date(iso), dateIso);
    expect(back).toBe(630);
  });
});

describe("computeOpenSlotMinutes", () => {
  const base = {
    dayStart: toUtcMinutes("x", "09:00"), // 540
    dayEnd: toUtcMinutes("x", "17:00"), // 1020
    totalDurationMinutes: 60,
    granularity: 15,
  };

  it("returns every 15-minute slot when nothing is blocked", () => {
    const slots = computeOpenSlotMinutes({ ...base, blocked: [] });
    // last slot must end by 17:00, so last start is 16:00 (960)
    expect(slots[0]).toBe(540);
    expect(slots[slots.length - 1]).toBe(960);
    expect(slots.length).toBe((960 - 540) / 15 + 1);
  });

  it("excludes slots that would overlap an existing appointment", () => {
    // Busy 10:00–11:00 (600–660). A 60-minute service starting at 10:00
    // would run 600–660, which overlaps; so would 09:15–10:15, 09:30–10:30, etc.
    const slots = computeOpenSlotMinutes({
      ...base,
      blocked: [{ start: 600, end: 660 }],
    });
    expect(slots).not.toContain(600); // 10:00 start, directly inside
    expect(slots).not.toContain(570); // 09:30 start, 09:30-10:30 overlaps
    expect(slots).toContain(540); // 09:00-10:00, ends exactly when busy starts — no overlap
    expect(slots).toContain(660); // 11:00-12:00, starts exactly when busy ends — no overlap
  });

  it("excludes slots that overlap time off", () => {
    const slots = computeOpenSlotMinutes({
      ...base,
      blocked: [{ start: 540, end: 1020 }], // entire day off
    });
    expect(slots).toEqual([]);
  });

  it("never returns a slot whose service would run past the end of the day", () => {
    const slots = computeOpenSlotMinutes({ ...base, blocked: [] });
    for (const s of slots) {
      expect(s + base.totalDurationMinutes).toBeLessThanOrEqual(base.dayEnd);
    }
  });
});
