import { Fragment, type ReactNode } from "react";
import type { DescriptionBlock, TextSpan } from "../api";

/** Ссылку пускаем только в явно безопасные схемы: `javascript:` и data: — нет. */
export function safeHref(href?: string | null): string | undefined {
  if (!href) return undefined;
  try {
    const base = typeof window === "undefined" ? "https://heron.local" : window.location.href;
    const url = new URL(href, base);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") {
      return href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function Span({ span }: { span: TextSpan }) {
  if (span.text === "\n") return <br />;
  let node: ReactNode = span.text;
  const marks = span.marks ?? [];
  if (marks.includes("code")) node = <code>{node}</code>;
  if (marks.includes("strong")) node = <strong>{node}</strong>;
  if (marks.includes("em")) node = <em>{node}</em>;
  if (marks.includes("underline")) node = <u>{node}</u>;
  if (marks.includes("strike")) node = <s>{node}</s>;
  const href = safeHref(span.href);
  if (href) {
    node = (
      <a href={href} target="_blank" rel="noreferrer">
        {node}
      </a>
    );
  }
  return <Fragment>{node}</Fragment>;
}

function Inline({ spans }: { spans: TextSpan[] }) {
  return (
    <>
      {spans.map((span, i) => (
        <Span key={i} span={span} />
      ))}
    </>
  );
}

function Blocks({
  blocks,
  inline = false,
}: {
  blocks: DescriptionBlock[];
  inline?: boolean;
}) {
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.type) {
          case "paragraph":
            return inline ? (
              <span className="desc-p-inline" key={i}>
                <Inline spans={block.spans} />
              </span>
            ) : (
              <p key={i}>
                <Inline spans={block.spans} />
              </p>
            );
          case "heading": {
            const level = Math.min(6, Math.max(1, block.level));
            return (
              <h4 key={i} className={`desc-h desc-h${level}`}>
                <Inline spans={block.spans} />
              </h4>
            );
          }
          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Blocks blocks={item.blocks} />
                  </li>
                ))}
              </Tag>
            );
          }
          case "code_block":
            return (
              <pre key={i} className="desc-code">
                <code data-language={block.language ?? undefined}>{block.text}</code>
              </pre>
            );
          case "quote":
            return (
              <blockquote key={i}>
                <Blocks blocks={block.blocks} />
              </blockquote>
            );
          case "rule":
            return <hr key={i} />;
          default:
            return null;
        }
      })}
    </>
  );
}

/** Текст блоков — для обрезки «Показать полностью», без потери структуры. */
export function blocksText(blocks: DescriptionBlock[]): string {
  let out = "";
  for (const block of blocks) {
    switch (block.type) {
      case "paragraph":
      case "heading":
        out += block.spans.map((s) => s.text).join(" ") + "\n";
        break;
      case "list":
        for (const item of block.items) out += blocksText(item.blocks);
        break;
      case "code_block":
        out += block.text + "\n";
        break;
      case "quote":
        out += blocksText(block.blocks);
        break;
      case "rule":
        break;
    }
  }
  return out;
}

/** Плоский текст → абзацы. Нужен демо-витрине и старым записям. */
export function plainBlocks(text: string): DescriptionBlock[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({
      type: "paragraph",
      spans: [{ text: p, marks: [], href: null }],
    }));
}

export default function Description({
  blocks,
  inline = false,
}: {
  blocks: DescriptionBlock[];
  inline?: boolean;
}) {
  return (
    <div className="desc-body">
      <Blocks blocks={blocks} inline={inline} />
    </div>
  );
}
