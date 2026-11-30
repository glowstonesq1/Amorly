import { describe, expect, it } from "vitest";
import { dayKey, isValidTimezone } from "../src";

const at = (iso: string) => Date.parse(iso);

describe("dayKey", () => {
  it("starts a Day at 4am local time", () => {
    // 03:59 and 04:00 in Kolkata (UTC+5:30)
    expect(dayKey(at("2026-03-09T22:29:00Z"), "Asia/Kolkata")).toBe("2026-03-09");
    expect(dayKey(at("2026-03-09T22:30:00Z"), "Asia/Kolkata")).toBe("2026-03-10");
  });

  it("gives two Partners different Days at the same instant", () => {
    const t = at("2026-06-01T02:00:00Z"); // 07:30 Kolkata, 22:00 New York (previous day)
    expect(dayKey(t, "Asia/Kolkata")).toBe("2026-06-01");
    expect(dayKey(t, "America/New_York")).toBe("2026-05-31");
  });

  it("resets at 4am wall clock on a spring-forward day", () => {
    // New York jumps 02:00 -> 03:00 on 2026-03-08. 03:30 EDT = 07:30Z is still yesterday's Day.
    expect(dayKey(at("2026-03-08T07:30:00Z"), "America/New_York")).toBe("2026-03-07");
    // 04:00 EDT = 08:00Z starts the new Day, only three real hours after midnight.
    expect(dayKey(at("2026-03-08T08:00:00Z"), "America/New_York")).toBe("2026-03-08");
  });

  it("resets at 4am wall clock on a fall-back day", () => {
    // 2026-11-01: 02:00 EDT -> 01:00 EST. 03:59 EST = 08:59Z still yesterday; 04:00 EST = 09:00Z new.
    expect(dayKey(at("2026-11-01T08:59:00Z"), "America/New_York")).toBe("2026-10-31");
    expect(dayKey(at("2026-11-01T09:00:00Z"), "America/New_York")).toBe("2026-11-01");
  });

  it("rejects unknown timezones", () => {
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
    expect(isValidTimezone("Europe/Berlin")).toBe(true);
  });
});
