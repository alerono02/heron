import type { TaskRow } from "../api";

export function formatMeta(row: TaskRow): string {
  if (row.mr_num) return `${row.mr_num} → ${row.mr_target ?? "?"}`;
  if (row.has_branch) return "есть ветка";
  return row.status.trim() || "без статуса";
}

function group(rows: TaskRow[]) {
  const map = new Map<string, TaskRow[]>();
  for (const r of rows) {
    const list = map.get(r.project_id) ?? [];
    list.push(r);
    map.set(r.project_id, list);
  }
  return [...map.entries()];
}

export default function ListPane({
  rows,
  selected,
  onSelect,
}: {
  rows: TaskRow[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  if (!rows.length) {
    return <div className="pane-body">Пока пусто. Добавь проект в настройках и нажми «Синхронизировать».</div>;
  }
  return (
    <div className="list-body">
      {group(rows).map(([project, items]) => (
        <div key={project}>
          <div className="group-head">{project}</div>
          {items.map((row) => (
            <button
              key={row.id}
              className={`row ${row.id === selected ? "on" : ""}`}
              onClick={() => onSelect(row.id)}
            >
              <span className="row-top">
                <span className="key">{row.key}</span>
                <span className="title">{row.title}</span>
              </span>
              <span className="row-meta">
                <span className={`cat cat-${row.status_category}`}>{row.status}</span>
                <span>{formatMeta(row)}</span>
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
