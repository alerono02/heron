import { useEffect, useState } from "react";
import { type TaskDetail, getTask } from "../api";

const LABELS: Record<string, string> = {
  issuetype: "Тип",
  priority: "Приоритет",
  labels: "Метки",
  components: "Компоненты",
  fixVersions: "Исправить в версиях",
  versions: "Затронуты версии",
  customfield_10020: "Sprint",
};

export function fieldsToRows(fields: [string, string][]) {
  const half = Math.ceil(fields.length / 2);
  return [fields.slice(0, half), fields.slice(half)];
}

export default function DetailPane({ taskId }: { taskId: string | null }) {
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!taskId) return;
    getTask(taskId)
      .then(setDetail)
      .catch((e) => setError(String(e)));
  }, [taskId]);

  if (!taskId) return <div className="pane-body">Выбери задачу слева</div>;
  if (error) return <div className="pane-body err">{error}</div>;
  if (!detail) return <div className="pane-body">Загрузка…</div>;

  const [left, right] = fieldsToRows(detail.fields);

  return (
    <div className="detail">
      <div className="detail-scroll">
        <div className="crumb">
          <span className="key">{detail.row.key}</span>
          <span>·</span>
          <span>{detail.row.project_id}</span>
          <span className={`cat cat-${detail.row.status_category}`}>{detail.row.status}</span>
        </div>
        <h1>{detail.row.title}</h1>

        {detail.description && (
          <div className="desc">
            {detail.description.split("\n\n").map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        )}

        {detail.epic_key && (
          <div className="epic">
            <span className="epic-label">Эпик</span>
            <span className="key">{detail.epic_key}</span>
            <span>{detail.epic_summary}</span>
          </div>
        )}

        <div className="sections">
          <div className="sections-main">
            {detail.links.length > 0 && (
              <div className="block">
                <div className="block-head">Код по ключу</div>
                {detail.links.map((l) => (
                  <div className="link-row" key={`${l.kind}:${l.reference}`}>
                    <span className="link-kind">{l.kind}</span>
                    <span className="mono">{l.reference}</span>
                  </div>
                ))}
              </div>
            )}

            {detail.events.length > 0 && (
              <div className="block">
                <div className="block-head">Обсуждение</div>
                {detail.events.map((e, i) => (
                  <div className="event" key={i}>
                    <span className="who">{e.author ?? "—"}</span>
                    <span className="what">{e.to_value ?? e.from_value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {detail.fields.length > 0 && (
            <aside className="fields">
              <div className="block-head">Поля Jira</div>
              <div className="fields-cols">
                {[left, right].map((col, ci) => (
                  <div className="fields-col" key={ci}>
                    {col.map(([k, v]) => (
                      <div className="field" key={k}>
                        <span className="field-label">{LABELS[k] ?? k}</span>
                        <span className="field-value">{v}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
