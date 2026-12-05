import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { type DigestItem, type ProjectConfig, type TaskRow, getDigest, getSettings, listTasks, syncNow } from "../api";
import { weekdayDate } from "./ListHeader";
import { relativeAge } from "./code-links";
import { jiraColor } from "./ListPane";

export default function Popover() {
  const [items, setItems] = useState<DigestItem[]>([]);
  const [rows, setRows] = useState<TaskRow[]>([]);
  const [projects, setProjects] = useState<ProjectConfig[]>([]);
  const [status, setStatus] = useState("Загрузка…");

  useEffect(() => {
    let alive = true;
    Promise.all([
      getDigest(true),
      listTasks({
        mine_only: true,
        project: null,
        jira_project: null,
        board: null,
        query: null,
        include_done: false,
      }),
      getSettings().catch(() => ({ projects: [] })),
    ])
      .then(([digest, tasks, settings]) => {
        if (!alive) return;
        setItems(digest);
        setRows(tasks);
        setProjects(settings.projects);
        setStatus(digest.length ? "" : "Всё спокойно");
      })
      .catch((e) => {
        if (alive) setStatus(String(e));
      });
    return () => {
      alive = false;
    };
  }, []);

  const hide = () => getCurrentWindow().hide().catch(() => {});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const openMain = async () => {
    await invoke("open_main_window").catch(() => {});
    hide();
  };

  const openTask = async (taskId: string) => {
    try {
      localStorage.setItem("heron.openTask", taskId);
    } catch {
      /* localStorage может быть недоступен — окно всё равно откроем */
    }
    await openMain();
  };

  return (
    <div className="popover" role="dialog" aria-label="Что на мне">
      <div className="popover-head">
        <div>
          <div className="popover-title">Что на мне</div>
          <div className="popover-sub">{weekdayDate(new Date())}</div>
        </div>
        <button onClick={hide} aria-label="Закрыть">
          ×
        </button>
      </div>

      {items.length > 0 && (
        <div className="popover-dg">
          {items.map((i) => (
            <button
              className="popover-row"
              key={`${i.task_id}:${i.kind}`}
              onClick={() => openTask(i.task_id)}
            >
              <span className={`digest-dot d-${i.kind}`} aria-hidden="true" />
              <span
                className="digest-key"
                style={{ color: jiraColor(i.key.split("-")[0], projects) }}
              >
                {i.key}
              </span>
              <span className="digest-text">{i.text}</span>
            </button>
          ))}
        </div>
      )}

      {rows.length > 0 && (
        <div className="popover-list">
          {rows.slice(0, 6).map((row) => (
            <button className="prow" key={row.id} onClick={() => openTask(row.id)}>
              <span
                className="mono"
                style={{ color: jiraColor(row.jira_project || row.project_id, projects) }}
              >
                {row.key}
              </span>
              <span className="prow-title">{row.title}</span>
              <span className="prow-age">{relativeAge(row.updated)}</span>
            </button>
          ))}
        </div>
      )}

      {status && <div className="popover-empty">{status}</div>}

      <div className="popover-foot">
        <button className="primary" onClick={openMain}>
          Открыть окно
        </button>
        <button
          onClick={async () => {
            setStatus("Синхронизация…");
            await syncNow().catch(() => {});
            const [digest, tasks] = await Promise.all([
              getDigest(true).catch(() => []),
              listTasks({
                mine_only: true,
                project: null,
                jira_project: null,
                board: null,
                query: null,
                include_done: false,
              }).catch(() => []),
            ]);
            setItems(digest);
            setRows(tasks);
            setStatus(digest.length ? "" : "Всё спокойно");
          }}
        >
          Обновить
        </button>
      </div>
    </div>
  );
}
