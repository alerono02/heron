import { describe, expect, it } from "vitest";
import { countLabel, listSubtitle, plural, updatedLabel, weekdayDate } from "./ListHeader";

describe("ListHeader", () => {
  it("declines Russian task counts", () => {
    expect(plural(1, "задача", "задачи", "задач")).toBe("задача");
    expect(plural(3, "задача", "задачи", "задач")).toBe("задачи");
    expect(plural(11, "задача", "задачи", "задач")).toBe("задач");
    expect(plural(21, "задача", "задачи", "задач")).toBe("задача");
    expect(countLabel(3)).toBe("3 задачи");
  });

  it("shows date, count and updated time", () => {
    const date = new Date(2026, 11, 4, 10, 42);
    const subtitle = listSubtitle({ count: 3, updatedAt: date, date });
    expect(subtitle).toContain("пятница, 4 декабря");
    expect(subtitle).toContain("3 задачи");
    expect(subtitle).toContain("обновлено 10:42");
  });

  it("marks search scope and never fakes a refresh time", () => {
    expect(
      listSubtitle({ count: 1, updatedAt: null, search: true, scoped: false }),
    ).toContain("по всем проектам · 1 задача · обновлено —");
    expect(updatedLabel(null)).toBe("обновлено —");
    expect(weekdayDate(new Date(2026, 11, 4))).toBe("пятница, 4 декабря");
  });

  it("shows boards count for a project and board mark for a board view", () => {
    const date = new Date(2026, 11, 4, 10, 42);
    expect(listSubtitle({ count: 3, updatedAt: date, date, boards: 1 })).toContain(
      "1 доска · 3 задачи",
    );
    expect(listSubtitle({ count: 3, updatedAt: date, date, board: true })).toContain(
      "доска · 3 задачи",
    );
  });
});
