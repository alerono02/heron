import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type BoardInfo,
  type DigestItem,
  type ProjectConfig,
  type SyncProgress,
  type TaskRow,
  getDigest,
  getSettings,
  getSyncProgress,
  listTasks,
  reviewTasks,
  syncNow,
} from "./api";
import DetailPane from "./ui/DetailPane";
import Digest from "./ui/Digest";
import { BoardView, MatrixView } from "./ui/views";
import ListPane, { jiraColor, jiraLabel, projectColor } from "./ui/ListPane";
import ListHeader, { type SortDirection, type SortKey } from "./ui/ListHeader";
import { nextSelection } from "./ui/selection";
import heronWordmark from "./assets/heron-wordmark.svg";
import Mark from "./ui/Mark";
import SettingsSheet from "./ui/SettingsSheet";
import SyncProgressPanel from "./ui/SyncProgressPanel";
import { openUrl } from "@tauri-apps/plugin-opener";

import "./ui/styles/tokens.css";
import "./ui/styles/shell.css";
import "./ui/styles/panes.css";

const messageOf = (e: unknown) => String(e).replace(/^Error:\s*/, "");

const PRIORITY_RANK: Record<string, number> = {
  highest: 5,
  critical: 5,
  высокий: 4,
  high: 4,
  medium: 3,
  средний: 3,
  normal: 3,
  low: 2,
  низкий: 2,
  lowest: 1,
};

function priorityRank(value?: string | null): number {
  if (!value) return 0;
  return PRIORITY_RANK[value.trim().toLowerCase()] ?? 0;
}

function formatSyncTime(timestamp: number | null): string {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const PanelIcon = ({ side = "left" }: { side?: "left" | "right" }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="2" y="3" width="12" height="10" rx="2" stroke="currentColor" strokeWidth="1.3" />
    {side === "left" ? (
      <path d="M6.4 3v10" stroke="currentColor" strokeWidth="1.3" />
    ) : (
      <path d="M9.6 3v10" stroke="currentColor" strokeWidth="1.3" />
    )}
  </svg>
);

export default function App() {
  const [rows, setRows] = useState<TaskRow[]>([]);
  const [digest, setDigest] = useState<DigestItem[]>([]);
  const [mode, setMode] = useState<"list" | "board" | "matrix">("list");
  const [board, setBoard] = useState<string | null>(null);
  const [review, setReview] = useState<TaskRow[]>([]);
  const [showReview, setShowReview] = useState(false);
  const [projectMeta, setProjectMeta] = useState<Record<string, ProjectConfig>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState("Загрузка…");
  const [onlyMine, setOnlyMine] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [project, setProject] = useState<string | null>(null);
  const [jira, setJira] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  /// Все задачи без фильтров по проекту/доске — для стабильного сайдбара.
  const [allRows, setAllRows] = useState<TaskRow[]>([]);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("updated");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [fontScale, setFontScale] = useState(() => {
    try {
      return Number(localStorage.getItem("heron.fontScale")) || 1;
    } catch {
      return 1;
    }
  });
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem("heron.lastSyncAt");
      return raw ? Number(raw) || null : null;
    } catch {
      return null;
    }
  });
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const syncPanelRef = useRef<HTMLDivElement>(null);
  const [listDetailWidth, setListDetailWidth] = useState(() => {
    if (typeof window === "undefined") return 560;
    return Math.min(620, Math.max(380, window.innerWidth - 620));
  });
  const [boardDetailWidth, setBoardDetailWidth] = useState(392);
  const detailWidth = mode === "list" ? listDetailWidth : boardDetailWidth;
  const searchRef = useRef<HTMLInputElement>(null);
  const loadSeq = useRef(0);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [list, everything] = await Promise.all([
        listTasks({
          mine_only: onlyMine,
          project,
          jira_project: jira,
          board,
          query: appliedQuery || null,
          include_done: showDone,
        }),
        // сайдбар не должен зависеть от выбранной доски: счётчики и дерево
        // строятся по полному набору, включая закрытые.
        listTasks({
          mine_only: onlyMine,
          project: null,
          jira_project: null,
          board: null,
          query: null,
          include_done: true,
        }),
      ]);
      // ответ на устаревший запрос не должен перетирать свежий
      if (seq !== loadSeq.current) return;
      setRows(list);
      setAllRows(everything);
      setStatus("");
      setUpdatedAt(new Date());
      getDigest(onlyMine).then(setDigest).catch(() => setDigest([]));
      reviewTasks().then(setReview).catch(() => setReview([]));
      getSettings()
        .then((s) => {
          setProjectMeta(Object.fromEntries(s.projects.map((p) => [p.id, p])));
        })
        .catch(() => {});
      // Если фильтр сменился и выбранной задачи в списке нет — открываем
      // первую, иначе карточка показывает задачу вне текущей выборки.
      setSelected((cur) =>
        cur && list.some((row) => row.id === cur) ? cur : list[0]?.id ?? null,
      );
    } catch (e) {
      if (seq === loadSeq.current) {
        setLoadError(messageOf(e));
        setStatus(messageOf(e));
      }
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [onlyMine, project, jira, board, appliedQuery, showDone]);

  // Поиск не должен дёргать SQLite на каждую букву.
  useEffect(() => {
    const t = window.setTimeout(() => setAppliedQuery(query.trim()), 120);
    return () => window.clearTimeout(t);
  }, [query]);

  const notify = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 2400);
  }, []);

  const sync = useCallback(async () => {
    setBusy(true);
    setStatus("Синхронизация…");
    try {
      const reports = await syncNow();
      const failed = reports.filter((r) => r.error);
      const message = failed.length
        ? `Ошибка: ${failed[0].project_id} — ${failed[0].error}`
        : `Обновлено: ${reports.reduce((n, r) => n + r.updated, 0)}`;
      setStatus(message);
      notify(message);
      await load();
    } catch (e) {
      setStatus(messageOf(e));
      notify(messageOf(e));
    } finally {
      const timestamp = Date.now();
      setLastSyncAt(timestamp);
      try {
        localStorage.setItem("heron.lastSyncAt", String(timestamp));
      } catch {
        /* localStorage может быть недоступен */
      }
      setBusy(false);
    }
  }, [load]);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const tick = async () => {
      try {
        const progress = await getSyncProgress();
        if (alive) setSyncProgress(progress);
      } catch {
        /* демо/без Tauri */
      }
      if (alive) timer = window.setTimeout(tick, 700);
    };
    tick();
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--font-scale", String(fontScale));
    const onFontScale = (event: Event) => {
      const value = Number((event as CustomEvent).detail);
      if (Number.isFinite(value) && value > 0) setFontScale(value);
    };
    window.addEventListener("heron:font-scale", onFontScale);
    return () => window.removeEventListener("heron:font-scale", onFontScale);
  }, [fontScale]);

  useEffect(() => {
    if (!syncPanelOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!syncPanelRef.current?.contains(event.target as Node)) setSyncPanelOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSyncPanelOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [syncPanelOpen]);

  useEffect(() => {
    load().catch((e) => setStatus(messageOf(e)));
  }, [load]);

  // Поповер в менюбаре передаёт выбранную задачу через localStorage:
  // главное окно получает фокус и открывает её карточку.
  useEffect(() => {
    const read = () => {
      try {
        const id = localStorage.getItem("heron.openTask");
        if (id) {
          localStorage.removeItem("heron.openTask");
          setSelected(id);
        }
      } catch {
        /* localStorage может быть недоступен */
      }
    };
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);

  // ⌘K — фокус поиска, ⌘, — настройки, Esc — сброс запроса. Пока настройки
  // открыты, Esc закрывает их первыми, как в прототипе.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Меню статуса закрывает себя само; не очищаем заодно поиск.
        if (document.querySelector(".menu")) return;
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (query) {
          e.preventDefault();
          setQuery("");
          setAppliedQuery("");
          searchRef.current?.blur();
          return;
        }
        if (document.activeElement === searchRef.current) searchRef.current?.blur();
        return;
      }
      if (settingsOpen) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [query, settingsOpen]);

  const projectList = useMemo(
    () =>
      Object.values(projectMeta).map((p) => ({
        ...p,
        boards: p.project_key
          ? p.boards.filter((b) => !b.jira_project || b.jira_project === p.project_key)
          : p.boards,
      })),
    [projectMeta],
  );
  // Счётчики и дерево по умолчанию не учитывают закрытые задачи.
  const countRows = useMemo(
    () => (showDone ? allRows : allRows.filter((r) => r.status_category !== "done")),
    [allRows, showDone],
  );
  const doneCount = useMemo(
    () => allRows.filter((r) => r.status_category === "done").length,
    [allRows],
  );
  // какие доски (проекты Jira) встречаются у каждой компании
  const knownBoards = useMemo(() => {
    const map: Record<string, string[]> = {};
    countRows.forEach((r) => {
      const key = r.jira_project || r.project_id;
      const list = (map[r.project_id] ??= []);
      if (!list.includes(key)) list.push(key);
    });
    Object.values(map).forEach((list) => list.sort());
    return map;
  }, [countRows]);

  // Подключение — зонтик; под ним доски проекта. Если доски ещё не
  // подтянуты, показываем Jira-проекты, чтобы дерево не пустело.
  const tree = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    countRows.forEach((r) => {
      const conn = r.project_id;
      const sub = r.jira_project || conn;
      const subs = map.get(conn) ?? new Map<string, number>();
      subs.set(sub, (subs.get(sub) ?? 0) + 1);
      map.set(conn, subs);
    });
    return [...map.entries()].map(([id, subs]) => ({
      id,
      count: [...subs.values()].reduce((a, b) => a + b, 0),
      subs: [...subs.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      boards: (projectList.find((p) => p.id === id)?.boards ?? []).map((b) => ({
        ...b,
        count: countRows.filter((r) => (r.boards ?? []).includes(b.id)).length,
      })),
    }));
  }, [countRows, projectMeta, projectList]);

  const allBoards = useMemo<BoardInfo[]>(
    () =>
      projectList.flatMap((p) =>
        p.boards.map((b) => ({
          id: b.id,
          name: b.name,
          count: countRows.filter((r) => (r.boards ?? []).includes(b.id)).length,
          color: b.color ?? p.color ?? null,
          jira_project: b.jira_project ?? p.id,
          project_id: p.id,
        })),
      ),
    [projectList, countRows],
  );

  // Матрица показывает только доски текущей выборки — как прототип.
  const visibleBoards = useMemo(
    () =>
      allBoards.filter(
        (b) =>
          (!project || b.project_id === project) &&
          (!jira || b.jira_project === jira) &&
          (!board || b.id === board),
      ),
    [allBoards, project, jira, board],
  );

  const boardName = useMemo(() => {
    if (!board) return null;
    for (const p of projectList) {
      const found = p.boards.find((b) => b.id === board);
      if (found) return found.name;
    }
    return board;
  }, [board, projectList]);

  const listTitle = appliedQuery
    ? "Поиск"
    : showReview
      ? "Ожидают ревью"
      : board
        ? boardName ?? "Доска"
        : jira
          ? jiraLabel(jira, projectList)
          : project
            ? projectMeta[project]?.name ?? project
            : "Сегодня";

  const scoped = Boolean(project || jira || board || showReview);
  const reviewRows =
    showReview && appliedQuery
      ? review.filter((r) =>
          `${r.key} ${r.title}`.toLowerCase().includes(appliedQuery.toLowerCase()),
        )
      : review;
  const visibleRows = useMemo(() => {
    const base = showReview ? reviewRows : rows;
    const direction = sortDirection === "asc" ? 1 : -1;
    return [...base].sort((a, b) => {
      let result = 0;
      if (sortKey === "updated") {
        result = Date.parse(a.updated) - Date.parse(b.updated);
      } else if (sortKey === "priority") {
        result = priorityRank(a.priority) - priorityRank(b.priority);
      } else {
        if (!a.assignee && b.assignee) return 1;
        if (a.assignee && !b.assignee) return -1;
        result = (a.assignee ?? "").localeCompare(b.assignee ?? "", "ru");
      }
      return result * direction;
    });
  }, [rows, reviewRows, showReview, sortKey, sortDirection]);

  const onSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDirection((direction) => (direction === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDirection(key === "assignee" ? "asc" : "desc");
    }
  };
  const showDigest =
    mode === "list" && !appliedQuery && !showReview && !project && !jira && !board;

  // id задачи — `project:KEY`; id настроек может отличаться регистром.
  const selectedProjectId = selected?.split(":")[0] ?? null;
  const selectedProject =
    (selectedProjectId ? projectMeta[selectedProjectId] : undefined) ??
    (selectedProjectId
      ? Object.values(projectMeta).find(
          (p) => p.id.toLowerCase() === selectedProjectId.toLowerCase(),
        )
      : undefined);

  // ↑/↓ по текущему списку, без перехвата стрелок в полях ввода.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const next = nextSelection(
        visibleRows.map((r) => r.id),
        selected,
        e.key === "ArrowDown" ? 1 : -1,
      );
      if (!next) return;
      e.preventDefault();
      setSelected(next);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visibleRows, selected, settingsOpen]);

  const clampDetailWidth = useCallback((width: number) => {
    const max = Math.max(340, window.innerWidth - 250 - 320 - 6);
    return Math.min(max, Math.max(340, width));
  }, []);

  const setActiveDetailWidth = useCallback(
    (next: number | ((w: number) => number)) => {
      if (mode === "list") setListDetailWidth(next);
      else setBoardDetailWidth(next);
    },
    [mode],
  );

  useEffect(() => {
    const onResize = () => {
      setListDetailWidth((w) => clampDetailWidth(w));
      setBoardDetailWidth((w) => clampDetailWidth(w));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampDetailWidth]);

  const openTaskByKey = useCallback(
    (key: string) => {
      const row = allRows.find((item) => item.key === key);
      if (!row) {
        const base = selectedProject?.base_url;
        if (base) {
          openUrl(`${base.replace(/\/$/, "")}/browse/${key}`).catch(() => {});
        }
        return;
      }
      setProject(row.project_id);
      setJira(null);
      setBoard(null);
      setShowReview(false);
      setSelected(row.id);
    },
    [allRows, selectedProject],
  );

  const syncTone = syncProgress?.running
    ? "running"
    : syncProgress?.stage === "Ошибка" || syncProgress?.stage === "Готово с ошибкой"
      ? "error"
      : syncProgress?.stage === "Готово"
        ? "done"
        : "idle";
  const syncLabel = syncProgress?.running
    ? "Синхронизация…"
    : syncTone === "error"
      ? "Ошибка синхронизации"
      : "Синхронизация";

  return (
    <div
      className={`app mode-${mode} ${collapsed ? "collapsed" : ""}`}
      style={{ "--detail-w": `${detailWidth}px` } as CSSProperties}
    >
      <aside className={`pane sidebar ${collapsed ? "is-collapsed" : ""}`}>
        <div className="side-top" data-tauri-drag-region>
          <button
            className="icon-btn"
            aria-label={collapsed ? "Показать панель" : "Скрыть панель"}
            onClick={() => setCollapsed((v) => !v)}
          >
            <PanelIcon side={collapsed ? "right" : "left"} />
          </button>
        </div>

        <div className="brand" role="img" aria-label="Heron" data-tauri-drag-region>
          <Mark size={22} />
          {!collapsed && (
            <img src={heronWordmark} width={66} height={14} alt="" draggable={false} data-tauri-drag-region />
          )}
        </div>


        {!collapsed && (
          <div className="side-section">
            <div className="side-head">Проекты</div>
            <button
              className={`nav-item ${project === null && !jira ? "on" : ""}`}
              onClick={() => {
                setProject(null);
                setJira(null);
                setBoard(null);
                setShowReview(false);
              }}
            >
              <span className="dot" />
              <span>Все</span>
              <span className="count">{countRows.length}</span>
            </button>
            {tree.map((node) => (
              <div key={node.id}>
                <button
                  className={`nav-item ${project === node.id && !jira ? "on" : ""}`}
                  onClick={() => {
                    setProject(node.id);
                    setJira(null);
                    setBoard(null);
                    setShowReview(false);
                  }}
                >
                  <span className="dot" style={{ background: projectColor(node.id, projectList) }} />
                  <span>{projectMeta[node.id]?.name ?? node.id}</span>
                  <span className="count">{node.count}</span>
                </button>
                {node.boards.length > 0
                  ? node.boards.map((b) => (
                      <button
                        key={b.id}
                        className={`nav-item sub ${board === b.id ? "on" : ""}`}
                        onClick={() => {
                          setProject(node.id);
                          setJira(b.jira_project ?? null);
                          setBoard(b.id);
                          setShowReview(false);
                        }}
                        title={b.jql}
                      >
                        <span
                          className="board-dot"
                          style={{
                            background:
                              b.color ?? projectColor(node.id, projectList),
                          }}
                        />
                        <span>{b.name}</span>
                        <span className="count">{b.count}</span>
                      </button>
                    ))
                  : node.subs
                      .filter(([jp]) => jp !== node.id)
                      .map(([jp, count]) => (
                        <button
                          key={jp}
                          className={`nav-item sub ${jira === jp ? "on" : ""}`}
                          onClick={() => {
                            setProject(node.id);
                            setJira(jp);
                            setBoard(null);
                            setShowReview(false);
                          }}
                        >
                          <span
                            className="dot"
                            style={{ background: jiraColor(jp, projectList) }}
                          />
                          <span>{jiraLabel(jp, projectList)}</span>
                          <span className="count">{count}</span>
                        </button>
                      ))}
              </div>
            ))}
          </div>
        )}

        {!collapsed && (
          <div className="side-section review-section">
            <button
              className={`side-head review-head ${showReview ? "on" : ""}`}
              onClick={() => {
                setShowReview(true);
                setProject(null);
                setJira(null);
                setBoard(null);
              }}
              aria-pressed={showReview}
            >
              <span>Ожидают ревью</span>
              <span className="count">{review.length}</span>
            </button>
          </div>
        )}

        <div className="side-foot">
          <button className="nav-item" onClick={() => setSettingsOpen(true)} title="Настройки">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {!collapsed && <span>Настройки</span>}
          </button>
        </div>
      </aside>

      <header className="app-toolbar" data-tauri-drag-region>
        <div className="seg" role="tablist" aria-label="Вид">
          {(["list", "board", "matrix"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              className={mode === m ? "on" : ""}
              onClick={() => setMode(m)}
            >
              {m === "list" ? "Список" : m === "board" ? "Доска" : "Матрица"}
            </button>
          ))}
        </div>
        <label className="search">
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
            <circle cx="4.8" cy="4.8" r="3.3" stroke="currentColor" strokeWidth="1.1" />
            <path d="M7.3 7.3 9.6 9.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
          </svg>
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по задачам"
            aria-label="Поиск по задачам"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd>⌘K</kbd>
        </label>
      </header>

      <section className="pane list-pane">
        <ListHeader
          title={listTitle}
          count={visibleRows.length}
          updatedAt={updatedAt}
          search={Boolean(appliedQuery)}
          scoped={scoped}
          boards={
            project && !board && !jira
              ? projectMeta[project]?.boards.length
              : undefined
          }
          board={Boolean(board)}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={onSort}
        />
        <div className="list-wrap">
          {mode === "list" && (
            <>
              {showDigest && (
                <Digest items={digest} onSelect={setSelected} projects={projectList} />
              )}
              <ListPane
                rows={visibleRows}
                selected={selected}
                onSelect={setSelected}
                projects={projectList}
                query={appliedQuery || null}
                loading={loading}
                error={loadError}
                onRetry={load}
                emptyTitle={showReview ? "Нет задач на ревью" : undefined}
                emptyText={
                  showReview
                    ? "Открытых MR, которые ждут вашего ревью, пока нет."
                    : undefined
                }
              />
            </>
          )}
          {mode === "board" && (
            <BoardView rows={rows} selected={selected} onSelect={setSelected} projects={projectList} />
          )}
          {mode === "matrix" && (
            <MatrixView
              rows={rows}
              selected={selected}
              onSelect={setSelected}
              projects={projectList}
              boards={visibleBoards}
            />
          )}
        </div>
      </section>

      <div
        className="splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Изменить ширину списка и карточки"
        aria-controls="detail-pane"
        aria-valuemin={340}
        aria-valuemax={Math.max(340, window.innerWidth - 250 - 326)}
        aria-valuenow={Math.round(detailWidth)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { startX: e.clientX, startW: detailWidth };
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current;
          if (!drag) return;
          setActiveDetailWidth(clampDetailWidth(drag.startW + (drag.startX - e.clientX)));
        }}
        onPointerUp={(e) => {
          dragRef.current = null;
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            /* указатель уже отпущен */
          }
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          setActiveDetailWidth((w) => clampDetailWidth(w + (e.key === "ArrowLeft" ? 20 : -20)));
        }}
      />

      <section
        id="detail-pane"
        className={`pane detail-pane${detailWidth < 700 ? " is-narrow" : ""}`}
      >
        <DetailPane
          taskId={selected}
          projects={projectList}
          baseUrl={selectedProject?.base_url ?? ""}
          onOpenTask={openTaskByKey}
        />
      </section>

        <div className="app-statusbar">
          <button
            className={`sync-state ${syncTone}`}
            onClick={() => setSyncPanelOpen((v) => !v)}
            title={syncProgress?.detail || syncLabel}
            aria-expanded={syncPanelOpen}
            aria-label={syncLabel}
          >
            <span className={`sync-dot ${syncTone}`} aria-hidden="true" />
            <span className="sync-state-label">{syncLabel}</span>
            {lastSyncAt && (
              <span className="sync-when">{formatSyncTime(lastSyncAt)}</span>
            )}
          </button>
          <div className="statusbar-toggles">
            <button
              className={`toolbar-toggle ${onlyMine ? "on" : ""}`}
              onClick={() => setOnlyMine((v) => !v)}
              title={onlyMine ? "Показать задачи всех исполнителей" : "Показать только мои задачи"}
              aria-pressed={onlyMine}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2.5 5.2l1.8 1.8L8 3.4M2.5 11.2l1.8 1.8L8 9.4M9.6 6h4M9.6 12h4"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Мои</span>
            </button>
            <button
              className={`toolbar-toggle ${showDone ? "on" : ""}`}
              onClick={() => setShowDone((v) => !v)}
              title={showDone ? "Скрыть закрытые задачи" : "Показать закрытые задачи"}
              aria-pressed={showDone}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4Z"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                />
                <circle cx="8" cy="8" r="1.8" stroke="currentColor" strokeWidth="1.3" />
              </svg>
              <span>Закрытые</span>
              {doneCount > 0 && <span className="toolbar-count">{doneCount}</span>}
            </button>
          </div>
        </div>

        {syncPanelOpen && (
          <div className="sync-pop" ref={syncPanelRef} role="dialog" aria-label="Синхронизация">
            <div className="sync-pop-head">
              <span>Синхронизация</span>
              <button onClick={() => setSyncPanelOpen(false)} aria-label="Закрыть">
                ×
              </button>
            </div>
            {syncProgress && syncProgress.steps.length > 0 ? (
              <SyncProgressPanel progress={syncProgress} />
            ) : (
              <div className="sync-pop-empty">{status || "Пока не было синхронизации."}</div>
            )}
            <button
              className="btn primary sync-pop-action"
              onClick={sync}
              disabled={busy}
            >
              {busy ? "Синхронизация…" : "Синхронизировать"}
            </button>
          </div>
        )}
      {settingsOpen && (
        <SettingsSheet
          knownBoards={knownBoards}
          onToast={notify}
          onSync={sync}
          onClose={() => {
            setSettingsOpen(false);
            sync();
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <span className="toast-dot" aria-hidden="true" />
          {toast}
        </div>
      )}
    </div>
  );
}
