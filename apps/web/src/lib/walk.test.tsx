import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTokenWalk, STEP_MS } from "./walk";

describe("token walk", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("walks tile by tile at ~250ms a step", () => {
    const { result, rerender } = renderHook(({ t }) => useTokenWalk(t, false), { initialProps: { t: 3 } });
    expect(result.current.pos).toBe(3);
    rerender({ t: 6 });
    expect(result.current.walking).toBe(true);
    expect(result.current.pos).toBe(3);
    act(() => void vi.advanceTimersByTime(STEP_MS));
    expect(result.current.pos).toBe(4);
    act(() => void vi.advanceTimersByTime(STEP_MS * 2));
    expect(result.current.pos).toBe(6);
    expect(result.current.walking).toBe(false);
    expect(result.current.moved).toBe(3);
  });

  it("under reduced motion moves at once and reports how far", () => {
    const { result, rerender } = renderHook(({ t }) => useTokenWalk(t, true), { initialProps: { t: 10 } });
    rerender({ t: 14 });
    expect(result.current.pos).toBe(14);
    expect(result.current.walking).toBe(false);
    expect(result.current.moved).toBe(4);
  });

  it("does not animate on first render", () => {
    const { result } = renderHook(() => useTokenWalk(20, false));
    expect(result.current.pos).toBe(20);
    expect(result.current.walking).toBe(false);
  });
});
