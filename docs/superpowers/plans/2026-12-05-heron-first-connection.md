# Heron: первое подключение — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Собрать рабочее приложение, которое подключается к настоящей Jira и настоящим локальным клонам, показывает мои задачи с их связями с кодом, меняет статус и отправляет комментарий — без ассистента и дайджеста, они отдельным планом.

**Architecture:** Tauri 2: Rust-ядро (Jira REST, git, SQLite, Keychain) и React-фронтенд, который общается с ядром только через `invoke`-команды. Ядро держит снимок в SQLite и ходит в сеть по расписанию и по кнопке. Фронтенд не знает про токены, JQL и git — он рисует то, что вернуло ядро.

**Tech Stack:** Rust 1.77+ (tauri 2, reqwest, rusqlite, keyring, serde, chrono, thiserror), React 19 + TypeScript + Vite, vitest для фронтовой логики, pnpm 9.

**Spec:** `docs/superpowers/specs/2026-11-20-heron-design.md`

**Границы этого плана:** только «первое подключение» — Jira, git, список,
карточка, статус, комментарий. Ассистент, дайджест и раздел «Ревью» в него не
входят: это следующий план, написанный после того, как первое подключение
заработает.

## Global Constraints

- Только macOS 26+, один пользователь, всё локально. Никакого сервера.
- Токены Jira — только в Keychain macOS. В SQLite, в логах и в UI (кроме маски) их нет.
- Запись в Jira ровно двумя вызовами: `POST /rest/api/{2|3}/issue/{key}/transitions` и `POST /rest/api/{2|3}/issue/{key}/comment`. Ничего больше.
- Git только читается, через `/usr/bin/git`. Ни `checkout`, ни `fetch`, ни `pull`.
- Jira Cloud — basic auth (email + API-токен), Jira Data Center — bearer (personal access token). Оба режима обязательны.
- Текст интерфейса — русский, ключи задач — моноширинным, `translate="no"`.
- Никакой телеметрии и внешних вызовов, кроме Jira, git-хоста и (в следующем плане) endpoint’а модели.

## Review Focus

Пять классов ввода, которые спека подразумевает, но ни один тест не покрывал бы сам собой:

1. **Один проект на Cloud, другой на Data Center.** Cloud шлёт basic с email, DC — bearer. Если перепутать, будет 401 на всех запросах проекта.
2. **Комментарий, который Jira не примет** — пустой, длиннее 32 767 символов, из одних пробелов. Черновик при этом не должен пропасть.
3. **Задача без ветки и без MR** — самая обычная. Список и карточка обязаны её показать, а не упасть (в прототипе именно это роняло весь список).
4. **Keychain заблокирован или токен удалён** — приложение не падает, а говорит, что делать.
5. **Одинаковый ключ задачи в двух Jira** (бывает: `ABC-1` в двух инстансах). Ключ уникален только внутри инстанса.

---

### Task 1: Каркас приложения

**Files:**
- Create: `heron/` (scaffold tauri)
- Create: `heron/src-tauri/src/lib.rs`
- Create: `heron/src-tauri/src/main.rs`
- Create: `heron/src/App.tsx`
- Create: `heron/src/ui/styles/tokens.css`
- Modify: `heron/src-tauri/tauri.conf.json`
- Test: `heron/src-tauri/tests/window.rs` не нужен; шаг проверки — ручной запуск

**Interfaces:**
- Consumes: ничего.
- Produces: запускаемое приложение `pnpm tauri dev`; окно 1180×730 с заголовком `Heron`; иконка в трее, открывающая окно.

- [ ] **Step 1: Скаффолд**

```bash
cd /Users/arybakov/Documents/deepseek-harness/default-workspace
pnpm create tauri-app@latest heron --template react-ts --manager pnpm --yes
cd heron && pnpm install
```

Ожидается: каталог `heron/` с `src/` и `src-tauri/`, `pnpm tauri dev` в конце шага не запускать.

- [ ] **Step 2: Окно и заголовок**

В `src-tauri/tauri.conf.json` выставить `productName: "Heron"`, `app.windows[0]` = `{ "title": "Heron", "width": 1180, "height": 730, "minWidth": 980, "minHeight": 620, "titleBarStyle": "Overlay" }`.

- [ ] **Step 3: Иконка в менюбаре**

В `src-tauri/src/lib.rs` собрать `TrayIconBuilder` с тем же `default_window_icon()`, `on_tray_icon_event` — показать и сфокусировать главное окно, `on_menu_event` — пункт `Quit` закрывает приложение. Плагины `tauri-plugin-shell` не подключать.

- [ ] **Step 4: Пустая оболочка фронта**

`src/App.tsx` рисует три панели-заглушки (сайдбар 250, список 400, деталь) на токенах из `tokens.css`; токены перенести из `mockups/heron-proto.html` (`:root`), значения не менять.

- [ ] **Step 5: Проверка запуском**

Run: `pnpm tauri dev`
Expected: открывается окно Heron с тремя пустыми панелями; клик по иконке в менюбаре поднимает окно; ⌘Q закрывает.

- [ ] **Step 6: Коммит**

```bash
git add heron && git commit -m "chore: scaffold tauri app with three-pane shell"
```

---

### Task 2: Настройки проекта и Keychain

**Files:**
- Create: `heron/src-tauri/src/settings.rs`
- Create: `heron/src-tauri/src/secrets.rs`
- Create: `heron/src-tauri/src/commands.rs`
- Modify: `heron/src-tauri/src/lib.rs`
- Modify: `heron/src-tauri/Cargo.toml` (`keyring = "3"`, `dirs = "5"`)
- Create: `heron/src/ui/SettingsSheet.tsx`
- Test: `heron/src-tauri/src/settings.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: каркас из Task 1.
- Produces:
  - `Settings { projects: Vec<ProjectConfig> }`
  - `ProjectConfig { id: String, name: String, base_url: String, auth: AuthMode, email: Option<String>, jql: String }`
  - `AuthMode { Cloud, DataCenter }` (serde `"cloud"` / `"dc"`)
  - `secrets::save_token(project_id: &str, token: &str) -> Result<()>`
  - `secrets::load_token(project_id: &str) -> Result<String>`
  - `secrets::delete_token(project_id: &str) -> Result<()>`
  - команды `settings_get`, `settings_save`, `token_set`, `token_clear`

- [ ] **Step 1: Тест на сериализацию и валидацию настроек**

```rust
#[test]
fn rejects_project_without_https_base_url() {
    let p = ProjectConfig { id: "abc".into(), name: "ABC".into(),
        base_url: "http://jira.local".into(), auth: AuthMode::Cloud,
        email: Some("me@example.com".into()), jql: "project = ABC".into() };
    assert!(p.validate().is_err());
}

#[test]
fn missing_email_is_fine_for_data_center() {
    let p = ProjectConfig { auth: AuthMode::DataCenter, email: None, ..valid() };
    assert!(p.validate().is_ok());
}
```

- [ ] **Step 2: Запустить и убедиться, что падает**

Run: `cd heron/src-tauri && cargo test settings`
Expected: FAIL — `validate` не существует.

- [ ] **Step 3: Реализовать `ProjectConfig::validate(&self) -> Result<(), SettingsError>`**

Правила: `base_url` начинается с `https://`; `jql` непустой; при `AuthMode::Cloud` обязателен `email` с `@`; `id` уникален среди проектов (проверяется в `Settings::validate`).

- [ ] **Step 4: Keychain**

`secrets.rs`: `keyring::Entry::new("heron-jira", project_id)`. `load_token` при `keyring::Error::NoEntry` возвращает `AppError::TokenMissing { project_id }` с текстом «Токен для проекта {id} не найден в Keychain. Откройте Настройки → Проект и вставьте токен.».

- [ ] **Step 5: Тест на отсутствующий токен**

```rust
#[test]
fn missing_token_has_actionable_message() {
    let e = load_token("no-such-project-xyz").unwrap_err();
    assert!(e.to_string().contains("Keychain"));
}
```

Run: `cargo test secrets`
Expected: PASS.

- [ ] **Step 6: Файл настроек**

`settings.rs` хранит `~/Library/Application Support/Heron/settings.json` (через `dirs::data_dir()`), пишет атомарно (temp + rename), права `0600`.

- [ ] **Step 7: Форма в UI**

`SettingsSheet.tsx`: список проектов, добавление (название, base URL, тип авторизации, email, JQL), поле токена с маской `••••••••`, кнопки «Сохранить» и «Проверить подключение» (в Task 3).

- [ ] **Step 8: Коммит**

```bash
git add heron && git commit -m "feat: project settings with keychain-backed tokens"
```

---

### Task 3: Jira REST — чтение

**Files:**
- Create: `heron/src-tauri/src/jira/mod.rs`
- Create: `heron/src-tauri/src/jira/model.rs`
- Create: `heron/src-tauri/tests/fixtures/cloud_issue.json`
- Create: `heron/src-tauri/tests/fixtures/dc_issue.json`
- Test: `heron/src-tauri/src/jira/mod.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: `ProjectConfig`, `AuthMode`, `secrets::load_token`.
- Produces:
  - `JiraClient::new(cfg: &ProjectConfig, token: String) -> JiraClient`
  - `async fn search(&self, jql: &str, fields: &[&str]) -> Result<Vec<JiraIssue>>`
  - `async fn issue(&self, key: &str) -> Result<JiraIssue>`
  - `async fn transitions(&self, key: &str) -> Result<Vec<Transition>>`
  - `JiraIssue { key, id, summary, status, status_category, description, updated, assignee, reporter, epic_key, epic_summary, fields: BTreeMap<String, String>, comments: Vec<Comment> }`
  - `Transition { id, name, to_status }`
  - `Comment { id, author, body, created }`

- [ ] **Step 1: Тест на выбор авторизации**

```rust
#[test]
fn cloud_uses_basic_auth_with_email() {
    let cfg = cloud_cfg("me@example.com");
    let c = JiraClient::new(&cfg, "tok".into());
    assert_eq!(c.auth_header(), "Basic bWVAZXhhbXBsZS5jb206dG9r");
}

#[test]
fn data_center_uses_bearer() {
    let cfg = dc_cfg();
    let c = JiraClient::new(&cfg, "tok".into());
    assert_eq!(c.auth_header(), "Bearer tok");
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test jira::`
Expected: FAIL.

- [ ] **Step 3: Реализовать авторизацию и базовый URL**

`auth_header(&self) -> String`: Cloud — `Basic base64(email + ":" + token)`, DC — `Bearer {token}`. Версия API: Cloud — `rest/api/3`, DC — `rest/api/2`, свойство `api_prefix()`.

- [ ] **Step 4: Тест на разбор задачи Cloud (ADF) и DC (wiki)**

```rust
#[test]
fn parses_cloud_issue_with_adf_description() {
    let iss = parse_issue(include_str!("../tests/fixtures/cloud_issue.json"), 3).unwrap();
    assert_eq!(iss.key, "ABC-412");
    assert!(iss.description.contains("ретрай"));
    assert_eq!(iss.status_category, "In Progress");
}

#[test]
fn parses_dc_issue_with_plain_description() {
    let iss = parse_issue(include_str!("../tests/fixtures/dc_issue.json"), 2).unwrap();
    assert_eq!(iss.key, "PROJ-88");
    assert!(iss.description.contains("Vault"));
}
```

- [ ] **Step 5: Реализовать `parse_issue` и `adf_to_text`**

`adf_to_text(&serde_json::Value) -> String` обходит `doc → content[]`, для `paragraph` разделяет абзацы `\n\n`, для `bulletList/orderedList` — строки с `• ` / `1. `, для `text` берёт `text`, для `codeBlock` — как есть. Тест на вложенном списке из `cloud_issue.json` проверяет наличие трёх пунктов.

- [ ] **Step 6: `search` и `transitions`**

`search`: `GET {base}/rest/api/{v}/search?jql=…&fields=…&maxResults=100`, обход `startAt` до `total`. `transitions`: `GET …/issue/{key}/transitions`. Тест на пагинацию: два ответа `startAt=0,total=3` и `startAt=2` дают 3 задачи.

- [ ] **Step 7: Команда `jira_test_connection`**

Возвращает `ConnectionInfo { display_name, version, user }` или ошибку с текстом. В UI кнопка «Проверить подключение» показывает зелёную строку «Подключено: {display_name}» либо сообщение ошибки.

- [ ] **Step 8: Коммит**

```bash
git add heron && git commit -m "feat: jira rest client with cloud and dc auth"
```

---

### Task 4: Хранилище SQLite

**Files:**
- Create: `heron/src-tauri/src/store/mod.rs`
- Create: `heron/src-tauri/src/store/migrations/001_init.sql`
- Modify: `heron/src-tauri/Cargo.toml` (`rusqlite = { version = "0.32", features = ["bundled"] }`)
- Test: `heron/src-tauri/src/store/mod.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: `JiraIssue`.
- Produces:
  - `Store::open(path: &Path) -> Result<Store>`
  - `fn upsert_task(&self, project_id: &str, issue: &JiraIssue) -> Result<()>`
  - `fn list_tasks(&self, filter: TaskFilter) -> Result<Vec<TaskRow>>`
  - `fn get_task(&self, task_id: &str) -> Result<TaskDetail>`
  - `TaskFilter { mine_only: bool, project: Option<String>, board: Option<String>, query: Option<String> }`
  - `TaskRow { id, key, project_id, title, status, status_category, updated, has_branch, mr_num, mr_target }`
  - `TaskDetail { row: TaskRow, description: String, fields: Vec<(String, String)>, events: Vec<EventRow>, links: Vec<LinkRow>, transitions: Vec<Transition> }`
  - `fn save_draft(&self, task_id: &str, text: &str) -> Result<()>`
  - `fn get_draft(&self, task_id: &str) -> Result<Option<String>>`
  - `fn clear_draft(&self, task_id: &str) -> Result<()>`

- [ ] **Step 1: Схема**

`001_init.sql`: таблицы `project(id, name)`, `board(id, project_id, name, jql)`, `task(id, project_id, jira_key, summary, status, status_category, description, assignee, updated_at, epic_key, epic_summary, url, raw_json)` с `PRIMARY KEY(id)`, `UNIQUE(project_id, jira_key)`; `link(task_id, kind, ref, title, updated_at)`; `event(task_id, kind, from_value, to_value, author, at)`; `draft(task_id PRIMARY KEY, text, updated_at)`; `sync_state(project_id PRIMARY KEY, last_sync_at, last_error)`.

`task.id` = `"{project_id}:{jira_key}"` — это закрывает Review Focus 5 (одинаковые ключи в разных инстансах).

- [ ] **Step 2: Тест на уникальность и upsert**

```rust
#[test]
fn same_key_in_two_projects_is_two_tasks() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-1")).unwrap();
    s.upsert_task("proj", &issue("ABC-1")).unwrap();
    assert_eq!(s.list_tasks(TaskFilter::default()).unwrap().len(), 2);
}

#[test]
fn upsert_updates_status_in_place() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-1")).unwrap();
    s.upsert_task("abc", &issue_with_status("ABC-1", "Done")).unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].status, "Done");
}
```

- [ ] **Step 3: Запустить — падает**

Run: `cargo test store::`
Expected: FAIL.

- [ ] **Step 4: Реализовать `Store`**

`open` создаёт каталог, включает `PRAGMA journal_mode=WAL` и `foreign_keys=ON`, прогоняет миграции по `user_version`. `upsert_task` — `INSERT … ON CONFLICT(id) DO UPDATE SET`.

- [ ] **Step 5: Тест на фильтр «только мои»**

```rust
#[test]
fn mine_only_excludes_foreign_tasks() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue_mine("ABC-1")).unwrap();
    s.upsert_task("abc", &issue_foreign("ABC-2")).unwrap();
    let f = TaskFilter { mine_only: true, ..Default::default() };
    assert_eq!(s.list_tasks(f).unwrap().len(), 1);
}
```

Run: `cargo test store::` → PASS.

- [ ] **Step 6: Коммит**

```bash
git add heron && git commit -m "feat: sqlite store with migrations and task upsert"
```

---

### Task 5: Синхронизация и список задач

**Files:**
- Create: `heron/src-tauri/src/sync.rs`
- Modify: `heron/src-tauri/src/commands.rs`
- Modify: `heron/src-tauri/src/lib.rs`
- Create: `heron/src/api.ts`
- Test: `heron/src-tauri/src/sync.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: `JiraClient`, `Store`.
- Produces:
  - `async fn sync_project(client: &JiraClient, store: &Store, project_id: &str) -> Result<SyncReport>`
  - `SyncReport { project_id, fetched, updated, error: Option<String> }`
  - команды `sync_now() -> Vec<SyncReport>`, `tasks_list(filter: TaskFilter) -> Vec<TaskRow>`
  - `src/api.ts`: `listTasks(filter)`, `syncNow()`, `getTask(id)` — тонкие обёртки `invoke`

- [ ] **Step 1: Тест на устойчивость к одной упавшей Jira**

```rust
#[tokio::test]
async fn one_failing_project_does_not_stop_the_others() {
    let reports = sync_all(vec![failing_client(), ok_client()], &store).await;
    assert_eq!(reports.len(), 2);
    assert!(reports[0].error.is_some());
    assert!(reports[1].error.is_none());
    assert_eq!(store.list_tasks(TaskFilter::default()).unwrap().len(), 1);
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test sync::`
Expected: FAIL.

- [ ] **Step 3: Реализовать `sync_project`**

Запрос `jql` проекта с полями `summary,status,assignee,reporter,updated,description,parent,customfield_*`; каждая задача → `upsert_task`; ошибка проекта пишется в `sync_state.last_error`, но не прерывает остальные.

- [ ] **Step 4: Планировщик**

В `lib.rs` — `tauri::async_runtime::spawn` с интервалом 5 минут и немедленный запуск при старте, если есть хотя бы один проект с токеном.

- [ ] **Step 5: Проверка вживую**

Run: `pnpm tauri dev`, в настройках добавить реальный проект, дождаться первого цикла.
Expected: в консоли `sync: ABC fetched=42`, в SQLite (`sqlite3 ~/Library/Application\ Support/Heron/heron.db "select count(*) from task"`) — число больше нуля.

- [ ] **Step 6: Коммит**

```bash
git add heron && git commit -m "feat: periodic jira sync into local snapshot"
```

---

### Task 6: Git и MR

**Files:**
- Create: `heron/src-tauri/src/git/mod.rs`
- Create: `heron/src-tauri/src/git/mr.rs`
- Create: `heron/src-tauri/src/git/tests.rs`
- Modify: `heron/src-tauri/src/sync.rs`
- Test: `heron/src-tauri/tests/git_tmp_repo.rs`

**Interfaces:**
- Consumes: `Store`, `RepoConfig { path: PathBuf, integration_branch: String }` (добавить в `ProjectConfig.repos: Vec<RepoConfig>`).
- Produces:
  - `fn find_refs(repo: &Path, key: &str) -> Result<Refs>` → `Refs { branches: Vec<String>, commits: Vec<Commit> }`
  - `Commit { sha, msg, date, branch }`
  - `fn detect_mr(provider: &MrProvider, repo: &Path, key: &str, integration_branch: &str) -> Result<Option<Mr>>`
  - `Mr { num, target, state, files, additions, deletions }`

- [ ] **Step 1: Тест на поиск ветки и коммитов**

```rust
#[test]
fn finds_branch_and_commits_by_key() {
    let repo = temp_repo_with_branch("feature/ABC-412-retries", "fix: retry ABC-412");
    let refs = find_refs(&repo, "ABC-412").unwrap();
    assert_eq!(refs.branches, vec!["feature/ABC-412-retries"]);
    assert_eq!(refs.commits.len(), 1);
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test git::`
Expected: FAIL.

- [ ] **Step 3: Реализовать `find_refs`**

`/usr/bin/git -C {repo} for-each-ref --format=%(refname:short) refs/heads refs/remotes` и фильтр `contains(key)`; коммиты — `git log --all --grep={key} --format=%H%x09%s%x09%aI -n 20`. Ошибку git возвращать как `AppError::Git`, а не паниковать.

- [ ] **Step 4: Тест на задачу без ветки**

```rust
#[test]
fn task_without_branch_returns_empty_refs() {
    let repo = temp_repo_with_branch("main", "chore: init");
    let refs = find_refs(&repo, "ABC-999").unwrap();
    assert!(refs.branches.is_empty() && refs.commits.is_empty());
}
```

Это закрывает Review Focus 3 — пустой результат не ошибка.

- [ ] **Step 5: MR через GitLab**

`mr.rs`: `MrProvider::GitLab { base_url, token }`, `GET {base}/api/v4/projects/{urlencoded_path}/merge_requests?source_branch=…&target_branch=…&state=opened`. Провайдер выбирается в настройках проекта; без провайдера MR всегда `None`, а задача показывает только ветку и коммиты.

- [ ] **Step 6: Связать с синхронизацией**

`sync_project` после задач проходит по `repo` и пишет `link` (`branch`, `commit`, `mr`) и поля `task.mr_num/mr_target/mr_state`.

- [ ] **Step 7: Коммит**

```bash
git add heron && git commit -m "feat: read git refs and detect open mr into integration branch"
```

---

### Task 7: Список задач в интерфейсе

**Files:**
- Create: `heron/src/ui/ListPane.tsx`
- Create: `heron/src/ui/Toolbar.tsx`
- Modify: `heron/src/App.tsx`
- Modify: `heron/src/api.ts`
- Test: `heron/src/ui/list.test.ts` (vitest, чистые функции)

**Interfaces:**
- Consumes: `listTasks`, `TaskRow`.
- Produces: `groupByProject(rows: TaskRow[]): { name: string; items: TaskRow[] }[]`, `formatMeta(row: TaskRow): string`; компонент `ListPane({ rows, selected, onSelect })`.

- [ ] **Step 1: Тест на мета-строку**

```ts
it("shows mr when present and commits otherwise", () => {
  expect(formatMeta({ ...row, mr_num: "!220", mr_target: "develop" })).toContain("!220 → develop");
  expect(formatMeta({ ...row, mr_num: null, branch: "feature/ABC-1" })).toContain("feature/ABC-1");
});
```

- [ ] **Step 2: Запустить — падает**

Run: `cd heron && pnpm vitest run src/ui/list.test.ts`
Expected: FAIL.

- [ ] **Step 3: Реализовать `formatMeta` и `groupByProject`**

Приоритет меты: MR → ветка → статус. Пустая ветка → статус, не пустая строка.

- [ ] **Step 4: Компонент списка**

Заголовок раздела, строки с ключом (цвет проекта), названием, метой и автором для чужих; активная строка — акцентная рамка. Стили — из `tokens.css`.

- [ ] **Step 5: Переключатель «Только мои»**

`Toolbar.tsx`: кнопка-чип с `aria-pressed`, состояние в `App.tsx`, уходит в `listTasks({ mine_only })`. По умолчанию включена.

- [ ] **Step 6: Проверка вживую**

Run: `pnpm tauri dev`
Expected: в списке настоящие задачи из Jira; выключение «Только мои» добавляет чужие (если они попали в JQL).

- [ ] **Step 7: Коммит**

```bash
git add heron && git commit -m "feat: real task list with mine-only filter"
```

---

### Task 8: Карточка задачи

**Files:**
- Create: `heron/src/ui/DetailPane.tsx`
- Create: `heron/src/ui/StatusMenu.tsx`
- Modify: `heron/src/App.tsx`
- Modify: `heron/src/api.ts`
- Test: `heron/src/ui/detail.test.ts`

**Interfaces:**
- Consumes: `getTask(id)`, `TaskDetail { row, description, fields: [string,string][], events: EventRow[], refs, transitions }`.
- Produces: `DetailPane({ taskId, onChanged })`; `fieldsToRows(fields)` — двухколоночная раскладка.

- [ ] **Step 1: Тест на раскладку полей**

```ts
it("splits fields into two columns without losing order", () => {
  const cols = fieldsToRows([["Тип","Ошибка"],["Приоритет","High"],["Метки","a, b"]]);
  expect(cols[0].length + cols[1].length).toBe(3);
  expect(cols[0][0][0]).toBe("Тип");
});
```

- [ ] **Step 2: Запустить — падает**

Run: `pnpm vitest run src/ui/detail.test.ts`
Expected: FAIL.

- [ ] **Step 3: Карточка**

Порядок: ключ · проект · автор → заголовок → мета → описание (свёрнуто до 4 строк, если длиннее 300 символов) → код (ветка, коммиты, MR) → обсуждение → поля Jira справа. Эпик — строкой в правой колонке, ключ кликом открывает `{base_url}/browse/{epic_key}` в браузере. Ровно как в `mockups/heron-proto.html`.

- [ ] **Step 4: Пустые связи**

Если ветки нет — блок кода пишет «Веток и коммитов по ключу нет» и не рисует пустые строки. Тест: `formatMeta` для `row` без ветки и MR возвращает статус.

- [ ] **Step 5: Проверка вживую**

Run: `pnpm tauri dev`, выбрать задачу с веткой и задачу без.
Expected: обе карточки открываются, у второй нет блока коммитов.

- [ ] **Step 6: Коммит**

```bash
git add heron && git commit -m "feat: task detail card with code and fields"
```

---

### Task 9: Смена статуса

**Files:**
- Modify: `heron/src-tauri/src/jira/mod.rs`
- Modify: `heron/src-tauri/src/commands.rs`
- Modify: `heron/src/ui/StatusMenu.tsx`
- Test: `heron/src-tauri/src/jira/mod.rs`

**Interfaces:**
- Consumes: `JiraClient::transitions`, `Store`.
- Produces: `async fn transition(&self, key: &str, transition_id: &str) -> Result<()>`; команда `task_transition(task_id, transition_id)`.

- [ ] **Step 1: Тест на тело запроса**

```rust
#[test]
fn transition_payload_is_exactly_id() {
    assert_eq!(transition_body("31"), r#"{"transition":{"id":"31"}}"#);
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test jira::`
Expected: FAIL.

- [ ] **Step 3: Реализовать `transition`**

`POST …/issue/{key}/transitions`, `Content-Type: application/json`, тело выше. Ответ 204 — успех; 400 — `AppError::Jira { message }` с текстом из `errorMessages[0]`, если он есть.

- [ ] **Step 4: Меню статусов**

`StatusMenu.tsx`: кнопка со статусом и точкой категории, список переходов из `getTask`; клик → `task_transition`, затем перезапрос задачи и списка. Ошибка показывается в тосте, статус не меняется.

- [ ] **Step 5: Проверка вживую**

Run: `pnpm tauri dev`, перевести тестовую задачу To Do → In Progress.
Expected: статус в приложении и в Jira совпадает; в истории Jira одна запись от меня.

- [ ] **Step 6: Коммит**

```bash
git add heron && git commit -m "feat: change issue status through jira transitions"
```

---

### Task 10: Комментарий

**Files:**
- Create: `heron/src-tauri/src/comments.rs`
- Create: `heron/src/ui/Composer.tsx`
- Modify: `heron/src-tauri/src/jira/mod.rs`
- Modify: `heron/src-tauri/src/commands.rs`
- Modify: `heron/src/ui/DetailPane.tsx`
- Test: `heron/src-tauri/src/comments.rs`

**Interfaces:**
- Consumes: `Store` (`draft`), `JiraClient`.
- Produces:
  - `fn validate_comment(body: &str) -> Result<(), CommentError>`
  - `async fn post_comment(client: &JiraClient, key: &str, body: &str) -> Result<Comment>`
  - команды `comment_draft_get(task_id)`, `comment_draft_save(task_id, text)`, `comment_send(task_id)`

- [ ] **Step 1: Тест на валидацию**

```rust
#[test]
fn rejects_empty_and_whitespace_only() {
    assert!(validate_comment("").is_err());
    assert!(validate_comment("   \n\t ").is_err());
}

#[test]
fn rejects_over_32767_chars() {
    assert!(validate_comment(&"а".repeat(32_768)).is_err());
    assert!(validate_comment(&"а".repeat(32_767)).is_ok());
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test comments::`
Expected: FAIL.

- [ ] **Step 3: Реализовать `validate_comment`**

Пусто/пробелы → `CommentError::Empty` с текстом «Комментарий пустой». Длиннее 32 767 символов → `CommentError::TooLong { len }` с текстом «Jira не примет комментарий длиннее 32 767 символов, сейчас {len}».

- [ ] **Step 4: Тест на сохранение черновика при ошибке отправки**

```rust
#[tokio::test]
async fn draft_survives_failed_send() {
    let store = Store::open_in_memory().unwrap();
    store.save_draft("abc:ABC-1", "текст").unwrap();
    let err = send_with(failing_client(), &store, "abc:ABC-1", "текст").await;
    assert!(err.is_err());
    assert_eq!(store.get_draft("abc:ABC-1").unwrap().unwrap(), "текст");
}
```

Это закрывает Review Focus 2: черновик не теряется.

- [ ] **Step 5: `post_comment`**

`POST …/issue/{key}/comment` с `{"body": …}` для DC и `{"body": {ADF}}` для Cloud. Для Cloud конвертировать plain text в ADF: один `paragraph` на строку. Тест: `to_adf("a\nb")` даёт `doc` с двумя абзацами.

- [ ] **Step 6: Поле ввода**

`Composer.tsx`: `<textarea>` с автосохранением черновика (debounce 400 мс), подпись «Увидят все, у кого есть доступ к задаче», кнопка «Отправить» (disabled при пустом), ⌘↩ — отправка. После успеха поле очищается, обсуждение перезапрашивается.

- [ ] **Step 7: Проверка вживую**

Run: `pnpm tauri dev`, написать комментарий в тестовую задачу.
Expected: комментарий виден в Jira от моего имени; черновик исчез; при отключённой сети текст остался в поле.

- [ ] **Step 8: Коммит**

```bash
git add heron && git commit -m "feat: comment composer with local draft and jira posting"
```

---

## Что дальше (не в этом плане)

Следующим планом — ассистент: инструменты только на чтение, ответ по задаче, черновик ответа в поле ввода. После него — дайджест и раздел «Ревью». Полировка интерфейса (лёгкая тема, масштаб текста, доска, матрица) — после первого живого подключения, по замечаниям, а не заранее.
