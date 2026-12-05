import { useEffect, useState } from "react";
import {
  type AuthMode,
  type ProjectConfig,
  type Settings,
  clearToken,
  getSettings,
  saveSettings,
  setToken,
  testConnection,
  tokenPresent,
} from "../api";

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

export default function SettingsSheet({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("projects");
  const [settings, setSettings] = useState<Settings>({ projects: [] });
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [check, setCheck] = useState<Record<string, string>>({});
  const [ai, setAi] = useState({ endpoint: "", model: "", key: "" });
  const [scale, setScale] = useState(100);
  const [notify, setNotify] = useState({ interval: "5", quietFrom: "22:00", quietTo: "08:00" });

  useEffect(() => {
    getSettings().then(setSettings).catch((e) => setError(String(e)));
    const raw = localStorage.getItem("heron.ai");
    if (raw) setAi(JSON.parse(raw));
    const n = localStorage.getItem("heron.notify");
    if (n) setNotify(JSON.parse(n));
    const s = Number(localStorage.getItem("heron.scale") ?? "100");
    setScale(s);
    document.documentElement.style.fontSize = `${s}%`;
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
      localStorage.setItem("heron.scale", String(scale));
      localStorage.setItem("heron.notify", JSON.stringify(notify));
      setTokens({});
      setSaved(true);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <div className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
                {t.name}
              </button>
            ))}
          </div>
          <button onClick={onClose}>Закрыть</button>
        </header>

        <div className="sheet-body">
          {(tab === "projects" || tab === "repos") &&
            settings.projects.map((p, i) => (
              <div className="project-card" key={i}>
                <div className="grid2">
                  <label>
                    Название
                    <input value={p.name} onChange={(e) => update(i, { name: e.target.value })} />
                  </label>
                  <label>
                    ID (латиницей)
                    <input value={p.id} onChange={(e) => update(i, { id: e.target.value })} />
                  </label>
                </div>
                <label>
                  Адрес Jira
                  <input
                    value={p.base_url}
                    onChange={(e) => {
                      const url = e.target.value;
                      const looksCloud = url.includes("atlassian.net");
                      update(i, { base_url: url, auth: url.startsWith("https://") && !looksCloud ? "dc" : "cloud" });
                    }}
                    placeholder="https://jira.company.dev"
                  />
                </label>
                <div className="grid2">
                  <label>
                    Авторизация
                    <select value={p.auth} onChange={(e) => update(i, { auth: e.target.value as AuthMode })}>
                      <option value="cloud">Jira Cloud (email + API-токен)</option>
                      <option value="dc">Data Center (PAT)</option>
                    </select>
                  </label>
                  {p.auth === "cloud" && (
                    <label>
                      Email
                      <input
                        value={p.email ?? ""}
                        onChange={(e) => update(i, { email: e.target.value })}
                        placeholder="me@example.com"
                      />
                    </label>
                  )}
                </div>
                <div className="grid2">
                  <label>
                    Цвет проекта (ключ задачи)
                    <input
                      value={p.color ?? ""}
                      onChange={(e) => update(i, { color: e.target.value || null })}
                      placeholder="#6fc2bd"
                    />
                  </label>
                  <label>
                    JQL
                    <input value={p.jql} onChange={(e) => update(i, { jql: e.target.value })} />
                  </label>
                </div>

                <div className="grid2">
                  <label>
                    Путь к клону
                    <input
                      value={repo(p).path}
                      onChange={(e) => update(i, { repos: [{ ...repo(p), path: e.target.value }] })}
                      placeholder="/Users/me/Code/web_client"
                    />
                  </label>
                  <label>
                    Интеграционная ветка
                    <input
                      value={repo(p).integration_branch}
                      onChange={(e) =>
                        update(i, { repos: [{ ...repo(p), integration_branch: e.target.value }] })
                      }
                      placeholder="develop"
                    />
                  </label>
                </div>
                <label>Доски проекта</label>
                {p.boards.map((b, bi) => (
                  <div className="grid2" key={b.id || bi}>
                    <input
                      value={b.name}
                      placeholder="Название доски"
                      onChange={(e) =>
                        update(i, {
                          boards: p.boards.map((x, k) => (k === bi ? { ...x, name: e.target.value } : x)),
                        })
                      }
                    />
                    <div className="row-actions">
                      <input
                        value={b.color ?? ""}
                        placeholder="#c39bf0"
                        style={{ width: 90 }}
                        onChange={(e) =>
                          update(i, {
                            boards: p.boards.map((x, k) =>
                              k === bi ? { ...x, color: e.target.value || null } : x,
                            ),
                          })
                        }
                      />
                      <input
                        value={b.jql}
                        placeholder="project = PLAVNO AND board = 42"
                        onChange={(e) =>
                          update(i, {
                            boards: p.boards.map((x, k) => (k === bi ? { ...x, jql: e.target.value } : x)),
                          })
                        }
                      />
                      <button
                        onClick={() =>
                          update(i, { boards: p.boards.filter((_, k) => k !== bi) })
                        }
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  className="add-project"
                  onClick={() =>
                    update(i, {
                      boards: [
                        ...p.boards,
                        { id: `${p.id}-${p.boards.length + 1}`, name: "", jql: p.jql, color: null },
                      ],
                    })
                  }
                >
                  + Добавить доску
                </button>
                {tab === "projects" && (<label>
                  База GitLab (для MR)
                  <input
                    value={p.mr_base_url ?? ""}
                    onChange={(e) => update(i, { mr_base_url: e.target.value || null })}
                    placeholder="https://git.company.dev"
                  />
                </label>)}
                {tab === "repos" && (<>
                  <label>Путь к клону</label>
                  <input
                    value={repo(p).path}
                    onChange={(e) => update(i, { repos: [{ ...repo(p), path: e.target.value }] })}
                    placeholder="/Users/me/Code/web_client"
                  />
                  <label>Интеграционная ветка</label>
                  <input
                    value={repo(p).integration_branch}
                    onChange={(e) =>
                      update(i, { repos: [{ ...repo(p), integration_branch: e.target.value }] })
                    }
                    placeholder="develop"
                  />
                  <label>База GitLab (для MR)</label>
                  <input
                    value={p.mr_base_url ?? ""}
                    onChange={(e) => update(i, { mr_base_url: e.target.value || null })}
                    placeholder="https://git.company.dev"
                  />
                  <div className="hint-box">
                    Приложение только читает: ветки, коммиты, диффы. Интеграционная ветка задаёт,
                    какие MR попадают в ревью.
                  </div>
                </>)}

                <label>
                  Токен Jira {present[p.id] ? "· уже сохранён" : ""}
                  <input
                    type="password"
                    value={tokens[p.id] ?? ""}
                    onChange={(e) => setTokens((t) => ({ ...t, [p.id]: e.target.value }))}
                    placeholder={present[p.id] ? "•••••••• (оставь пустым)" : "вставь токен"}
                  />
                </label>

                <div className="row-actions">
                  <button
                    onClick={async () => {
                      setCheck((c) => ({ ...c, [p.id]: "Проверяю…" }));
                      try {
                        await saveSettings(settings);
                        if (tokens[p.id]) await setToken(p.id, tokens[p.id]);
                        const msg = await testConnection(p.id);
                        setCheck((c) => ({ ...c, [p.id]: msg }));
                        setPresent((prev) => ({ ...prev, [p.id]: true }));
                      } catch (e) {
                        setCheck((c) => ({ ...c, [p.id]: String(e) }));
                      }
                    }}
                  >
                    Проверить подключение
                  </button>
                  {present[p.id] && (
                    <button
                      onClick={async () => {
                        await clearToken(p.id);
                        setPresent((prev) => ({ ...prev, [p.id]: false }));
                      }}
                    >
                      Удалить токен
                    </button>
                  )}
                  <button
                    onClick={() =>
                      setSettings((s) => ({ ...s, projects: s.projects.filter((_, k) => k !== i) }))
                    }
                  >
                    Удалить проект
                  </button>
                </div>
                {check[p.id] && (
                  <div className={check[p.id].startsWith("Подключено") ? "ok" : "err"}>{check[p.id]}</div>
                )}
              </div>
            ))}

          {tab === "ai" && (
            <div className="project-card">
              <div className="hint-box">
                Ассистент появится следующим шагом. Поля ниже сохраняются, но пока никуда не ходят.
              </div>
              <label>
                Endpoint (OpenAI-совместимый)
                <input
                  value={ai.endpoint}
                  onChange={(e) => setAi({ ...ai, endpoint: e.target.value })}
                  placeholder="https://api.openai.com/v1"
                />
              </label>
              <div className="grid2">
                <label>
                  Модель
                  <input
                    value={ai.model}
                    onChange={(e) => setAi({ ...ai, model: e.target.value })}
                    placeholder="gpt-4o-mini"
                  />
                </label>
                <label>
                  Ключ
                  <input
                    type="password"
                    value={ai.key}
                    onChange={(e) => setAi({ ...ai, key: e.target.value })}
                    placeholder="sk-…"
                  />
                </label>
              </div>
            </div>
          )}

          {tab === "notify" && (
            <div className="project-card">
              <label>Опрос Jira и git</label>
              <select
                value={notify.interval}
                onChange={(e) => setNotify({ ...notify, interval: e.target.value })}
              >
                <option value="1">каждую минуту</option>
                <option value="5">каждые 5 минут</option>
                <option value="15">каждые 15 минут</option>
              </select>
              <label>Тихие часы</label>
              <div className="grid2">
                <input
                  value={notify.quietFrom}
                  onChange={(e) => setNotify({ ...notify, quietFrom: e.target.value })}
                  placeholder="22:00"
                />
                <input
                  value={notify.quietTo}
                  onChange={(e) => setNotify({ ...notify, quietTo: e.target.value })}
                  placeholder="08:00"
                />
              </div>
              <div className="hint-box">
                Уведомления появятся вместе с поповером: пока приложение только показывает список.
              </div>
            </div>
          )}

          {tab === "projects" && (
            <button
              className="add-project"
              onClick={() => setSettings((s) => ({ ...s, projects: [...s.projects, blank()] }))}
            >
              + Добавить проект
            </button>
          )}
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
