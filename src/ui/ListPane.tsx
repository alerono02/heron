import type { TaskRow } from "../api";

export function formatMeta(row: TaskRow): string {
  if (row.mr_num) return `${row.mr_num} → ${row.mr_target ?? "?"}`;
  if (row.has_branch) return "есть ветка";
  return row.status.trim() || "без статуса";
}

const COLORS = ["#6fc2bd", "#c39bf0", "#8fa3b8", "#d7b06a", "#9fb4d8"];

export type ProjectLike = {
  id: string;
  color?: string | null;
  subprojects?: { key: string; name?: string | null; color?: string | null }[];
};
type Subprojects = ProjectLike[];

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
  return projectColor(key);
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
    const key = r.jira_project || r.project_id;
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }
  return [...map.entries()];
}

function age(updated: string): string {
  const t = Date.parse(updated.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  if (Number.isNaN(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return "сегодня";
  if (days === 1) return "1д";
  return `${days}д`;
}

export default function ListPane({
  rows,
  selected,
  onSelect,
  projects = [],
  query = null,
  loading = false,
  error = null,
}: {
  rows: TaskRow[];
  selected: string | null;
  onSelect: (id: string) => void;
  projects?: ProjectLike[];
  query?: string | null;
  loading?: boolean;
  error?: string | null;
}) {
  if (error) {
    return (
      <div className="empty empty-error" role="alert">
        <b>Не удалось загрузить задачи</b>
        {error}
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
        <b>{query ? "Ничего не нашлось" : "Здесь пусто"}</b>
        {query
          ? "Попробуй другой запрос или сбрось поиск."
          : "На этой доске нет задач, назначенных на тебе."}
      </div>
    );
  }

  return (
    <div className="list-body">
      {group(rows).map(([project, items]) => (
        <div key={project}>
          <div className="grp">
            <span>{jiraLabel(project, projects)}</span>
            <span className="count">{items.length}</span>
          </div>
          {items.map((row) => (
            <button
              key={row.id}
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
                <span className={`st st-${row.status_category}`}>{row.status}</span>
                {row.mr_num && (
                  <span className="branch">
                    {row.mr_num} → {row.mr_target}
                  </span>
                )}
                {row.mr_num && <span className="revtag">можно ревьюить</span>}
              </span>
              <span
                className={`strip${(row.activity ?? []).some(Boolean) ? "" : " stale"}`}
                aria-hidden="true"
              >
                {(row.activity ?? [0, 0, 0, 0, 0, 0, 0]).map((v, i) => (
                  <i key={i} className={v ? "on" : ""} />
                ))}
              </span>
              <span className="ago">{age(row.updated)}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
