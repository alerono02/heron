import { describe, expect, it } from "vitest";
import type { TaskRow } from "../api";
import { groupByStatus, matrixRows } from "./views";

const row: TaskRow = {
  id: "abc:ABC-1", key: "ABC-1", project_id: "abc", title: "T", status: "To Do",
  status_category: "todo", updated: "", has_branch: false, mr_num: null, mr_target: null, is_mine: true,
};

describe("views", () => {
  it("keeps a task without branch in its status column", () => {
    const cols = groupByStatus([{ ...row, status_category: "todo", has_branch: false }]);
    expect(cols.todo).toHaveLength(1);
    expect(cols.progress).toHaveLength(0);
  });

  it("counts totals per status", () => {
    const rows = matrixRows(
      [{ ...row, status_category: "todo" }, { ...row, id: "abc:ABC-2", status_category: "progress" }],
      [{ id: "abc", name: "ABC" }],
    );
    expect(rows[rows.length - 1]?.totals?.todo).toBe(1);
    expect(rows[rows.length - 1]?.totals?.progress).toBe(1);
  });

  it("counts every task, not just the first page", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ ...row, id: `abc:ABC-${i}` }));
    const rows = matrixRows(many, [{ id: "abc", name: "ABC" }]);
    expect(rows[rows.length - 1]?.totals?.todo ?? 0).toBe(120);
  });
});
