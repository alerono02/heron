import { useEffect, useState } from "react";
import {
  type AuthMode,
  type ProjectConfig,
  type Settings,
  type SyncProgress,
  clearGitlabToken,
  clearToken,
  getSettings,
  getSyncProgress,
  gitlabTokenPresent,
  saveSettings,
  setGitlabToken,
  setToken,
  testConnection,
  tokenPresent,
} from "../api";

const COLORS = ["#6fc2bd", "#7c9cff", "#c39bf0", "#e08cb0", "#6fd39a", "#8fa3b8", "#b8b8c4"];

const blank = (): ProjectConfig => ({
  id: "",
  name: "",
  base_url: "https://",
  auth: "cloud",
  email: "",
  jql: "",
  project_key: "",
  repos: [],
  boards: [],
  color: null,
});

type Tab = "projects" | "repos" | "appearance" | "ai" | "notify";

const TABS: { id: Tab; name: string }[] = [
  { id: "projects", name: "Проекты и доски" },
  { id: "repos", name: "Репозитории" },
  { id: "appearance", name: "Интерфейс" },
  { id: "ai", name: "ИИ" },
  { id: "notify", name: "Уведомления" },
];

const hostOf = (url: string) => {
  const bare = url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return bare || "не задан";
};

const authLabel = (a: AuthMode) => (a === "cloud" ? "Cloud · email + токен" : "Data Center · PAT");

const badge = (p: ProjectConfig) => (p.id || p.name || "?").slice(0, 1).toUpperCase();

type Notify = {
  interval: string;
  aggregation: string;
  level: string;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
  skipOpened: boolean;
};

const NOTIFY_DEFAULT: Notify = {
  interval: "5",
  aggregation: "5",
  level: "Баннер",
  quiet: true,
  quietFrom: "22:00",
  quietTo: "08:00",
  skipOpened: true,
};

type Ai = { endpoint: string; model: string; key: string };
type Perms = { readFiles: boolean; sendDiff: boolean; askBefore: boolean };

function StepIcon({ status }: { status: string }) {
  if (status === "running") return <span className="sync-spinner" aria-hidden="true" />;
  if (status === "done") {
    return (
      <svg className="sync-step-icon done" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="m4.6 8.2 2.2 2.2 4.5-4.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === "failed") {
    return (
      <svg className="sync-step-icon failed" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="m5.5 5.5 5 5m0-5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="sync-step-icon queued" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

const AI_DEFAULT: Ai = { endpoint: "", model: "", key: "" };
const PERMS_DEFAULT: Perms = { readFiles: true, sendDiff: true, askBefore: true };

export default function SettingsSheet({
  onClose,
  onSync,
  onToast,
  knownBoards = {},
}: {
  onClose: () => void;
  onSync?: () => void;
  onToast?: (text: string) => void;
  /** Ключи проектов Jira по компаниям (id подключения → ключи). */
  knownBoards?: Record<string, string[]>;
}) {
  const [tab, setTab] = useState<Tab>("projects");
  const [settings, setSettings] = useState<Settings>({ projects: [] });
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [gitlabTokens, setGitlabTokens] = useState<Record<string, string>>({});
  const [gitlabPresent, setGitlabPresent] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [check, setCheck] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [ai, setAi] = useState<Ai>(AI_DEFAULT);
  const [perms, setPerms] = useState<Perms>(PERMS_DEFAULT);
  const [notify, setNotify] = useState<Notify>(NOTIFY_DEFAULT);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [fontScale, setFontScale] = useState(() => {
    try {
      return Number(localStorage.getItem("heron.fontScale")) || 1;
    } catch {
      return 1;
    }
  });
  const [openStep, setOpenStep] = useState<string | null>(null);

  useEffect(() => {
    getSettings()
      .then((s) => {
        setSettings(s);
        setOpen(s.projects[0] ? { [s.projects[0].id]: false } : {});
      })
      .catch((e) => setError(String(e)));
    try {
      const rawAi = localStorage.getItem("heron.ai");
      if (rawAi) setAi({ ...AI_DEFAULT, ...JSON.parse(rawAi) });
      const rawPerms = localStorage.getItem("heron.aiPerms");
      if (rawPerms) setPerms({ ...PERMS_DEFAULT, ...JSON.parse(rawPerms) });
      const rawNotify = localStorage.getItem("heron.notify");
      if (rawNotify) setNotify({ ...NOTIFY_DEFAULT, ...JSON.parse(rawNotify) });
    } catch {
      /* мусор в localStorage — берём значения по умолчанию */
    }
  }, []);

  useEffect(() => {
    settings.projects.forEach((p) => {
      if (!p.id) return;
      tokenPresent(p.id)
        .then((ok) => setPresent((prev) => ({ ...prev, [p.id]: ok })))
        .catch(() => {});
      gitlabTokenPresent(p.id)
        .then((ok) => setGitlabPresent((prev) => ({ ...prev, [p.id]: ok })))
        .catch(() => {});
    });
  }, [settings.projects]);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const tick = async () => {
      try {
        const progress = await getSyncProgress();
        if (alive) setSyncProgress(progress);
      } catch {
        /* вне Tauri прогресса нет */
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
    try {
      localStorage.setItem("heron.fontScale", String(fontScale));
      window.dispatchEvent(
        new CustomEvent("heron:font-scale", { detail: fontScale }),
      );
    } catch {
      /* localStorage может быть недоступен */
    }
  }, [fontScale]);

  const update = (i: number, patch: Partial<ProjectConfig>) =>
    setSettings((s) => ({
      ...s,
      projects: s.projects.map((p, k) => (k === i ? { ...p, ...patch } : p)),
    }));

  const repo = (p: ProjectConfig) => p.repos[0] ?? { path: "", integration_branch: "develop" };

  const boardKeys = (p: ProjectConfig) => {
    const all = [
      ...new Set([...(p.subprojects ?? []).map((s) => s.key), ...(knownBoards[p.id] ?? [])]),
    ].filter(Boolean);
    return p.project_key ? all.filter((key) => key === p.project_key) : all;
  };

  const setBoard = (
    i: number,
    key: string,
    patch: { name?: string | null; color?: string | null },
  ) =>
    update(i, {
      subprojects: (settings.projects[i].subprojects ?? []).some((s) => s.key === key)
        ? (settings.projects[i].subprojects ?? []).map((s) =>
            s.key === key ? { ...s, ...patch } : s,
          )
        : [...(settings.projects[i].subprojects ?? []), { key, ...patch }],
    });

  const visibleBoards = (p: ProjectConfig) =>
    p.project_key
      ? p.boards.filter((b) => !b.jira_project || b.jira_project === p.project_key)
      : p.boards;

  const boardName = (p: ProjectConfig) =>
    visibleBoards(p).length
      ? visibleBoards(p).map((b) => b.name).join(" · ")
      : (p.subprojects ?? [])
          .map((s) => s.name || s.key)
          .concat((knownBoards[p.id] ?? []).filter((k) => !(p.subprojects ?? []).some((s) => s.key === k)))
          .join(" · ");

  const submit = async () => {
    setError(null);
    setSaved(false);
    try {
      const slug = (raw: string) =>
        raw
          .toLowerCase()
          .replace(/[^a-zа-я0-9]+/gi, "-")
          .replace(/^-|-$/g, "");
      const filled: Settings = {
        projects: settings.projects.map((p, i) => ({
          ...p,
          id: p.id || slug(p.name) || `company-${i + 1}`,
        })),
      };
      const savedGitlab: Record<string, boolean> = {};
      for (const p of filled.projects) {
        const token = tokens[p.id];
        if (token) await setToken(p.id, token);
        const gitlab = gitlabTokens[p.id];
        if (gitlab) {
          await setGitlabToken(p.id, gitlab);
          savedGitlab[p.id] = true;
        }
      }
      await saveSettings(filled);
      setSettings(filled);
      localStorage.setItem("heron.ai", JSON.stringify(ai));
      localStorage.setItem("heron.aiPerms", JSON.stringify(perms));
      localStorage.setItem("heron.notify", JSON.stringify(notify));
      setTokens({});
      setGitlabTokens({});
      setGitlabPresent((prev) => ({ ...prev, ...savedGitlab }));
      setSaved(true);
      onToast?.("Настройки сохранены");
    } catch (e) {
      setError(String(e));
    }
  };

  const verify = async (p: ProjectConfig) => {
    setCheck((c) => ({ ...c, [p.id]: "Проверяю…" }));
    try {
      await saveSettings(settings);
      if (tokens[p.id]) await setToken(p.id, tokens[p.id]);
      const msg = await testConnection(p.id);
      setCheck((c) => ({ ...c, [p.id]: msg }));
      onToast?.(msg);
      setPresent((prev) => ({ ...prev, [p.id]: true }));
    } catch (e) {
      setCheck((c) => ({ ...c, [p.id]: String(e) }));
    }
  };

  const clearGitlab = async (p: ProjectConfig) => {
    try {
      await clearGitlabToken(p.id);
      setGitlabPresent((prev) => ({ ...prev, [p.id]: false }));
      setGitlabTokens((prev) => ({ ...prev, [p.id]: "" }));
      onToast?.("Токен GitLab удалён");
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Настройки" onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <div className="sheet-title">Настройки</div>
          <button className="sheet-x" onClick={onClose} aria-label="Закрыть настройки">
            ✕
          </button>
        </header>

        <div className="sheet-body">
          <nav className="sheet-nav" aria-label="Разделы настроек">
            {TABS.map((t) => (
              <button
                key={t.id}
                className={tab === t.id ? "on" : ""}
                aria-current={tab === t.id ? "true" : undefined}
                onClick={() => setTab(t.id)}
              >
                {t.name}
              </button>
            ))}
          </nav>

          <div className="sheet-content">
            {tab === "projects" && (
              <>
                <div className="set-h">Проекты</div>
                {settings.projects.map((p, i) => (
                  <div className="card" key={`${p.id}-${i}`}>
                    <div className="card-top">
                      <span
                        className="av"
                        style={
                          p.color
                            ? { color: p.color, borderColor: `${p.color}66` }
                            : undefined
                        }
                      >
                        {badge(p)}
                      </span>
                      <span className="nm">{p.name || "Без названия"}</span>
                      <span className="swlabel">цвет</span>
                    </div>

                    <div className="swatches">
                      {COLORS.map((c) => (
                        <button
                          key={c}
                          className={`sw${p.color === c ? " on" : ""}`}
                          style={{ background: c }}
                          aria-label={`Цвет проекта ${p.name || p.id}: ${c}`}
                          aria-pressed={p.color === c}
                          onClick={() => {
                            update(i, { color: c });
                            onToast?.(`Цвет ${p.name || p.id} → ${c}`);
                          }}
                        />
                      ))}
                    </div>

                    <div className="meta">
                      <span>
                        <span className="k">Код</span>{" "}
                        <span className="mono">{p.project_key || "—"}</span>
                      </span>
                      <span>
                        <span className="k">Jira</span> {hostOf(p.base_url)}
                      </span>
                      <span>
                        <span className="k">Авторизация</span> {authLabel(p.auth)}
                      </span>
                      <span>
                        <span className="k">Фильтр</span> <span className="mono">{p.jql || "—"}</span>
                      </span>
                    </div>
                    <div className="meta">
                      <span>
                        <span className="k">Доски</span> {boardName(p) || "ещё не найдены"}
                      </span>
                      <span>
                        <span className="k">Токен Jira</span>{" "}
                        {present[p.id] ? <span className="ok">в Keychain</span> : "нет"}
                      </span>
                    </div>

                    <div className="card-actions">
                      <button
                        className="btn"
                        onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}
                        aria-expanded={!!open[p.id]}
                      >
                        {open[p.id] ? "Свернуть" : "Изменить"}
                      </button>
                      <button className="btn" onClick={() => verify(p)}>
                        Проверить подключение
                      </button>
                    </div>

                    {open[p.id] && (
                      <div className="card-edit">
                        <div className="row-line">
                          <span className="lbl">Название</span>
                          <input
                            aria-label="Название проекта"
                            value={p.name}
                            onChange={(e) => update(i, { name: e.target.value })}
                            placeholder="Плавно"
                          />
                        </div>
                        <div className="row-line">
                          <span className="lbl">Код проекта</span>
                          <input
                            aria-label="Код проекта Jira"
                            value={p.project_key ?? ""}
                            onChange={(e) =>
                              update(i, { project_key: e.target.value.toUpperCase() })
                            }
                            placeholder="PLAVNO"
                            spellCheck={false}
                          />
                        </div>
                        <div className="set-note tight">
                          Укажи код — синхронизируются только задачи этого проекта Jira (например,
                          PLAVNO). Оставь пустым — выборка пойдёт по доскам и JQL ниже.
                        </div>
                        <div className="row-line">
                          <span className="lbl">Адрес Jira</span>
                          <input
                            aria-label="Адрес Jira"
                            value={p.base_url}
                            onChange={(e) => {
                              const url = e.target.value;
                              const looksCloud = url.includes("atlassian.net");
                              update(i, {
                                base_url: url,
                                auth: url.startsWith("https://") && !looksCloud ? "dc" : p.auth,
                              });
                            }}
                            placeholder="https://jira.company.dev"
                          />
                        </div>
                        <div className="row-line">
                          <span className="lbl">Авторизация</span>
                          <select
                            aria-label="Авторизация"
                            value={p.auth}
                            onChange={(e) => update(i, { auth: e.target.value as AuthMode })}
                          >
                            <option value="cloud">Jira Cloud · email + API-токен</option>
                            <option value="dc">Data Center · PAT</option>
                          </select>
                        </div>
                        {p.auth === "cloud" && (
                          <div className="row-line">
                            <span className="lbl">Email</span>
                            <input
                              aria-label="Email"
                              value={p.email ?? ""}
                              onChange={(e) => update(i, { email: e.target.value })}
                              placeholder="me@example.com"
                            />
                          </div>
                        )}
                        <div className="row-line">
                          <span className="lbl">Фильтр (JQL)</span>
                          <input
                            aria-label="Фильтр JQL"
                            value={p.jql}
                            onChange={(e) => update(i, { jql: e.target.value })}
                            placeholder="пусто — все задачи проектов досок"
                            spellCheck={false}
                          />
                        </div>
                        <div className="set-note tight">
                          Если код проекта не задан, пустой фильтр означает «все задачи проектов
                          досок». Свой JQL сужает выборку, например
                          <span className="mono"> assignee = currentUser()</span>.
                        </div>
                        <div className="row-line">
                          <span className="lbl">Токен</span>
                          <input
                            aria-label="Токен Jira"
                            type="password"
                            value={tokens[p.id] ?? ""}
                            onChange={(e) => setTokens((t) => ({ ...t, [p.id]: e.target.value }))}
                            placeholder={present[p.id] ? "•••••••• (оставь пустым)" : "вставь токен"}
                          />
                        </div>

                        <div className="set-h sub">Доски</div>
                        {boardKeys(p).length === 0 && (
                          <div className="set-note tight">
                            Доски появятся после первой синхронизации — это проекты Jira, которые
                            встречаются в задачах.
                          </div>
                        )}
                        {boardKeys(p).map((key) => {
                          const sub = (p.subprojects ?? []).find((s) => s.key === key);
                          return (
                            <div className="sub-row" key={key}>
                              <span className="mono sub-key">{key}</span>
                              <input
                                aria-label={`Название доски ${key}`}
                                value={sub?.name ?? ""}
                                placeholder={key}
                                onChange={(e) => setBoard(i, key, { name: e.target.value || null })}
                              />
                              <span className="sub-swatches">
                                {COLORS.map((c) => (
                                  <button
                                    key={c}
                                    className={`sw small${sub?.color === c ? " on" : ""}`}
                                    style={{ background: c }}
                                    aria-label={`Цвет доски ${key}: ${c}`}
                                    aria-pressed={sub?.color === c}
                                    onClick={() => {
                                      setBoard(i, key, { color: c });
                                      onToast?.(`Цвет ${key} → ${c}`);
                                    }}
                                  />
                                ))}
                              </span>
                            </div>
                          );
                        })}

                        {present[p.id] && (
                          <button
                            className="btn ghost danger"
                            onClick={async () => {
                              await clearToken(p.id);
                              setPresent((prev) => ({ ...prev, [p.id]: false }));
                            }}
                          >
                            Удалить токен
                          </button>
                        )}
                        <button
                          className="btn ghost danger"
                          onClick={() =>
                            setSettings((s) => ({
                              ...s,
                              projects: s.projects.filter((_, k) => k !== i),
                            }))
                          }
                        >
                          Удалить проект
                        </button>
                      </div>
                    )}

                    {check[p.id] && (
                      <div className={check[p.id].startsWith("Подключено") ? "ok" : "err"}>
                        {check[p.id]}
                      </div>
                    )}
                  </div>
                ))}

                <button
                  className="addbtn"
                  onClick={() => setSettings((s) => ({ ...s, projects: [...s.projects, blank()] }))}
                >
                  Добавить проект
                </button>

                <div className="set-h">Синхронизация</div>
                <div className="row-line">
                  <span className="lbl">Обновить</span>
                  <span className="meta-quiet">тянет задачи из Jira и коммиты из git</span>
                  <button className="btn" onClick={onSync} disabled={!onSync}>
                    Обновить сейчас
                  </button>
                </div>

                {syncProgress && syncProgress.steps.length > 0 && (
                    <div
                      className={`sync-live${
                        !syncProgress.running &&
                        (syncProgress.stage === "Ошибка" ||
                          syncProgress.stage === "Готово с ошибкой")
                          ? " is-error"
                          : ""
                      }`}
                      role="status"
                      aria-live="polite"
                    >
                      <div className="sync-live-top">
                        <b>{syncProgress.stage}</b>
                        <span>{syncProgress.detail}</span>
                      </div>
                      {syncProgress.total > 0 && (
                        <div className="sync-live-bar">
                          <i
                            style={{
                              width: `${Math.min(
                                100,
                                (syncProgress.done / syncProgress.total) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                      {(syncProgress.steps ?? []).length > 0 && (
                        <ul className="sync-steps">
                          {syncProgress.steps.map((step) => {
                            const logs = step.logs ?? [];
                            const open = openStep === step.id;
                            return (
                              <li className={`sync-step ${step.status}`} key={step.id}>
                                <button
                                  type="button"
                                  className="sync-step-head"
                                  disabled={logs.length === 0}
                                  aria-expanded={open}
                                  onClick={() => setOpenStep(open ? null : step.id)}
                                >
                                  <StepIcon status={step.status} />
                                  <span className="sync-step-label">{step.label}</span>
                                  {logs.length > 0 && (
                                    <svg
                                      className={`sync-step-chevron${open ? " open" : ""}`}
                                      width="10"
                                      height="10"
                                      viewBox="0 0 10 10"
                                      aria-hidden="true"
                                    >
                                      <path
                                        d="m3 2 3 3-3 3"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="1.2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                      />
                                    </svg>
                                  )}
                                </button>
                                {open && logs.length > 0 && (
                                  <ul className="sync-logs">
                                    {logs.map((line, index) => (
                                      <li key={`${step.id}-${index}`}>{line}</li>
                                    ))}
                                  </ul>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}

                <div className="set-note">
                  Цвет проекта красит ключ задачи в списке, дайджесте и шапке. Задачи приходят из Jira
                  по JQL подключения; подпроекты (PLAVNO, OIL, PH) приложение находит само.
                </div>
              </>
            )}

            {tab === "repos" && (
              <>
                <div className="set-h">Репозитории</div>
                {settings.projects.map((p, i) => (
                  <details className="card repo-card" key={`r-${p.id}-${i}`}>
                    <summary className="repo-summary">
                      <div className="card-top">
                        <span className="nm mono">{repo(p).path || "путь не задан"}</span>
                        <span className="swlabel">{p.name || p.id}</span>
                      </div>
                      <div className="meta">
                        <span>
                          <span className="k">Хост MR</span>{" "}
                          <span className="mono">
                            {p.mr_base_url ? hostOf(p.mr_base_url) : "не задан"}
                          </span>
                        </span>
                        <span>
                          <span className="k">Интеграционная ветка</span>{" "}
                          <span className="mono">{repo(p).integration_branch || "—"}</span>
                        </span>
                        <span>
                          <span className="k">GitLab-токен</span>{" "}
                          {gitlabPresent[p.id] ? <span className="ok">есть</span> : "нет"}
                        </span>
                      </div>
                    </summary>
                    <div className="card-edit">
                      <div className="row-line">
                        <span className="lbl">Путь к репо или папке</span>
                        <input
                          aria-label={`Путь к репозиторию или папке с клонами ${p.name || p.id}`}
                          value={repo(p).path}
                          onChange={(e) => update(i, { repos: [{ ...repo(p), path: e.target.value }] })}
                          placeholder="/Users/me/Code/plvn"
                          spellCheck={false}
                        />
                      </div>
                      <div className="row-hint">
                        Можно указать один клон или папку с клонами — обойдём все git-репозитории
                        внутри.
                      </div>
                      <div className="row-line">
                        <span className="lbl">Интеграционная ветка</span>
                        <input
                          aria-label={`Интеграционная ветка ${p.name || p.id}`}
                          value={repo(p).integration_branch}
                          onChange={(e) =>
                            update(i, {
                              repos: [{ ...repo(p), integration_branch: e.target.value }],
                            })
                          }
                          placeholder="develop"
                          spellCheck={false}
                        />
                      </div>
                      <div className="row-line">
                        <span className="lbl">База GitLab</span>
                        <input
                          aria-label={`База GitLab ${p.name || p.id}`}
                          value={p.mr_base_url ?? ""}
                          onChange={(e) => update(i, { mr_base_url: e.target.value || null })}
                          placeholder="https://git.company.dev"
                          spellCheck={false}
                        />
                      </div>
                      <div className="row-line">
                        <span className="lbl">GitLab-токен</span>
                        <input
                          aria-label={`GitLab-токен ${p.name || p.id}`}
                          type="password"
                          autoComplete="off"
                          value={gitlabTokens[p.id] ?? ""}
                          onChange={(e) =>
                            setGitlabTokens((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder={gitlabPresent[p.id] ? "сохранён, введи новый" : "glpat-…"}
                          spellCheck={false}
                        />
                        {gitlabPresent[p.id] && (
                          <button className="btn" onClick={() => clearGitlab(p)}>
                            Очистить
                          </button>
                        )}
                      </div>
                    </div>
                  </details>
                ))}
                <div className="set-note">
                  Приложение только читает: ветки, коммиты, дифф. Интеграционная ветка задаёт, какие MR
                  попадают в ревью. Токен GitLab хранится в Keychain и нужен для поиска MR.
                </div>
              </>
            )}

            {tab === "appearance" && (
              <>
                <div className="set-h">Интерфейс</div>
                <div className="row-line">
                  <span className="lbl">Размер шрифта</span>
                  <select
                    aria-label="Размер шрифта"
                    value={fontScale}
                    onChange={(e) => setFontScale(Number(e.target.value))}
                  >
                    <option value="0.9">90%</option>
                    <option value="1">100%</option>
                    <option value="1.1">110%</option>
                    <option value="1.2">120%</option>
                    <option value="1.3">130%</option>
                    <option value="1.4">140%</option>
                  </select>
                </div>
                <div className="set-note">
                  Масштабируется только текст: заголовки, описания, комментарии, списки и настройки.
                  Ширина панелей и сетка интерфейса не меняются.
                </div>
              </>
            )}

            {tab === "ai" && (
              <>
                <div className="set-h">Модель</div>
                <div className="row-line">
                  <span className="lbl">Endpoint</span>
                  <input
                    aria-label="Endpoint"
                    value={ai.endpoint}
                    onChange={(e) => setAi({ ...ai, endpoint: e.target.value })}
                    placeholder="https://api.deepseek.com/v1"
                    spellCheck={false}
                  />
                </div>
                <div className="row-line">
                  <span className="lbl">Модель</span>
                  <input
                    aria-label="Модель"
                    value={ai.model}
                    onChange={(e) => setAi({ ...ai, model: e.target.value })}
                    placeholder="deepseek-chat"
                    spellCheck={false}
                  />
                </div>
                <div className="row-line">
                  <span className="lbl">Ключ</span>
                  <input
                    aria-label="Ключ"
                    type="password"
                    autoComplete="off"
                    value={ai.key}
                    onChange={(e) => setAi({ ...ai, key: e.target.value })}
                    placeholder="sk-…"
                  />
                  <button className="btn" disabled title="Ассистент ещё не подключён">
                    Проверить
                  </button>
                </div>

                <div className="set-h">Что можно ассистенту</div>
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={perms.readFiles}
                    onChange={(e) => setPerms({ ...perms, readFiles: e.target.checked })}
                  />
                  Читать файлы кода по запросу
                </label>
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={perms.sendDiff}
                    onChange={(e) => setPerms({ ...perms, sendDiff: e.target.checked })}
                  />
                  Отправлять дифф MR в модель при ревью
                </label>
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={perms.askBefore}
                    onChange={(e) => setPerms({ ...perms, askBefore: e.target.checked })}
                  />
                  Спрашивать подтверждение перед сменой статуса
                </label>

                <div className="set-note">
                  Ассистент появится следующим шагом: поля сохраняются, но запросов в модель пока нет.
                  Ключ будет храниться в Keychain, в базу не попадёт.
                </div>
              </>
            )}

            {tab === "notify" && (
              <>
                <div className="set-h">Опрос</div>
                <div className="row-line">
                  <span className="lbl">Jira и git</span>
                  <select
                    aria-label="Интервал опроса"
                    value={notify.interval}
                    onChange={(e) => setNotify({ ...notify, interval: e.target.value })}
                  >
                    <option value="2">каждые 2 минуты</option>
                    <option value="5">каждые 5 минут</option>
                    <option value="15">каждые 15 минут</option>
                  </select>
                </div>
                <div className="row-line">
                  <span className="lbl">Окно агрегации</span>
                  <select
                    aria-label="Окно агрегации"
                    value={notify.aggregation}
                    onChange={(e) => setNotify({ ...notify, aggregation: e.target.value })}
                  >
                    <option value="5">5 минут</option>
                    <option value="15">15 минут</option>
                  </select>
                </div>

                <div className="set-h">Когда беспокоить</div>
                <div className="row-line">
                  <span className="lbl">Уровень</span>
                  <select
                    aria-label="Уровень уведомлений"
                    value={notify.level}
                    onChange={(e) => setNotify({ ...notify, level: e.target.value })}
                  >
                    <option>Баннер</option>
                    <option>Только бейдж</option>
                    <option>Со звуком</option>
                  </select>
                </div>
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={notify.quiet}
                    onChange={(e) => setNotify({ ...notify, quiet: e.target.checked })}
                  />
                  Тихие часы
                </label>
                {notify.quiet && (
                  <div className="row-line">
                    <span className="lbl">С</span>
                    <input
                      aria-label="Тихие часы с"
                      value={notify.quietFrom}
                      onChange={(e) => setNotify({ ...notify, quietFrom: e.target.value })}
                      placeholder="22:00"
                    />
                    <span className="lbl tight">До</span>
                    <input
                      aria-label="Тихие часы до"
                      value={notify.quietTo}
                      onChange={(e) => setNotify({ ...notify, quietTo: e.target.value })}
                      placeholder="08:00"
                    />
                  </div>
                )}
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={notify.skipOpened}
                    onChange={(e) => setNotify({ ...notify, skipOpened: e.target.checked })}
                  />
                  Не уведомлять о том, что я уже открыл
                </label>

                <div className="set-note">
                  Уведомления включатся вместе с поповером в менюбаре: пока приложение только
                  показывает список. Первый запуск тихий — всё, что есть, это база, а не изменения.
                </div>
              </>
            )}
          </div>
        </div>

        <footer className="sheet-foot">
          {error && <span className="err">{error}</span>}
          {saved && !error && <span className="ok">Сохранено</span>}
          <button className="primary" onClick={submit}>
            Сохранить
          </button>
        </footer>
      </div>
    </div>
  );
}
