import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { DescriptionBlock } from "../api";
import Description, { blocksText, plainBlocks, safeHref } from "./Description";

const blocks: DescriptionBlock[] = [
  { type: "heading", level: 3, spans: [{ text: "Контекст" }] },
  {
    type: "paragraph",
    spans: [
      { text: "Текст " },
      { text: "жирный", marks: ["strong"] },
      { text: " и " },
      { text: "ссылка", href: "https://example.com/doc" },
      { text: " и " },
      { text: "code", marks: ["code"] },
      { text: " <script>alert(1)</script>" },
    ],
  },
  {
    type: "list",
    ordered: true,
    items: [
      { blocks: [{ type: "paragraph", spans: [{ text: "первый" }] }] },
      { blocks: [{ type: "paragraph", spans: [{ text: "второй" }] }] },
    ],
  },
  { type: "code_block", language: "ts", text: "const x = 1;" },
];

describe("Description", () => {
  it("renders headings, lists, marks, links and code as elements", () => {
    const html = renderToStaticMarkup(<Description blocks={blocks} />);
    expect(html).toContain("<h4");
    expect(html).toContain("<strong>жирный</strong>");
    expect(html).toContain('href="https://example.com/doc"');
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<ol>");
    expect(html).toContain("<pre");
    expect(html).toContain("const x = 1;");
  });

  it("keeps HTML from ADF as text and never injects it", () => {
    const html = renderToStaticMarkup(<Description blocks={blocks} />);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("rejects unsafe link schemes", () => {
    expect(safeHref("javascript:alert(1)")).toBeUndefined();
    expect(safeHref("data:text/html,hi")).toBeUndefined();
    expect(safeHref("https://example.com")).toBe("https://example.com");
    expect(safeHref("mailto:me@example.com")).toBe("mailto:me@example.com");
  });

  it("splits plain text into paragraphs and flattens blocks for clamping", () => {
    expect(plainBlocks("Первый.\n\nВторой.")).toHaveLength(2);
    expect(blocksText(blocks)).toContain("жирный");
    expect(blocksText(blocks)).toContain("const x = 1;");
  });
});
