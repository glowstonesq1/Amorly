import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Board, cellOf } from "./Board";
import { makeView } from "@/test-fixtures";

describe("Board", () => {
  it("lays tiles out as a snake", () => {
    expect(cellOf(0)).toEqual({ row: 0, col: 0 });
    expect(cellOf(4)).toEqual({ row: 0, col: 4 });
    expect(cellOf(5)).toEqual({ row: 1, col: 4 });
    expect(cellOf(9)).toEqual({ row: 1, col: 0 });
    expect(cellOf(10)).toEqual({ row: 2, col: 0 });
  });

  it("draws every tile and both tokens, reduced motion included", () => {
    const view = makeView();
    window.scrollTo = () => {};
    render(<Board layout={view.road.layout} positions={[0, 3]} names={["Asha", "Ben"]} me={0} reduced />);
    expect(screen.getAllByRole("listitem")).toHaveLength(view.road.layout.length);
    expect(screen.getByText("Asha is on tile 1")).toBeTruthy();
    expect(screen.getByText("Ben is on tile 4")).toBeTruthy();
  });
});
