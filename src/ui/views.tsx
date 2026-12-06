import type { BoardInfo, TaskRow } from "../api";
import { jiraColor, jiraLabel } from "./ListPane";
import { plural } from "./ListHeader";
import PriorityTag from "./PriorityTag";
import Avatar from "./Avatar";
import IssueTypeIcon from "./IssueTypeIcon";

type Projects = { id: string; name?: string; color?: string | null }[];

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

function Card({
  row,
  selected,
  onSelect,
  projects,
}: {
  row: TaskRow;
  selected: string | null;
  onSelect: (id: string) => void;
  projects: Projects;
}) {
  return (
    <button className={`kcard ${row.id === selected ? "on" : ""}`} onClick={() => onSelect(row.id)}>
      <span className="kcard-keyrow">
        <IssueTypeIcon type={row.issue_type} />
        <span
          className="kcard-key"
          style={{ color: jiraColor(row.jira_project || row.project_id, projects) }}
        >
          {row.key}
        </span>
      </span>
      <span className="kcard-title">{row.title}</span>
      <span className="kcard-who">
        <span className="kcard-person-wrap">
          <Avatar name={row.assignee} />
          <span className="kcard-person" title={row.assignee ?? "Исполнитель не назначен"}>
            {row.assignee ?? "не назначена"}
          </span>
        </span>
        <PriorityTag value={row.priority} />
      </span>
      <span className="kcard-meta">
        <span className={`dot-st ${row.status_category}`} />
        <span className={`st st-${row.status_category}`}>{row.status}</span>
        {row.mr_num ? (
          <>
            <span className="kcard-branch">
              {row.mr_num} → {row.mr_target}
            </span>
            {!row.is_mine && <span className="revtag">можно ревьюить</span>}
          </>
        ) : (
          !row.has_branch && <span className="kcard-none">кода нет</span>
        )}
      </span>
    </button>
  );
}

export function BoardView({
  rows,
  selected,
  onSelect,
  projects = [],
}: {
  rows: TaskRow[];
  selected: string | null;
  onSelect: (id: string) => void;
  projects?: Projects;
}) {
  const cols = groupByStatus(rows);
  return (
    <div className="kanban">
      {STATUSES.map((s) => (
        <div className="kcol" key={s.key}>
          <div className={`kcol-h ${s.key}`}>
            <span className="d" aria-hidden="true" />
            <span>{s.name}</span>
            <span className="count">{cols[s.key].length}</span>
          </div>
          {cols[s.key].map((row) => (
            <Card key={row.id} row={row} selected={selected} onSelect={onSelect} projects={projects} />
          ))}
          {cols[s.key].length === 0 && <div className="kempty">пусто</div>}
        </div>
      ))}
    </div>
  );
}

export function MatrixView({
  rows,
  selected,
  onSelect,
  projects = [],
  boards = [],
}: {
  rows: TaskRow[];
  selected: string | null;
  onSelect: (id: string) => void;
  projects?: Projects;
  boards?: BoardInfo[];
}) {
  const projectOf = (boardId: string) =>
    projects.find((p) => boardId === p.id || boardId.startsWith(`${p.id}-`))?.id ??
    boardId.split("-")[0];
  const projectLabel = (id: string) =>
    projects.find((p) => p.id === id)?.name ?? jiraLabel(id, projects);

  // Строки матрицы — доски, как в прототипе. Задачи без доски не теряем.
  const lines: {
    id: string;
    name: string;
    project: string;
    color?: string | null;
    cells: Record<StatusKey, TaskRow[]>;
  }[] = boards.map((b) => ({
    id: b.id,
    name: b.name,
    project: b.project_id ?? projectOf(b.id),
    color: b.color,
    cells: groupByStatus(rows.filter((r) => r.boards?.includes(b.id))),
  }));
  const orphans = rows.filter((r) => !(r.boards?.length ?? 0));
  if (orphans.length) {
    lines.push({
      id: "__none",
      name: "Без доски",
      project: orphans[0].project_id,
      cells: groupByStatus(orphans),
    });
  }
  // если доски ещё не подтянуты, показываем проекты, а не пустую матрицу
  if (!lines.length) {
    for (const [project, items] of Object.entries(
      rows.reduce<Record<string, TaskRow[]>>((acc, r) => {
        (acc[r.project_id] ??= []).push(r);
        return acc;
      }, {}),
    )) {
      lines.push({
        id: project,
        name: projectLabel(project),
        project,
        cells: groupByStatus(items),
      });
    }
  }
  const byProject = lines;
  const totals = {
    todo: byProject.reduce((n, r) => n + r.cells.todo.length, 0),
    progress: byProject.reduce((n, r) => n + r.cells.progress.length, 0),
    done: byProject.reduce((n, r) => n + r.cells.done.length, 0),
  };
  const tasksWord = (n: number) => `${n} ${plural(n, "задача", "задачи", "задач")}`;
  return (
    <div className="mtable">
      <div className="mh">Доска</div>
      {STATUSES.map((s) => (
        <div className="mh" key={s.key}>
          <span className={`d ${s.key}`} aria-hidden="true" />
          <span>{s.name}</span>
          <span className="count">{totals[s.key]}</span>
        </div>
      ))}
      {byProject.map((r) => (
        <div className="mrow" key={r.id}>
          <div className="mrh">
            <div className="p">{projectLabel(r.project)}</div>
            <div className="b">
              <span
                className="dot"
                style={{
                  background: r.color ?? jiraColor(r.project, projects),
                }}
              />
              <span className="mrh-name">{r.name}</span>
            </div>
            <div className="n">
              {tasksWord(r.cells.todo.length + r.cells.progress.length + r.cells.done.length)}
            </div>
          </div>
          {STATUSES.map((s) => (
            <div className={`mcell${r.cells[s.key].length ? "" : " empty"}`} key={s.key}>
              {r.cells[s.key].map((row) => (
                <Card key={row.id} row={row} selected={selected} onSelect={onSelect} projects={projects} />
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
