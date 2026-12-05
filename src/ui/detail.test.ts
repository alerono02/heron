import { describe, expect, it } from "vitest";
import { fieldsToRows } from "./detail-helpers";

describe("fieldsToRows", () => {
  it("splits fields into two columns without losing order", () => {
    const cols = fieldsToRows([
      ["Тип", "Ошибка"],
      ["Приоритет", "High"],
      ["Метки", "a, b"],
    ]);
    expect(cols[0].length + cols[1].length).toBe(3);
    expect(cols[0][0][0]).toBe("Тип");
    expect(cols[1][0][0]).toBe("Метки");
  });

  it("handles empty field list", () => {
    const [a, b] = fieldsToRows([]);
    expect(a).toEqual([]);
    expect(b).toEqual([]);
  });
});
