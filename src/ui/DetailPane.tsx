import { useCallback, useEffect, useRef, useState } from "react";
import {
  type TaskAttachment,
  type TaskDetail,
  type Transition,
  getTask,
  getTaskAttachments,
  openTaskAttachment,
  taskTransition,
  taskTransitions,
} from "../api";
import Composer from "./Composer";
import Avatar from "./Avatar";
import IssueTypeIcon from "./IssueTypeIcon";
import PriorityTag from "./PriorityTag";
import Description, { blocksText, plainBlocks } from "./Description";
import { groupCodeLinks, mrLabel, mrStateLabel, relativeAge } from "./code-links";
import { plural } from "./ListHeader";
import { openUrl } from "@tauri-apps/plugin-opener";
import { jiraColor, projectName } from "./ListPane";

const LABELS: Record<string, string> = {
  issuetype: "Тип",
  priority: "Приоритет",
  labels: "Метки",
  components: "Компоненты",
  fixVersions: "Исправить в версиях",
  versions: "Затронуты версии",
  customfield_10020: "Sprint",
  environment: "Окружение",
  platform: "Platform",
  status: "Статус",
  resolution: "Решение",
  reporter: "Автор",
  assignee: "Исполнитель",
  duedate: "Срок",
};

import { fieldsToRows } from "./detail-helpers";

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
function formatDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso.slice(0, 10);
  const day = Number(m[3]);
  const month = MONTHS[Number(m[2]) - 1] ?? "";
  return `${day} ${month}`;
}

function formatDateTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return iso;
  const day = Number(m[3]);
  const month = MONTHS[Number(m[2]) - 1] ?? "";
  return `${day} ${month}, ${m[4]}:${m[5]}`;
}

/** Значения Jira: даты — по-человечески, служебные объекты — не показываем. */
function javaObjectName(value: string): string | null {
  const open = value.indexOf("[");
  if (open < 0 || !value.slice(0, open).includes("@")) return null;
  const args = value.slice(open + 1).split("]")[0] ?? "";
  const name = args
    .split(",")
    .map((part) => part.trim())
    .find((part) => part.startsWith("name="))
    ?.slice("name=".length)
    .trim();
  return name || null;
}

function formatFieldValue(raw: string): string {
  const value = raw.trim();
  const javaName = javaObjectName(value);
  if (javaName) return javaName;
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (iso) {
    const day = Number(iso[3]);
    const month = MONTHS[Number(iso[2]) - 1] ?? "";
    return `${day} ${month} ${iso[1]}, ${iso[4]}:${iso[5]}`;
  }
  return value;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} Б`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} КБ`;
  return `${(size / (1024 * 1024)).toFixed(1)} МБ`;
}

function isNoiseFieldValue(value: string): boolean {
  const v = value.trim();
  if (javaObjectName(v)) return false;
  return (
    (v.startsWith("{") && v.endsWith("}")) ||
    /^[^[]*@[0-9a-f]+\[/.test(v) ||
    /^\d+\|[^ ]+:$/.test(v) ||
    v === "—"
  );
}

const label = (k: string) => LABELS[k] ?? k.replace(/^customfield_\d+$/, "Поле Jira");
const errorText = (e: unknown) => String(e).replace(/^Error:\s*/, "");

/** Подпись из Jira (`names`) важнее встроенного словаря. */
const labelOf = (id: string, name?: string) =>
  name && name !== id ? name : label(id);

export default function DetailPane({
  taskId,
  baseUrl = "",
  projects = [],
  onOpenTask,
}: {
  taskId: string | null;
  baseUrl?: string;
  projects?: { id: string; name?: string; color?: string | null }[];
  onOpenTask?: (key: string) => void;
}) {
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showAllCommits, setShowAllCommits] = useState(false);
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [preview, setPreview] = useState<TaskAttachment | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(() => {
    if (!taskId) return;
    setError(null);
    getTask(taskId)
      .then(setDetail)
      .catch((e) => setError(errorText(e)));
    taskTransitions(taskId)
      .then(setTransitions)
      .catch(() => setTransitions([]));
  }, [taskId]);

  useEffect(() => {
    if (!taskId) {
      setAttachments([]);
      return;
    }
    let alive = true;
    setAttachments([]);
    setAttachmentsLoading(true);
    getTaskAttachments(taskId)
      .then((list) => {
        if (alive) setAttachments(list);
      })
      .catch(() => {
        if (alive) setAttachments([]);
      })
      .finally(() => {
        if (alive) setAttachmentsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [taskId]);

  const openAttachment = async (filename: string) => {
    if (!taskId || attachmentBusy) return;
    setAttachmentBusy(filename);
    setAttachmentError(null);
    try {
      await openTaskAttachment(taskId, filename);
    } catch (error) {
      setAttachmentError(errorText(error));
    } finally {
      setAttachmentBusy(null);
    }
  };

  useEffect(() => {
    setDetail(null);
    setExpanded(false);
    setMenuOpen(false);
    setShowAllCommits(false);
    setPreview(null);
    reload();
  }, [reload]);

  // Меню статуса закрывается по Esc и клику вне, как в прототипе.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target?.closest(".status-wrap")) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Новая задача всегда открывается сверху, а не на середине прошлой.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [taskId, detail?.row.id]);

  if (!taskId) {
    return (
      <div className="empty" style={{ margin: "auto" }}>
        <b>Выбери задачу</b>Слева список, справа будет она.
      </div>
    );
  }
  if (error) {
    return (
      <div className="detail-state detail-error" role="alert">
        <b>Не удалось открыть задачу</b>
        <span>{error}</span>
        <button className="more-btn" onClick={reload}>
          Повторить
        </button>
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="detail-state detail-loading" role="status">
        <b>Загрузка задачи…</b>
        <span>Читаю снимок Jira и кода.</span>
      </div>
    );
  }

  const row = detail.row;
  const epicColors = Object.fromEntries(detail.epic_colors ?? []);

  const comments = detail.events.filter((e) => e.kind === "comment");
  const links = detail.links;
  const code = groupCodeLinks(links);
  const visibleCommits = showAllCommits ? code.commits : code.commits.slice(0, 5);
  const commitGroups = visibleCommits.reduce<[string, typeof code.commits][]>(
    (groups, commit) => {
      const repository = commit.repository?.trim() || "Без репозитория";
      const existing = groups.find(([name]) => name === repository);
      if (existing) existing[1].push(commit);
      else groups.push([repository, [commit]]);
      return groups;
    },
    [],
  );
  // Jira иногда предлагает переход в тот же статус — не дублируем текущий.
  const availableTransitions = transitions.filter((t) => t.to_status !== row.status);
  const [left, right] = fieldsToRows(detail.fields);
  const fieldRows = [...left, ...right]
    .filter(
      ([key, name]) =>
        key !== "customfield_10109" && !/epic\s*link|^эпик/i.test(name),
    )
    .filter(([, , value]) => !isNoiseFieldValue(value))
    .map(([key, name, value]) => [key, name, formatFieldValue(value)] as const);
  const blocks =
    detail.description_blocks?.length
      ? detail.description_blocks
      : plainBlocks(detail.description);
  const long = blocksText(blocks).trim().length > 300;

  return (
    <div className="detail">
      <div className="d-head">
        <div className="crumb">
          <span
            className="k"
            style={{ color: jiraColor(row.jira_project || row.project_id, projects) }}
          >
            {row.key}
          </span>
          <span className="sep">·</span>
          <span>{projectName(row.project_id, projects)}</span>
          <span style={{ flex: 1 }} />
          {baseUrl && (
            <button
              className="ghost"
              onClick={() => openUrl(`${baseUrl.replace(/\/$/, "")}/browse/${row.key}`).catch(() => {})}
              title="Открыть в Jira"
            >
              Открыть в Jira
            </button>
          )}
          <div className="status-wrap">
            <button
              className={`stbtn st-${row.status_category}`}
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
            >
              <span className={`dot-st ${row.status_category}`} />
              <span className={`st st-${row.status_category}`}>{row.status}</span>
              <svg className="caret" width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
                <path
                  d="M1.5 3 4 5.5 6.5 3"
                  stroke="currentColor"
                  strokeWidth="1.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            {menuOpen && (
              <div className="menu" role="listbox" aria-label="Перевести статус">
                <div className="mi current" role="option" aria-selected="true">
                  <span className={`dot-st ${row.status_category}`} />
                  <span className={`st st-${row.status_category}`}>{row.status}</span>
                  <svg className="chk" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <path
                      d="M1.7 5.2 3.9 7.4 8.3 2.9"
                      stroke="currentColor"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <div className="sep" />
                {availableTransitions.length === 0 && (
                  <div className="menu-empty">Jira не предлагает переходов</div>
                )}
                {availableTransitions.map((t) => (
                  <button
                    key={t.id}
                    className="mi"
                    role="option"
                    aria-selected="false"
                    onClick={async () => {
                      setMenuOpen(false);
                      try {
                        await taskTransition(row.id, t.id);
                        reload();
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    <span className={`dot-st ${t.to_status_category}`} />
                    <span className={`st st-${t.to_status_category}`}>{t.to_status}</span>
                    <span className="to">{t.name}</span>
                  </button>
                ))}
                {baseUrl && (
                  <>
                    <div className="sep" />
                    <button
                      className="mi muted"
                      onClick={() =>
                        openUrl(`${baseUrl.replace(/\/$/, "")}/browse/${row.key}`).catch(() => {})
                      }
                    >
                      Открыть переходы в Jira…
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <h1>{row.title}</h1>

        <div className="meta-line">
          <span className="meta-person">
            <span className="meta-label">Исполнитель:</span>
            <Avatar name={detail.assignee} size="md" />
            <span className="meta-name">{detail.assignee ?? "не назначена"}</span>
          </span>
          {row.updated && (
            <>
              <span className="mdot">·</span>
              <span>обновлено {formatDate(row.updated)}</span>
            </>
          )}
          <span className="mdot">·</span>
          <span>
            {comments.length}{" "}
            {plural(comments.length, "комментарий", "комментария", "комментариев")}
          </span>
        </div>

        {detail.epic_key && (
          <div className="epicrow d-epic">
            <span className="el">Эпик</span>
            <button
              className="epic-link"
              style={detail.epic_color ? { color: detail.epic_color } : undefined}
              onClick={() => {
                if (!detail.epic_key) return;
                if (onOpenTask) {
                  onOpenTask(detail.epic_key);
                  return;
                }
                if (baseUrl) {
                  openUrl(
                    `${baseUrl.replace(/\/$/, "")}/browse/${detail.epic_key}`,
                  ).catch(() => {});
                }
              }}
              disabled={!onOpenTask && !baseUrl}
              title={
                onOpenTask
                  ? "Открыть эпик в Heron"
                  : baseUrl
                    ? "Открыть эпик в Jira"
                    : "Адрес Jira не настроен"
              }
            >
              <span className="k mono">{detail.epic_key}</span>
              <span className="epic-sum">{detail.epic_summary}</span>
              <svg width="9" height="9" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                <path d="M4 2H2.2A1.2 1.2 0 0 0 1 3.2v5.6A1.2 1.2 0 0 0 2.2 10h5.6A1.2 1.2 0 0 0 9 8.8V7" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
                <path d="M6.5 1H10v3.5M10 1 5.5 5.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        )}
        </div>

        <div className="d-scroll" ref={scrollRef}>
        {fieldRows.length > 0 && (
          <div className="jf-block jf-full">
            <div className="jf-h">
              Поля Jira<span>{fieldRows.length}</span>
            </div>
            <div className="jf">
              {fieldRows.map(([k, name, v]) => (
                <div className="jf-row" key={k}>
                  <span className="jf-l">{labelOf(k, name)}</span>
                  {k === "customfield_10109" ||
                  /epic\s*link|^эпик/i.test(name) ? (
                    <button
                      className="jf-v epic-field"
                      style={{
                        color:
                          epicColors[v] ??
                          (v === detail.epic_key ? detail.epic_color ?? undefined : undefined),
                      }}
                      title={v}
                      onClick={() => onOpenTask?.(v)}
                    >
                      <span className="epic-field-sum">
                        {v === detail.epic_key ? detail.epic_summary || v : v}
                      </span>
                      <span className="epic-field-key">{v}</span>
                    </button>
                  ) : k === "issuetype" || /^тип/i.test(name) ? (
                    <span className="jf-v jf-type" title={v}>
                      <IssueTypeIcon type={v} />
                      {v}
                    </span>
                  ) : k === "priority" || /приоритет/i.test(name) ? (
                    <span className="jf-v">
                      <PriorityTag value={v} />
                    </span>
                  ) : (
                    <span className="jf-v" title={v}>
                      {["reporter", "creator", "assignee"].includes(k) ||
                      /создатель|исполнитель|автор/i.test(name) ? (
                        <>
                          <Avatar name={v} />
                          {v}
                        </>
                      ) : (
                        v
                      )}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="d-cols">
        <div className="d-main">
          {blocks.length > 0 && (
            <>
              <div className="section-h">Описание</div>
              <div className={`desc ${long && !expanded ? "clamped" : ""}`}>
                <Description blocks={blocks} onOpenTask={onOpenTask} epicColors={epicColors} />
              </div>
            </>
          )}
          {long && !expanded && (
            <button className="more-btn" onClick={() => setExpanded(true)}>
              Показать полностью
            </button>
          )}
          {(attachmentsLoading || attachments.length > 0) && (
            <div className="attachments">
              <div className="section-h">
                Вложения
                {attachments.length > 0 && <span>{attachments.length}</span>}
              </div>
              {attachmentsLoading ? (
                <div className="codewrap-empty">Загружаю вложения…</div>
              ) : (
                <div className="attach-grid">
                  {attachments.map((file) =>
                    file.data_url ? (
                      <button
                        className="attach-card"
                        key={file.filename}
                        onClick={() => setPreview(file)}
                        title={`${file.filename} · ${formatBytes(file.size)}`}
                      >
                        <img src={file.data_url} alt={file.filename} />
                        <span>{file.filename}</span>
                      </button>
                    ) : (
                      <button
                        className="attach-file"
                        key={file.filename}
                        onClick={() => openAttachment(file.filename)}
                        title={`Открыть ${file.filename}`}
                      >
                        <span className="attach-file-name">{file.filename}</span>
                        <span>
                          {attachmentBusy === file.filename
                            ? "Открываю…"
                            : formatBytes(file.size)}
                        </span>
                      </button>
                    ),
                  )}
                </div>
              )}
              {attachmentError && <div className="attach-error">{attachmentError}</div>}
            </div>
          )}
          <div className="codewrap">
            <div className="h">
              <span>Код по ключу</span>
              <span>ветка, коммиты, MR</span>
            </div>
            {!code.branch && code.commits.length === 0 && !code.mr && (
              <div className="codewrap-empty">Веток и коммитов по ключу нет.</div>
            )}
            {code.branch && (
              <div className="branchline">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                  <circle cx="2.8" cy="2.6" r="1.5" stroke="currentColor" strokeWidth="1.1" />
                  <circle cx="2.8" cy="8.4" r="1.5" stroke="currentColor" strokeWidth="1.1" />
                  <circle cx="8.2" cy="2.6" r="1.5" stroke="currentColor" strokeWidth="1.1" />
                  <path
                    d="M2.8 4.1v2.8M8.2 4.1c0 2.2-2 2.6-3.6 3"
                    stroke="currentColor"
                    strokeWidth="1.1"
                  />
                </svg>
                <span className="m">{code.branch}</span>
              </div>
            )}
            {code.commits.length > 0 && (
              <>
                <div className="commits commit-groups">
                  {commitGroups.map(([repository, commits]) => (
                    <div className="commit-group" key={repository}>
                      <div className="commit-group-head">
                        <span className="commit-repo">{repository}</span>
                        <span className="commit-group-count">{commits.length}</span>
                      </div>
                      {commits.map((commit) => (
                        <div className="cm" key={`${commit.reference}:${commit.title ?? ""}`}>
                          <span className="msg" title={commit.title ?? commit.reference}>
                            {commit.title ?? commit.reference}
                          </span>
                          <span className="cm-right">
                            {(commit.insertions || commit.deletions) && (
                              <span className="cm-stat">
                                <span className="add">+{commit.insertions ?? 0}</span>
                                <span className="del">−{commit.deletions ?? 0}</span>
                              </span>
                            )}
                            <span className="t">{relativeAge(commit.updated_at)}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                {code.commits.length > 5 && (
                  <button
                    className="more-btn commits-more"
                    onClick={() => setShowAllCommits((value) => !value)}
                  >
                    {showAllCommits
                      ? "Свернуть"
                      : `Показать все (${code.commits.length})`}
                  </button>
                )}
              </>
            )}
            {code.mr && (
              <div className="mrline">
                <span className="mr-badge">MR</span>
                <span className="mono">{mrLabel(code.mr.reference)}</span>
                {mrStateLabel(code.mr.title) && (
                  <span className="mr-state">{mrStateLabel(code.mr.title)}</span>
                )}
              </div>
            )}
          </div>

          <div className="tl-plain">
            <div className="h">Обсуждение</div>
            {comments.length === 0 && <div className="codewrap-empty">Комментариев пока нет.</div>}
            {comments.map((e, i) => (
              <div className="ev" key={i}>
                <div className="ev-head">
                  <Avatar name={e.author} />
                  <span className="ev-author">{e.author ?? "—"}</span>
                </div>
                <div className="ev-body">
                  {e.blocks?.length ? (
                    <Description blocks={e.blocks} inline onOpenTask={onOpenTask} epicColors={epicColors} />
                  ) : (
                    e.to_value
                  )}
                  <span className="when">{formatDateTime(e.at)}</span>
                </div>
              </div>
            ))}
          </div>

          <Composer taskId={row.id} onSent={reload} />
        </div>

        </div>
      </div>

      {preview?.data_url && (
        <div className="attach-lightbox" onClick={() => setPreview(null)} role="dialog" aria-label={preview.filename}>
          <img src={preview.data_url} alt={preview.filename} />
          <span>{preview.filename}</span>
        </div>
      )}

      <div className="ask-bar">
        <div className="ask-q">Спросить по задаче</div>
        <button className="ask-go" disabled title="Ассистент появится следующим шагом">
          Спросить
        </button>
      </div>
    </div>
  );
}
