import { describe, expect, it } from "vitest";
import type { TaskRow } from "../api";
import { formatMeta } from "./ListPane";

const base: TaskRow = {
  id: "abc:ABC-1",
  key: "ABC-1",
  project_id: "abc",
  title: "Задача",
  status: "In Progress",
  status_category: "progress",
  updated: "",
  has_branch: false,
  mr_num: null,
  mr_target: null,
  is_mine: true,
};

describe("formatMeta", () => {
  it("shows mr when present", () => {
    expect(formatMeta({ ...base, mr_num: "!220", mr_target: "develop" })).toContain("!220 → develop");
  });

  it("falls back to status when there is no branch and no mr", () => {
    expect(formatMeta(base)).toBe("In Progress");
  });

  it("shows the branch name when the task has code", () => {
    expect(formatMeta({ ...base, has_branch: true, branch: "feature/ABC-1" })).toBe(
      "feature/ABC-1",
    );
  });

  it("never returns an empty string", () => {
    expect(formatMeta({ ...base, status: "" }).length).toBeGreaterThan(0);
  });
});
