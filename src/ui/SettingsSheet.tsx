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

export default function SettingsSheet({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<Settings>({ projects: [] });
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [check, setCheck] = useState<Record<string, string>>({});

  useEffect(() => {
    getSettings()
      .then(setSettings)
      .catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    settings.projects.forEach((p) => {
      if (!p.id) return;
      tokenPresent(p.id)
        .then((ok) => setPresent((prev) => ({ ...prev, [p.id]: ok })))
        .catch(() => {});
    });
  }, [settings.projects]);

  const update = (index: number, patch: Partial<ProjectConfig>) =>
    setSettings((s) => ({
      ...s,
      projects: s.projects.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    }));

  const submit = async () => {
    setError(null);
    setSaved(false);
    try {
      for (const p of settings.projects) {
        const token = tokens[p.id];
        if (token) await setToken(p.id, token);
      }
      await saveSettings(settings);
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
          <div className="sheet-title">Проекты</div>
          <button onClick={onClose}>Закрыть</button>
        </header>

        <div className="sheet-body">
          {settings.projects.map((p, i) => (
            <div className="project-card" key={i}>
              <div className="grid2">
                <label>
                  Название
                  <input
                    value={p.name}
                    onChange={(e) => update(i, { name: e.target.value })}
                    placeholder="ABC · Payments"
                  />
                </label>
                <label>
                  ID (латиницей)
                  <input
                    value={p.id}
                    onChange={(e) => update(i, { id: e.target.value })}
                    placeholder="abc"
                  />
                </label>
              </div>
              <label>
                Адрес Jira
                <input
                  value={p.base_url}
                  onChange={(e) => {
                    const url = e.target.value;
                    const looksCloud = url.includes("atlassian.net");
                    update(i, {
                      base_url: url,
                      auth: url.startsWith("https://") && !looksCloud ? "dc" : "cloud",
                    });
                  }}
                  placeholder="https://abc.atlassian.net"
                />
              </label>
              <div className="grid2">
                <label>
                  Авторизация
                  <select
                    value={p.auth}
                    onChange={(e) => update(i, { auth: e.target.value as AuthMode })}
                  >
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
              {p.auth === "cloud" && p.base_url.startsWith("https://") && !p.base_url.includes("atlassian.net") && (
                <div className="hint-box">
                  Домен не похож на Jira Cloud. Скорее всего это Data Center — там нужен
                  Personal Access Token.
                  <button onClick={() => update(i, { auth: "dc" })}>Переключить на Data Center</button>
                </div>
              )}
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
                <input
                  value={p.jql}
                  onChange={(e) => update(i, { jql: e.target.value })}
                  placeholder="project = ABC AND assignee = currentUser()"
                />
              </label>
              <label>
                Токен {present[p.id] ? "· уже в Keychain" : ""}
                <input
                  type="password"
                  value={tokens[p.id] ?? ""}
                  onChange={(e) =>
                    setTokens((t) => ({ ...t, [p.id]: e.target.value }))
                  }
                  placeholder={present[p.id] ? "•••••••• (оставь пустым, чтобы не менять)" : "вставь токен"}
                />
              </label>
              <div className="row-actions">
                <button
                  onClick={async () => {
                    setCheck((c) => ({ ...c, [p.id]: "Проверяю…" }));
                    try {
                      await saveSettings(settings);
                      const typed = tokens[p.id];
                      if (typed) await setToken(p.id, typed);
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
                    setSettings((s) => ({
                      ...s,
                      projects: s.projects.filter((_, k) => k !== i),
                    }))
                  }
                >
                  Удалить проект
                </button>
              </div>
              {check[p.id] && (
                <div className={check[p.id].startsWith("Подключено") ? "ok" : "err"}>
                  {check[p.id]}
                </div>
              )}
            </div>
          ))}

          <button
            className="add-project"
            onClick={() =>
              setSettings((s) => ({
                ...s,
                projects: [...s.projects, blank()],
              }))
            }
          >
            + Добавить проект
          </button>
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
