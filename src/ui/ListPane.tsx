import { useEffect } from "react";
import type { TaskRow } from "../api";
import { commitCountLabel, relativeAge } from "./code-links";
import PriorityTag from "./PriorityTag";
import Avatar from "./Avatar";

export function formatMeta(row: TaskRow): string {
  if (row.mr_num) return `${row.mr_num} → ${row.mr_target ?? "?"}`;
  if (row.has_branch) return row.branch ?? "есть ветка";
  return row.status.trim() || "без статуса";
}

const COLORS = ["#6fc2bd", "#c39bf0", "#8fa3b8", "#d7b06a", "#9fb4d8"];

export type ProjectLike = {
  id: string;
  name?: string;
  color?: string | null;
  subprojects?: { key: string; name?: string | null; color?: string | null }[];
};
type Subprojects = ProjectLike[];

/** Имя подключения для заголовка группы: «ABC · Payments», а не «ABC». */
export function projectName(id: string, projects: Subprojects = []) {
  return projects.find((p) => p.id === id)?.name ?? jiraLabel(id, projects);
}

/** Как показывать доску: имя из настроек компании или ключ Jira. */
export function jiraLabel(key: string, projects: Subprojects = []) {
  for (const p of projects) {
    const sub = p.subprojects?.find((s) => s.key === key);
    if (sub?.name) return sub.name;
  }
  return key;
}

export function jiraColor(key: string, projects: Subprojects = []) {
  for (const p of projects) {
    const sub = p.subprojects?.find((s) => s.key === key);
    if (sub?.color) return sub.color;
  }
  return projectColor(key, projects);
}

export function projectColor(id: string, projects: { id: string; color?: string | null }[] = []) {
  const configured = projects.find((p) => p.id === id)?.color;
  if (configured) return configured;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
}

function group(rows: TaskRow[]) {
  const map = new Map<string, TaskRow[]>();
  for (const r of rows) {
    const key = r.project_id;
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }
  return [...map.entries()];
}

export default function ListPane({
  rows,
  selected,
  onSelect,
  projects = [],
  query = null,
  loading = false,
  error = null,
  onRetry,
  emptyTitle,
  emptyText,
}: {
  rows: TaskRow[];
  selected: string | null;
  onSelect: (id: string) => void;
  projects?: ProjectLike[];
  query?: string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyText?: string;
}) {
  useEffect(() => {
    if (!selected) return;
    const node = document.querySelector(
      `[data-task-id="${typeof CSS === "undefined" ? selected : CSS.escape(selected)}"]`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  if (error) {
    return (
      <div className="empty empty-error" role="alert">
        <b>Не удалось загрузить задачи</b>
        {error}
        {onRetry && (
          <div>
            <button className="more-btn" onClick={onRetry}>
              Повторить
            </button>
          </div>
        )}
      </div>
    );
  }
  if (loading && !rows.length) {
    return (
      <div className="empty empty-loading" aria-live="polite">
        <b>Загрузка…</b>
        Запрашиваю задачи из снимка.
      </div>
    );
  }
  if (!rows.length) {
    return (
      <div className="empty">
        <b>{query ? "Ничего не нашлось" : emptyTitle ?? "Здесь пусто"}</b>
        {query
          ? "Попробуй другой запрос или сбрось поиск."
          : emptyText ?? "На этой доске нет задач, назначенных на тебе."}
      </div>
    );
  }

  return (
    <div className="list-body">
      {group(rows).map(([project, items]) => (
        <div key={project}>
          <div className="grp">
            <span>{projectName(project, projects)}</span>
            <span className="count">{items.length}</span>
          </div>
          {items.map((row) => (
            <button
              key={row.id}
              data-task-id={row.id}
              aria-current={row.id === selected ? "true" : undefined}
              className={`row ${row.id === selected ? "on" : ""}`}
              onClick={() => onSelect(row.id)}
            >
              <span className="row-top">
                <span
                  className="k"
                  style={{
                    color: jiraColor(row.jira_project || row.project_id, projects),
                  }}
                >
                  {row.key}
                </span>
                <span className="ti">{row.title}</span>
              </span>
              <span className="row-meta">
                {row.has_branch ? (
                  <>
                    <span className="branch">
                      {row.mr_num && !row.is_mine
                        ? `${row.mr_num} → ${row.mr_target ?? "?"}`
                        : row.branch ?? "есть ветка"}
                    </span>
                    {row.mr_num ? (
                      <span className="revtag">можно ревьюить</span>
                    ) : (
                      <span>{commitCountLabel(row.commit_count ?? 0)}</span>
                    )}
                  </>
                ) : (
                  <>
                    <span className={`dot-st ${row.status_category}`} aria-hidden="true" />
                    <span className={`st st-${row.status_category}`}>{row.status}</span>
                    <span>кода нет</span>
                  </>
                )}
              </span>
              <span className="row-people">
                <Avatar name={row.assignee} />
                <span className="row-person" title={row.assignee ?? "Исполнитель не назначен"}>
                  {row.assignee ?? "не назначена"}
                </span>
                <PriorityTag value={row.priority} />
              </span>
              <span
                className={`strip${(row.activity ?? []).some(Boolean) ? "" : " stale"}`}
                aria-hidden="true"
              >
                {(row.activity ?? [0, 0, 0, 0, 0, 0, 0]).map((v, i) => (
                  <i key={i} className={v ? "on" : ""} />
                ))}
              </span>
              <span className="ago">{relativeAge(row.updated)}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
