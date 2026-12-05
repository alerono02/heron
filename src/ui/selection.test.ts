import { describe, expect, it } from "vitest";
import { nextSelection } from "./selection";

const ids = ["a", "b", "c"];

describe("nextSelection", () => {
  it("moves down and up", () => {
    expect(nextSelection(ids, "a", 1)).toBe("b");
    expect(nextSelection(ids, "c", -1)).toBe("b");
  });

  it("selects the first item when nothing is selected", () => {
    expect(nextSelection(ids, null, 1)).toBe("a");
    expect(nextSelection(ids, null, -1)).toBe("c");
  });

  it("stays on the edge instead of wrapping", () => {
    expect(nextSelection(ids, "c", 1)).toBe("c");
    expect(nextSelection(ids, "a", -1)).toBe("a");
  });

  it("handles an empty list", () => {
    expect(nextSelection([], "a", 1)).toBeNull();
  });
});
