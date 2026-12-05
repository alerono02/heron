import type { TaskRow } from "../api";

export type StatusKey = "todo" | "progress" | "done";
export const STATUSES: { key: StatusKey; name: string }[] = [
  { key: "todo", name: "To Do" },
  { key: "progress", name: "In Progress" },
  { key: "done", name: "Done" },
];

export function groupByStatus(rows: TaskRow[]) {
  const out: Record<StatusKey, TaskRow[]> = { todo: [], progress: [], done: [] };
  for (const r of rows) {
    const k = (r.status_category as StatusKey) ?? "progress";
    (out[k] ?? out.progress).push(r);
  }
  return out;
}

export interface MatrixRow {
  board: string;
  cells: Record<StatusKey, TaskRow[]>;
  total: number;
  isTotals?: boolean;
  totals?: Record<StatusKey, number>;
}

export function matrixRows(
  rows: TaskRow[],
  boards: { id: string; name: string }[],
): MatrixRow[] {
  const result: MatrixRow[] = boards.map((b) => {
    const cells = groupByStatus(rows.filter((r) => r.project_id === b.id));
    return {
      board: b.name,
      cells,
      total: cells.todo.length + cells.progress.length + cells.done.length,
    };
  });

  const totals = {
    todo: result.reduce((n, r) => n + r.cells.todo.length, 0),
    progress: result.reduce((n, r) => n + r.cells.progress.length, 0),
    done: result.reduce((n, r) => n + r.cells.done.length, 0),
  };
  result.push({ board: "Итого", cells: { todo: [], progress: [], done: [] }, total: 0, isTotals: true, totals });
  return result;
}

function Card({ row, selected, onSelect }: { row: TaskRow; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <button className={`kcard ${row.id === selected ? "on" : ""}`} onClick={() => onSelect(row.id)}>
      <span className="kcard-key">{row.key}</span>
      <span className="kcard-title">{row.title}</span>
      <span className="kcard-meta">{row.mr_num ? `${row.mr_num} → ${row.mr_target}` : row.status}</span>
    </button>
  );
}

export function BoardView({ rows, selected, onSelect }: { rows: TaskRow[]; selected: string | null; onSelect: (id: string) => void }) {
  const cols = groupByStatus(rows);
  return (
    <div className="kanban">
      {STATUSES.map((s) => (
        <div className="kcol" key={s.key}>
          <div className="kcol-h">
            <span>{s.name}</span>
            <span className="count">{cols[s.key].length}</span>
          </div>
          {cols[s.key].map((row) => (
            <Card key={row.id} row={row} selected={selected} onSelect={onSelect} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function MatrixView({ rows, selected, onSelect }: { rows: TaskRow[]; selected: string | null; onSelect: (id: string) => void }) {
  const boards = [...new Set(rows.map((r) => `${r.project_id}`))].map((id) => ({ id, name: id }));
  const byProject = boards.map((b) => {
    const cells = groupByStatus(rows.filter((r) => r.project_id === b.id));
    return { board: b.name, cells, total: rows.filter((r) => r.project_id === b.id).length };
  });
  const totals = {
    todo: byProject.reduce((n, r) => n + r.cells.todo.length, 0),
    progress: byProject.reduce((n, r) => n + r.cells.progress.length, 0),
    done: byProject.reduce((n, r) => n + r.cells.done.length, 0),
  };
  return (
    <div className="mtable">
      <div className="mh">Проект</div>
      {STATUSES.map((s) => (
        <div className="mh" key={s.key}>{s.name}</div>
      ))}
      {byProject.map((r) => (
        <div className="mrow" key={r.board}>
          <div className="mrh"><span>{r.board}</span><span className="count">{r.total}</span></div>
          {STATUSES.map((s) => (
            <div className="mcell" key={s.key}>
              {r.cells[s.key].map((row) => (
                <Card key={row.id} row={row} selected={selected} onSelect={onSelect} />
              ))}
            </div>
          ))}
        </div>
      ))}
      <div className="mrow mtot">
        <div className="mrh">Итого</div>
        {STATUSES.map((s) => (
          <div className="mcell" key={s.key}>{totals[s.key]}</div>
        ))}
      </div>
    </div>
  );
}
