import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DailyCard } from "./DailyCard";
import { linePrompt, makeView } from "@/test-fixtures";
import type { ContentBlob } from "@amorly/protocol";

const noop = async () => true;
const base = { readOnly: false, reduced: true, onSend: noop };
const theirs: ContentBlob = { kind: "text", text: "Cold tea and rain" };

describe("Daily Moment lock and reveal", () => {
  it("keeps their answer locked until mine is in", () => {
    const view = makeView({ daily: { day: "d", promptId: linePrompt.id, mine: null, theirs: null, theyAnswered: true, myReaction: null, theirReaction: null } });
    render(<DailyCard view={view} {...base} />);
    expect(screen.getByText(/Answer to see theirs/)).toBeTruthy();
    expect(screen.getByTestId("daily-locked")).toBeTruthy();
    expect(screen.queryByText("Cold tea and rain")).toBeNull();
  });

  it("does not claim they answered when they have not", () => {
    const view = makeView();
    render(<DailyCard view={view} {...base} />);
    expect(screen.queryByText(/Answer to see theirs/)).toBeNull();
    expect(screen.getByText(/once you've both answered/)).toBeTruthy();
  });

  it("shows both answers once mine is in", () => {
    const view = makeView({ daily: { day: "d", promptId: linePrompt.id, mine: { kind: "text", text: "Mine" }, theirs, theyAnswered: true, myReaction: null, theirReaction: null } });
    render(<DailyCard view={view} {...base} />);
    expect(screen.getByText("Cold tea and rain")).toBeTruthy();
    expect(screen.getByText("Mine")).toBeTruthy();
    expect(screen.queryByTestId("daily-locked")).toBeNull();
  });

  it("reveals when their answer arrives while I am looking, and says so in text", () => {
    const mine: ContentBlob = { kind: "text", text: "Mine" };
    const waiting = makeView({ daily: { day: "d", promptId: linePrompt.id, mine, theirs: null, theyAnswered: false, myReaction: null, theirReaction: null } });
    const { rerender } = render(<DailyCard view={waiting} {...base} />);
    expect(screen.getByText(/Waiting for Ben/)).toBeTruthy();
    const open = makeView({ daily: { day: "d", promptId: linePrompt.id, mine, theirs, theyAnswered: true, myReaction: null, theirReaction: null } });
    rerender(<DailyCard view={open} {...base} />);
    expect(screen.getByText("Cold tea and rain")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/Ben's answer is in/);
  });

  it("sends a typed line", async () => {
    const onSend = vi.fn(async () => true);
    render(<DailyCard view={makeView()} {...base} onSend={onSend} />);
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.click(screen.getByRole("button", { name: "Answer" }));
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "  hello  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith({ kind: "text", text: "hello" });
  });
});
