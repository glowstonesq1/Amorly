import { describe, expect, it } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { formatCode, formatCountdown, isCompleteCode, normalizeCode } from "./code";
import { CodeField } from "@/components/Onboarding";

describe("pairing code helpers", () => {
  it("normalises lowercase, dashes and spaces", () => {
    expect(normalizeCode("abcd-efgh")).toBe("ABCDEFGH");
    expect(normalizeCode(" ab cd  ef-gh ")).toBe("ABCDEFGH");
    expect(normalizeCode("ABCDEFGHJK")).toBe("ABCDEFGH");
  });
  it("formats 4-4 while typing", () => {
    expect(formatCode("ab")).toBe("AB");
    expect(formatCode("abcd")).toBe("ABCD");
    expect(formatCode("abcde")).toBe("ABCD-E");
    expect(formatCode("abcdefgh")).toBe("ABCD-EFGH");
    expect(formatCode("ABCD-EFGH")).toBe("ABCD-EFGH");
  });
  it("only accepts a full code from the server alphabet", () => {
    expect(isCompleteCode("abcd-efgh")).toBe(true);
    expect(isCompleteCode("abcdefg")).toBe(false);
    expect(isCompleteCode("ABCD-EFG0")).toBe(false); // 0 is never issued
    expect(isCompleteCode("ABCD-EFGI")).toBe(false); // nor I
  });
  it("counts down without going negative", () => {
    expect(formatCountdown(600_000)).toBe("10:00");
    expect(formatCountdown(61_000)).toBe("1:01");
    expect(formatCountdown(-5)).toBe("0:00");
  });
});

function Harness() {
  const [v, setV] = useState("");
  return <CodeField value={v} onChange={setV} />;
}

describe("CodeField", () => {
  it("auto-formats lowercase input with or without a dash", () => {
    render(<Harness />);
    const input = screen.getByPlaceholderText("ABCD-EFGH") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "abcdefgh" } });
    expect(input.value).toBe("ABCD-EFGH");
    fireEvent.change(input, { target: { value: "wxyz-2345" } });
    expect(input.value).toBe("WXYZ-2345");
  });
});
