import { useEffect, useState } from "react";
import {
  type AuthMode,
  type ProjectConfig,
  type Settings,
  boardsDiscover,
  clearToken,
  getSettings,
  saveSettings,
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
  jql: "assignee = currentUser()",
  repos: [],
  boards: [],
  color: null,
});

type Tab = "projects" | "repos" | "ai" | "notify";

const TABS: { id: Tab; name: string }[] = [
  { id: "projects", name: "Проекты и доски" },
  { id: "repos", name: "Репозитории" },
  { id: "ai", name: "ИИ" },
  { id: "notify", name: "Уведомления" },
];

const hostOf = (url: string) => {
  const bare = url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return bare || "не задан";
};

const authLabel = (a: AuthMode) => (a === "cloud" ? "Cloud · email + токен" : "Data Center · PAT");

const badge = (p: ProjectConfig) => (p.id || p.name || "?").slice(0, 2).toUpperCase();

type Notify = {
  interval: string;
  level: string;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
};

const NOTIFY_DEFAULT: Notify = {
  interval: "5",
  level: "Баннер",
  quiet: true,
  quietFrom: "22:00",
  quietTo: "08:00",
};

type Ai = { endpoint: string; model: string; key: string };
type Perms = { readFiles: boolean; sendDiff: boolean; askBefore: boolean };

const AI_DEFAULT: Ai = { endpoint: "", model: "", key: "" };
const PERMS_DEFAULT: Perms = { readFiles: true, sendDiff: true, askBefore: true };

export default function SettingsSheet({
  onClose,
  onSync,
  onToast,
}: {
  onClose: () => void;
  onSync?: () => void;
  onToast?: (text: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("projects");
  const [settings, setSettings] = useState<Settings>({ projects: [] });
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [check, setCheck] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [ai, setAi] = useState<Ai>(AI_DEFAULT);
  const [perms, setPerms] = useState<Perms>(PERMS_DEFAULT);
  const [notify, setNotify] = useState<Notify>(NOTIFY_DEFAULT);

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
    });
  }, [settings.projects]);

  const update = (i: number, patch: Partial<ProjectConfig>) =>
    setSettings((s) => ({
      ...s,
      projects: s.projects.map((p, k) => (k === i ? { ...p, ...patch } : p)),
    }));

  const repo = (p: ProjectConfig) => p.repos[0] ?? { path: "", integration_branch: "develop" };

  const submit = async () => {
    setError(null);
    setSaved(false);
    try {
      for (const p of settings.projects) {
        const token = tokens[p.id];
        if (token) await setToken(p.id, token);
      }
      await saveSettings(settings);
      localStorage.setItem("heron.ai", JSON.stringify(ai));
      localStorage.setItem("heron.aiPerms", JSON.stringify(perms));
      localStorage.setItem("heron.notify", JSON.stringify(notify));
      setTokens({});
      setSaved(true);
      onToast?.("Настройки сохранены");
    } catch (e) {
      setError(String(e));
    }
  };

  const discover = async (i: number, p: ProjectConfig) => {
    if (!p.id) {
      onToast?.("Сначала задай ID проекта");
      return;
    }
    setCheck((c) => ({ ...c, [p.id]: "Ищу доски…" }));
    try {
      await saveSettings(settings);
      const found = await boardsDiscover(p.id);
      const slug = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^a-zа-я0-9]+/gi, "-")
          .replace(/^-|-$/g, "");
      const next = found.map((b, k) => {
        const id = `${p.id}-${slug(b.name) || b.id}`;
        const prev = p.boards.find((x) => x.jira_board_id === b.id || x.id === id);
        return {
          id: prev?.id ?? id,
          name: b.name,
          jql: b.jql || prev?.jql || p.jql,
          color: prev?.color ?? COLORS[(p.boards.length + k) % COLORS.length],
          jira_board_id: b.id,
        };
      });
      update(i, { boards: next });
      setCheck((c) => ({ ...c, [p.id]: "" }));
      onToast?.(
        next.length ? `Доски: ${next.map((b) => b.name).join(" · ")}` : "В Jira не нашлось досок",
      );
    } catch (e) {
      setCheck((c) => ({ ...c, [p.id]: String(e) }));
      onToast?.(String(e));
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
          <nav className="sheet-nav">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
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
                        <span className="k">Доски</span>{" "}
                        {p.boards.length
                          ? p.boards.map((b) => b.name || "без имени").join(" · ")
                          : "нет"}
                      </span>
                      <span>
                        <span className="k">Токен</span>{" "}
                        {present[p.id] ? <span className="ok">есть</span> : "нет"}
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
                      <button className="btn" onClick={() => discover(i, p)}>
                        Подтянуть доски
                      </button>
                    </div>

                    {open[p.id] && (
                      <div className="card-edit">
                        <div className="row-line">
                          <span className="lbl">Название</span>
                          <input
                            aria-label="Название"
                            value={p.name}
                            onChange={(e) => update(i, { name: e.target.value })}
                            placeholder="PLAVNO"
                          />
                        </div>
                        <div className="row-line">
                          <span className="lbl">ID</span>
                          <input
                            aria-label="ID проекта"
                            value={p.id}
                            onChange={(e) => update(i, { id: e.target.value })}
                            placeholder="plavno"
                          />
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
                          Пустой фильтр — это «все задачи проектов, которые покрыты досками»
                          (PLAVNO, OIL, PH). Свой JQL сужает выборку, например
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
                        {p.boards.map((b, bi) => (
                          <div className="board-row" key={b.id || bi}>
                            <input
                              aria-label="Название доски"
                              value={b.name}
                              placeholder="Название"
                              onChange={(e) =>
                                update(i, {
                                  boards: p.boards.map((x, k) =>
                                    k === bi ? { ...x, name: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                            <select
                              aria-label="Цвет доски"
                              value={b.color ?? ""}
                              onChange={(e) =>
                                update(i, {
                                  boards: p.boards.map((x, k) =>
                                    k === bi ? { ...x, color: e.target.value || null } : x,
                                  ),
                                })
                              }
                              style={b.color ? { color: b.color } : undefined}
                            >
                              <option value="">цвет</option>
                              {COLORS.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                            <input
                              aria-label="JQL доски"
                              value={b.jql}
                              placeholder="project = PLAVNO AND board = 42"
                              spellCheck={false}
                              onChange={(e) =>
                                update(i, {
                                  boards: p.boards.map((x, k) =>
                                    k === bi ? { ...x, jql: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                            <button
                              className="btn ghost"
                              aria-label={`Удалить доску ${b.name || bi + 1}`}
                              onClick={() => update(i, { boards: p.boards.filter((_, k) => k !== bi) })}
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                        <button
                          className="addbtn"
                          onClick={() =>
                            update(i, {
                              boards: [
                                ...p.boards,
                                { id: `${p.id}-${p.boards.length + 1}`, name: "", jql: p.jql, color: null },
                              ],
                            })
                          }
                        >
                          Добавить доску
                        </button>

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

                <div className="set-note">
                  Цвет проекта красит ключ задачи в списке, дайджесте и шапке. Доски подтягиваются из
                  Jira: у каждой свой JQL.
                </div>
              </>
            )}

            {tab === "repos" && (
              <>
                <div className="set-h">Репозитории</div>
                {settings.projects.map((p, i) => (
                  <div className="card" key={`r-${p.id}-${i}`}>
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
                        <span className="k">Токен</span>{" "}
                        {present[p.id] ? <span className="ok">есть</span> : "нет"}
                      </span>
                    </div>
                    <div className="row-line">
                      <span className="lbl">Путь к клону</span>
                      <input
                        aria-label={`Путь к клону ${p.name || p.id}`}
                        value={repo(p).path}
                        onChange={(e) => update(i, { repos: [{ ...repo(p), path: e.target.value }] })}
                        placeholder="/Users/me/Code/web_client"
                        spellCheck={false}
                      />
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
                  </div>
                ))}
                <div className="set-note">
                  Приложение только читает: ветки, коммиты, дифф. Интеграционная ветка задаёт, какие MR
                  попадают в ревью. Токен GitLab пока задаётся вне интерфейса.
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
