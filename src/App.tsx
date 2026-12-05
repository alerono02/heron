import { useCallback, useEffect, useMemo, useState } from "react";
import { type BoardInfo, type DigestItem, type ProjectConfig, type TaskRow, boardsGet, getDigest, getSettings, listTasks, reviewTasks, syncNow } from "./api";
import DetailPane from "./ui/DetailPane";
import Digest from "./ui/Digest";
import { BoardView, MatrixView } from "./ui/views";
import ListPane, { projectColor } from "./ui/ListPane";
import Mark from "./ui/Mark";
import SettingsSheet from "./ui/SettingsSheet";
import "./ui/styles/tokens.css";
import "./ui/styles/shell.css";
import "./ui/styles/panes.css";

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
  const [boards, setBoards] = useState<BoardInfo[]>([]);
  const [board, setBoard] = useState<string | null>(null);
  const [review, setReview] = useState<TaskRow[]>([]);
  const [showReview, setShowReview] = useState(false);
  const [projectMeta, setProjectMeta] = useState<Record<string, ProjectConfig>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState("Загрузка…");
  const [onlyMine, setOnlyMine] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [project, setProject] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    const list = await listTasks({
      mine_only: onlyMine,
      project,
      board,
      query: null,
    });
    setRows(list);
    setStatus(`${list.length} задач`);
    getDigest(onlyMine).then(setDigest).catch(() => setDigest([]));
    const projectIds = [...new Set(list.map((r) => r.project_id))];
    Promise.all(projectIds.map((id) => boardsGet(id, onlyMine).catch(() => []))).then((all) =>
      setBoards(all.flat()),
    );
    reviewTasks().then(setReview).catch(() => setReview([]));
    getSettings()
      .then((s) => setProjectMeta(Object.fromEntries(s.projects.map((p) => [p.id, p]))))
      .catch(() => {});
    setSelected((cur) => cur ?? list[0]?.id ?? null);
    // base URL проектов для ссылок «Открыть в Jira»
    list.forEach((r) => { if (r.project_id) (window as any).__heronProjects = (window as any).__heronProjects || {}; });
  }, [onlyMine, project, board]);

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
      setStatus(String(e));
      notify(String(e));
    } finally {
      setBusy(false);
    }
  }, [load]);

  useEffect(() => {
    load().catch((e) => setStatus(String(e)));
  }, [load]);

  const projectList = useMemo(() => Object.values(projectMeta), [projectMeta]);

  const projects = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((r) => {
      const key = r.jira_project || r.project_id;
      map.set(key, (map.get(key) ?? 0) + 1);
    });
    return [...map.entries()];
  }, [rows]);

  return (
    <div className={`app mode-${mode} ${collapsed ? "collapsed" : ""}`}>
      <aside className={`pane sidebar ${collapsed ? "is-collapsed" : ""}`}>
        <div className="side-top" data-tauri-drag-region>
          {!collapsed && (
            <button
              className="icon-btn"
              aria-label="Скрыть панель"
              onClick={() => setCollapsed(true)}
            >
              <PanelIcon side="left" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="rail">
            <button
              className="icon-btn"
              aria-label="Показать панель"
              onClick={() => setCollapsed(false)}
            >
              <PanelIcon side="right" />
            </button>
          </div>
        )}

        <div className="brand" data-tauri-drag-region>
          <Mark size={22} />
          {!collapsed && <span>Heron</span>}
        </div>

        <button className="primary-action" onClick={sync} disabled={busy} title="Синхронизировать">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M13 8a5 5 0 1 1-1.6-3.7M13 2.6V5.2h-2.6"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {!collapsed && <span>{busy ? "Синхронизация…" : "Синхронизировать"}</span>}
        </button>

        <nav className="side-nav">
          <button
            className={`nav-item toggle ${onlyMine ? "on" : ""}`}
            onClick={() => setOnlyMine((v) => !v)}
            title="Только мои задачи"
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M2.5 5.2l1.8 1.8L8 3.4M2.5 11.2l1.8 1.8L8 9.4M9.6 6h4M9.6 12h4"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {!collapsed && <span>Только мои</span>}
          </button>
        </nav>

        {!collapsed && (
          <div className="side-section">
            <div className="side-head">Проекты</div>
            <button className={`nav-item ${project === null ? "on" : ""}`} onClick={() => setProject(null)}>
              <span className="dot" />
              <span>Все</span>
              <span className="count">{rows.length}</span>
            </button>
            {projects.map(([id, count]) => (
              <div key={id}>
                <button
                  className={`nav-item ${project === id ? "on" : ""}`}
                  onClick={() => {
                    setProject(id);
                    setBoard(null);
                    setShowReview(false);
                  }}
                >
                  <span className="dot" style={{ background: projectColor(id, projectList) }} />
                  <span>{id}</span>
                  <span className="count">{count}</span>
                </button>
                {boards
                  .filter((b) => (b.jira_project ?? b.id.split("-")[0]) === id)
                  .map((b) => (
                    <button
                      key={b.id}
                      className={`nav-item sub ${board === b.id ? "on" : ""}`}
                      onClick={() => setBoard(b.id)}
                    >
                      <span className="dot" style={{ background: b.color ?? "var(--t4)" }} />
                      <span>{b.name}</span>
                      <span className="count">{b.count}</span>
                    </button>
                  ))}
              </div>
            ))}
            {review.length > 0 && (
              <button
                className={`nav-item ${showReview ? "on" : ""}`}
                onClick={() => {
                  setShowReview(true);
                  setProject(null);
                  setBoard(null);
                }}
              >
                <span className="dot" />
                <span>Ревью</span>
                <span className="count">{review.length}</span>
              </button>
            )}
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
          {!collapsed && <div className="sync-status">{status}</div>}
        </div>
      </aside>

      <section className="pane">
        <div className="pane-head">
          <span>Задачи</span>
          <div className="seg">
            {(["list", "board", "matrix"] as const).map((m) => (
              <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
                {m === "list" ? "Список" : m === "board" ? "Доска" : "Матрица"}
              </button>
            ))}
          </div>
          <span className="pane-sub">{status}</span>
        </div>
        <div className="list-wrap">
          {mode === "list" && (
            <>
              <Digest items={digest} onSelect={setSelected} projects={projectList} />
              <ListPane
                rows={showReview ? review : rows}
                selected={selected}
                onSelect={setSelected}
                projects={projectList}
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
              boards={boards}
            />
          )}
        </div>
      </section>

      <section className="pane">
        <div className="pane-head">Задача</div>
        <DetailPane
          taskId={selected}
          projects={projectList}
          baseUrl={selected ? projectMeta[selected.split(":")[0]]?.base_url ?? "" : ""}
        />
      </section>

      {settingsOpen && (
        <SettingsSheet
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
