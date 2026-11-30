import { describe, expect, it } from "vitest";
import { mockApi, mockCredentials } from "./mock";
import { linePrompt } from "@/test-fixtures";

describe("mock server", () => {
  it("pairs two Partners, rolls with the real engine and keeps the Daily Moment locked until answered", async () => {
    const a = await mockApi.createSpace({ displayName: "Asha", tz: "Asia/Kolkata", companion: "cat", tone: "sweet", duration: 30, adult: true });
    expect(a.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await mockApi.getSpace(a)).status).toBe("waiting");

    const b = await mockApi.join({ code: a.code.toLowerCase().replace("-", ""), displayName: "Ben", tz: "Europe/Berlin", adult: true });
    expect(b.partner).toBe(1);
    expect(mockCredentials(a.spaceId)?.[1]?.token).toBe(b.token);
    await expect(mockApi.join({ code: a.code, displayName: "X", tz: "UTC", adult: true })).rejects.toMatchObject({ code: "code_invalid" });

    const view = await mockApi.getSpace(a);
    expect(view.status).toBe("active");
    expect(view.canRoll).toBeNull();

    const rolled = await mockApi.intent(a, { id: "i1", type: "ROLL" });
    expect(rolled.ok && rolled.roll).toBeGreaterThanOrEqual(1);
    const again = await mockApi.intent(a, { id: "i2", type: "ROLL" });
    expect(again.ok).toBe(false);

    // Ben answers first; Asha cannot see it until she answers.
    await mockApi.intent(b, { id: "d1", type: "DAILY_ANSWER", answer: { kind: "text", text: "blue door" } });
    let v = await mockApi.getSpace(a);
    expect(v.daily.theyAnswered).toBe(true);
    expect(v.daily.theirs).toBeNull();
    expect(v.daily.promptId).toBeTruthy();
    expect(linePrompt).toBeTruthy();
    await mockApi.intent(a, { id: "d2", type: "DAILY_ANSWER", answer: { kind: "text", text: "green" } });
    v = await mockApi.getSpace(a);
    expect(v.daily.theirs).toEqual({ kind: "text", text: "blue door" });
  });

  it("applies an intent id at most once", async () => {
    const a = await mockApi.createSpace({ displayName: "A", tz: "UTC", companion: "dog", tone: "playful", duration: null, adult: true });
    await mockApi.join({ code: a.code, displayName: "B", tz: "UTC", adult: true });
    const first = await mockApi.intent(a, { id: "same", type: "ROLL" });
    const second = await mockApi.intent(a, { id: "same", type: "ROLL" });
    expect(first.ok && second.ok).toBe(true);
  });
});
