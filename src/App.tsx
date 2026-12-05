import { useCallback, useEffect, useState } from "react";
import { type TaskRow, listTasks, syncNow } from "./api";
import DetailPane from "./ui/DetailPane";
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
        <div className="pane-head">Heron</div>
        <div className="pane-body">
          <button className={`scope ${onlyMine ? "on" : ""}`} onClick={() => setOnlyMine(!onlyMine)}>
            {onlyMine ? "✓ Только мои" : "Все задачи"}
          </button>
          <div className="sync-status">{status}</div>
        </div>
        <button className="pane-foot" onClick={() => setSettingsOpen(true)}>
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
