import { describe, expect, it } from "vitest";
import { fieldsToRows } from "./detail-helpers";

describe("fieldsToRows", () => {
  it("splits fields into two columns without losing order", () => {
    const cols = fieldsToRows([
      ["issuetype", "Тип", "Ошибка"],
      ["priority", "Приоритет", "High"],
      ["labels", "Метки", "a, b"],
    ]);
    expect(cols[0].length + cols[1].length).toBe(3);
    expect(cols[0][0][1]).toBe("Тип");
    expect(cols[1][0][1]).toBe("Метки");
  });

  it("handles empty field list", () => {
    const [a, b] = fieldsToRows([]);
    expect(a).toEqual([]);
    expect(b).toEqual([]);
  });
});
