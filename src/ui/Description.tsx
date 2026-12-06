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

function issueKeyFromHref(href?: string): string | null {
  if (!href) return null;
  try {
    const url = new URL(href, "https://heron.local");
    const match = url.pathname.match(/\/browse\/([A-Z][A-Z0-9_]+-\d+)/i);
    return match?.[1]?.toUpperCase() ?? null;
  } catch {
    return null;
  }
}

function linkifyTasks(
  text: string,
  onOpenTask?: (key: string) => void,
  epicColors?: Record<string, string>,
): ReactNode {
  if (!onOpenTask) return text;
  const pattern = /\{?([A-Z][A-Z0-9_]+)\}-(\d+)/g;
  const parts: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const key = `${match[1]}-${match[2]}`;
    const color = epicColors?.[key];
    parts.push(
      <button
        type="button"
        className="inline-task"
        key={`${key}-${match.index}`}
        style={color ? { color } : undefined}
        onClick={() => onOpenTask(key)}
      >
        {key}
      </button>,
    );
    last = match.index + match[0].length;
  }
  if (last === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

function Span({
  span,
  onOpenTask,
  epicColors = {},
}: {
  span: TextSpan;
  onOpenTask?: (key: string) => void;
  epicColors?: Record<string, string>;
}) {
  if (span.text === "\n") return <br />;
  let node: ReactNode = linkifyTasks(span.text, onOpenTask, epicColors);
  const marks = span.marks ?? [];
  if (marks.includes("code")) node = <code>{node}</code>;
  if (marks.includes("strong")) node = <strong>{node}</strong>;
  if (marks.includes("em")) node = <em>{node}</em>;
  if (marks.includes("underline")) node = <u>{node}</u>;
  if (marks.includes("strike")) node = <s>{node}</s>;
  const href = safeHref(span.href);
  if (href) {
    const issueKey = issueKeyFromHref(href);
    const epicColor = issueKey ? epicColors[issueKey] : undefined;
    node = (
      <a
        href={href}
        target={issueKey ? undefined : "_blank"}
        rel="noreferrer"
        style={epicColor ? { color: epicColor } : undefined}
        onClick={
          issueKey && onOpenTask
            ? (event) => {
                event.preventDefault();
                onOpenTask(issueKey);
              }
            : undefined
        }
      >
        {node}
      </a>
    );
  }
  return <Fragment>{node}</Fragment>;
}

function Inline({
  spans,
  onOpenTask,
  epicColors,
}: {
  spans: TextSpan[];
  onOpenTask?: (key: string) => void;
  epicColors?: Record<string, string>;
}) {
  return (
    <>
      {spans.map((span, i) => (
        <Span key={i} span={span} onOpenTask={onOpenTask} epicColors={epicColors} />
      ))}
    </>
  );
}

function Blocks({
  blocks,
  inline = false,
  onOpenTask,
  epicColors,
}: {
  blocks: DescriptionBlock[];
  inline?: boolean;
  onOpenTask?: (key: string) => void;
  epicColors?: Record<string, string>;
}) {
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.type) {
          case "paragraph":
            return inline ? (
              <span className="desc-p-inline" key={i}>
                <Inline spans={block.spans} onOpenTask={onOpenTask} epicColors={epicColors} />
              </span>
            ) : (
              <p key={i}>
                <Inline spans={block.spans} onOpenTask={onOpenTask} epicColors={epicColors} />
              </p>
            );
          case "heading": {
            const level = Math.min(6, Math.max(1, block.level));
            return (
              <h4 key={i} className={`desc-h desc-h${level}`}>
                <Inline spans={block.spans} onOpenTask={onOpenTask} epicColors={epicColors} />
              </h4>
            );
          }
          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Blocks blocks={item.blocks} onOpenTask={onOpenTask} epicColors={epicColors} />
                  </li>
                ))}
              </Tag>
            );
          }
          case "table":
            return (
              <div className="desc-table-wrap" key={i}>
                <table className="desc-table">
                  {block.headers.length > 0 && (
                    <thead>
                      <tr>
                        {block.headers.map((cell, j) => (
                          <th key={j}>
                            <Inline
                              spans={cell}
                              onOpenTask={onOpenTask}
                              epicColors={epicColors}
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c}>
                            <Inline
                              spans={cell}
                              onOpenTask={onOpenTask}
                              epicColors={epicColors}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "code_block":
            return (
              <pre key={i} className="desc-code">
                <code data-language={block.language ?? undefined}>{block.text}</code>
              </pre>
            );
          case "quote":
            return (
              <blockquote key={i}>
                <Blocks blocks={block.blocks} onOpenTask={onOpenTask} epicColors={epicColors} />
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
      case "table":
        for (const cell of block.headers) out += cell.map((s) => s.text).join(" ") + "\t";
        out += "\n";
        for (const row of block.rows) {
          for (const cell of row) out += cell.map((s) => s.text).join(" ") + "\t";
          out += "\n";
        }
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
  onOpenTask,
  epicColors,
}: {
  blocks: DescriptionBlock[];
  inline?: boolean;
  onOpenTask?: (key: string) => void;
  epicColors?: Record<string, string>;
}) {
  return (
    <div className="desc-body">
      <Blocks
        blocks={blocks}
        inline={inline}
        onOpenTask={onOpenTask}
        epicColors={epicColors}
      />
    </div>
  );
}
