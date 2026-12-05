import { useCallback, useEffect, useState } from "react";
import { type TaskRow, listTasks, syncNow } from "./api";
import DetailPane from "./ui/DetailPane";
import Mark from "./ui/Mark";
import ListPane from "./ui/ListPane";
import SettingsSheet from "./ui/SettingsSheet";
import "./ui/styles/tokens.css";
import "./ui/styles/shell.css";

export default function App() {
  const [rows, setRows] = useState<TaskRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState("Загрузка…");
  const [onlyMine, setOnlyMine] = useState(true);

  const load = useCallback(async () => {
    const list = await listTasks({
      mine_only: onlyMine,
      project: null,
      board: null,
      query: null,
    });
    setRows(list);
    setStatus(`${list.length} задач`);
  }, [onlyMine]);

  const sync = useCallback(async () => {
    setStatus("Синхронизация…");
    try {
      const reports = await syncNow();
      const failed = reports.filter((r) => r.error);
      setStatus(
        failed.length
          ? `Ошибка: ${failed[0].project_id} — ${failed[0].error}`
          : `Синхронизировано: ${reports.reduce((n, r) => n + r.updated, 0)}`,
      );
      await load();
    } catch (e) {
      setStatus(String(e));
    }
  }, [load]);

  useEffect(() => {
    load().catch((e) => setStatus(String(e)));
  }, [load]);

  return (
    <div className="app">
      <aside className="pane sidebar">
        <div className="pane-head brand" data-tauri-drag-region>
          <Mark size={22} />
          <span>Heron</span>
        </div>
        <div className="pane-body">
          <button className={`scope ${onlyMine ? "on" : ""}`} onClick={() => setOnlyMine(!onlyMine)}>
            {onlyMine ? "✓ Только мои" : "Все задачи"}
          </button>
          <div className="sync-status">{status}</div>
        </div>
        <button className="pane-foot" onClick={() => setSettingsOpen(true)}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.2" />
            <path
              d="M7 1.2v1.6M7 11.2v1.6M1.2 7h1.6M11.2 7h1.6M2.9 2.9l1.1 1.1M10 10l1.1 1.1M11.1 2.9 10 4M4 10l-1.1 1.1"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
          Настройки
        </button>
      </aside>

      <section className="pane">
        <div className="pane-head">
          <span>Задачи</span>
          <button className="sync-btn" onClick={sync}>
            Синхронизировать
          </button>
        </div>
        <ListPane rows={rows} selected={selected} onSelect={setSelected} />
      </section>

      <section className="pane">
        <div className="pane-head">Задача</div>
        <DetailPane taskId={selected} />
      </section>

      {settingsOpen && (
        <SettingsSheet
          onClose={() => {
            setSettingsOpen(false);
            sync();
          }}
        />
      )}
    </div>
  );
}
