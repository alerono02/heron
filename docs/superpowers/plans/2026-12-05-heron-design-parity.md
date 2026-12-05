# Heron: паритет с дизайном — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Довести приложение до утверждённого прототипа: доски, матрица, дайджест, раздел «Ревью», полка и уведомления — на настоящих данных, а не на заглушках.

**Architecture:** Расширяем существующее ядро (Jira + SQLite) двумя источниками: git-клоны и вычисляемый дайджест. Фронтенд получает новые команды и переиспользует уже перенесённые стили списка и карточки. Никаких новых подсистем — только те, что уже в спеке.

**Tech Stack:** тот же: Tauri 2, Rust (rusqlite, reqwest), React 19 + TS, vitest, vitest-стиль тестов на фронте, `cargo test` на бэке.

**Spec:** `docs/superpowers/specs/2026-11-20-heron-design.md`

**Эталон дизайна:** `mockups/heron-proto.html` (открывается в браузере, `?mode=board`, `?mode=matrix`, `?view=assistant`).

## Что уже сделано (не переделывать)

| Есть | Где |
|---|---|
| Настройки проекта, токен в Keychain, проверка подключения | `settings.rs`, `secrets.rs`, `SettingsSheet.tsx` |
| Jira: search, ADF, поля, комментарии, переходы | `jira/mod.rs` |
| SQLite: task/link/event/draft, `task.id = project:key` | `store/mod.rs` |
| Синхронизация с устойчивостью к падению проекта | `sync.rs` |
| Список с группировкой, «Только мои», метка ревью | `ListPane.tsx` |
| Карточка: мета, описание, код, обсуждение, поля, статус, комментарий | `DetailPane.tsx`, `Composer.tsx` |

## Разрыв с прототипом

| В прототипе | В приложении | Задача |
|---|---|---|
| Ветки, коммиты, MR в develop | нет | 1 |
| Дайджест «Сегодня» (3 строки изменений) | нет | 2 |
| Проект → доски в сайдбаре | только проекты | 3 |
| Вид «Доска» | нет | 4 |
| Вид «Матрица» | нет | 5 |
| Раздел «Ревью» (чужие MR) | нет | 6 |
| Поповер в менюбаре | только иконка | 7 |
| Настройки вкладками, цвет проекта | одна форма | 8 |
| Кнопка «Открыть в Jira», тосты, полоски активности | нет | 9 |

## Global Constraints

- Запись в Jira — только `transitions` и `comment`. Git не пишется вовсе.
- Токены только в Keychain, в логи и UI не попадают.
- Синхронизация не падает целиком из-за одного проекта.
- Все ответы Jira мапятся в `status_category` (`todo|progress|done`), а не в имена статусов.
- Тексты интерфейса — русские, ключи задач моноширинным.

## Review Focus

1. **Задача без ветки и MR в видах «Доска»/«Матрица»** — должна стоять в своей колонке, а не исчезать.
2. **MR в другую ветку** (не в `develop`) — не считается ревью и не попадает в раздел.
3. **Дайджест на пустой базе** — блок не рисуется вовсе, а не показывает три пустые строки.
4. **Проект без досок в конфиге** — попадает в одну синтетическую доску «Всё», а не падает.
5. **Матрица на большом списке** — итоги считают все задачи, а не первую страницу.

---

### Task 1: Git — ветки, коммиты и MR

**Files:**
- Create: `src-tauri/src/git/mod.rs`
- Create: `src-tauri/src/git/mr.rs`
- Modify: `src-tauri/src/sync.rs`
- Modify: `src-tauri/src/settings.rs` (тип `RepoConfig` уже есть)
- Test: `src-tauri/tests/git.rs`

**Interfaces:**
- Consumes: `RepoConfig { path, integration_branch }`, `Store`.
- Produces:
  - `pub fn find_refs(repo: &Path, key: &str) -> Result<Refs>` → `Refs { branches: Vec<String>, commits: Vec<Commit> }`
  - `pub struct Commit { pub sha: String, pub msg: String, pub date: String }`
  - `pub enum MrProvider { GitLab { base_url: String, token: String } }`
  - `pub async fn detect_mr(p: &MrProvider, project: &str, key: &str, target: &str) -> Result<Option<Mr>>`
  - `pub struct Mr { pub num: String, pub target: String, pub state: String }`
  - `pub fn sync_links(store: &Store, project_id: &str, key: &str, refs: &Refs, mr: Option<&Mr>) -> Result<()>`

- [ ] **Step 1: Тест на поиск ветки и коммитов**

```rust
#[test]
fn finds_branch_and_commits_by_key() {
    let repo = temp_repo(&[("feature/ABC-412-retries", "fix: retry ABC-412")]);
    let refs = find_refs(&repo, "ABC-412").unwrap();
    assert_eq!(refs.branches, vec!["feature/ABC-412-retries"]);
    assert_eq!(refs.commits.len(), 1);
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test --test git`
Expected: FAIL — `find_refs` не существует.

- [ ] **Step 3: Реализовать `find_refs`**

`/usr/bin/git -C {repo} for-each-ref --format=%(refname:short) refs/heads refs/remotes` и фильтр по `contains(key)`. Коммиты: `git log --all --grep={key} --format=%H%x09%s%x09%aI -n 20`. Ошибки git — `AppError::Git`, не паника.

- [ ] **Step 4: Тест на задачу без ветки**

```rust
#[test]
fn task_without_branch_returns_empty() {
    let repo = temp_repo(&[("main", "chore: init")]);
    let refs = find_refs(&repo, "ABC-999").unwrap();
    assert!(refs.branches.is_empty() && refs.commits.is_empty());
}
```

- [ ] **Step 5: MR через GitLab**

`GET {base}/api/v4/projects/{urlencode(path)}/merge_requests?source_branch=…&target_branch=…&state=opened`, где `path` берётся из `git remote get-url origin` (обрезать `.git` и хост). Без провайдера `detect_mr` возвращает `Ok(None)`.

- [ ] **Step 6: Записать в store**

`sync_links`: `DELETE FROM link WHERE task_id = ?` затем insert веток (`kind='branch'`, `reference=branch`), коммитов (`kind='commit'`, `reference=sha`, `title=msg`), MR (`kind='mr'`, `reference='!num target'`). `has_branch` и `mr_num` в `TaskRow` читаются из `link`, поэтому UI менять не нужно.

- [ ] **Step 7: Встроить в синхронизацию**

`sync_now`: после задач, для каждого `RepoConfig` проекта вызвать `find_refs` и `detect_mr`, ошибку репозитория писать в отчёт, не прерывая остальные.

- [ ] **Step 8: Проверить на живом клоне**

Run: `pnpm tauri dev` → «Синхронизировать»
Expected: у задачи с веткой в списке появляется `!N → develop` и метка «можно ревьюить»; без ветки — статус.

- [ ] **Step 9: Коммит**

```bash
git add src-tauri/src/git src-tauri/tests/git.rs src-tauri/src/sync.rs
git commit -m "feat: read git refs and detect open mr into integration branch"
```

---

### Task 2: Дайджест «Сегодня»

**Files:**
- Create: `src-tauri/src/digest.rs`
- Modify: `src-tauri/src/store/mod.rs` (таблица `digest_item`)
- Modify: `src-tauri/src/commands.rs`
- Create: `src/ui/Digest.tsx`
- Modify: `src/App.tsx`
- Test: `src-tauri/tests/digest.rs`

**Interfaces:**
- Consumes: `Store` (задачи, события, ссылки).
- Produces:
  - `pub struct DigestItem { pub task_id: String, pub key: String, pub kind: DigestKind, pub text: String }`
  - `pub enum DigestKind { StatusChanged, Stale, MrOpened, Reopened }`
  - `pub fn build_digest(store: &Store, now: &str) -> Result<Vec<DigestItem>>`
  - команда `digest_get() -> Vec<DigestItem>`
  - `Digest({ items, onSelect })` в `src/ui/Digest.tsx`

- [ ] **Step 1: Тест на порядок и состав**

```rust
#[test]
fn digest_reports_mr_and_stale_before_status() {
    let store = seeded_store();
    let items = build_digest(&store, "2026-12-05T10:00:00").unwrap();
    assert_eq!(items[0].kind, DigestKind::MrOpened);
    assert!(items.iter().any(|i| i.kind == DigestKind::Stale));
    assert!(items.len() <= 5);
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test --test digest`
Expected: FAIL.

- [ ] **Step 3: Реализовать `build_digest`**

Правила: MR, открытый за последние 24 часа → `MrOpened`; статус не менялся ≥ 5 дней → `Stale`; событие `status` за 24 часа → `StatusChanged`. Сортировка: `MrOpened`, `Stale`, `StatusChanged`, `Reopened`; максимум 5 строк.

- [ ] **Step 4: Тест на пустую базу**

```rust
#[test]
fn empty_store_yields_no_items() {
    let store = Store::open_in_memory().unwrap();
    assert!(build_digest(&store, "2026-12-05T10:00:00").unwrap().is_empty());
}
```

- [ ] **Step 5: Компонент**

`Digest.tsx` рисует три-пять строк «ключ + текст», клик выбирает задачу. Если `items.length === 0` — не рендерится (не пустой блок).

- [ ] **Step 6: Вставить в панель списка**

`App.tsx`: перед `ListPane` при `view === today`, стили — `.digest` из прототипа.

- [ ] **Step 7: Коммит**

```bash
git add src-tauri/src/digest.rs src-tauri/tests/digest.rs src/ui/Digest.tsx src/App.tsx
git commit -m "feat: digest of changes since last look"
```

---

### Task 3: Доски в конфиге и сайдбаре

**Files:**
- Modify: `src-tauri/src/settings.rs`
- Modify: `src-tauri/src/sync.rs`
- Modify: `src-tauri/src/store/mod.rs`
- Modify: `src/App.tsx`
- Test: `src-tauri/tests/boards.rs`

**Interfaces:**
- Consumes: `Settings`, `JiraClient::search`.
- Produces:
  - `pub struct BoardConfig { pub id: String, pub name: String, pub jql: String }`
  - `ProjectConfig.boards: Vec<BoardConfig>` (`#[serde(default)]`)
  - `Store::set_task_boards(task_id, board_ids: &[String])`
  - `Store::boards_with_counts(mine_only: bool) -> Vec<(String, String, usize)>`

- [ ] **Step 1: Тест на проект без досок**

```rust
#[test]
fn project_without_boards_gets_default_board() {
    let boards = effective_boards(&project_without_boards());
    assert_eq!(boards.len(), 1);
    assert_eq!(boards[0].name, "Всё");
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test --test boards`
Expected: FAIL.

- [ ] **Step 3: Реализовать `effective_boards(&ProjectConfig) -> Vec<BoardConfig>`**

Если `boards` пуст — вернуть одну доску `id = "{project_id}-all"`, `name = "Всё"`, `jql = project.jql`.

- [ ] **Step 4: Синхронизация досок**

`sync_now`: для каждой доски выполнить её `jql`, собрать `task_id → board_ids` и вызвать `set_task_boards`. Ошибка доски не роняет проект.

- [ ] **Step 5: Сайдбар**

`App.tsx`: под проектом — доски с счётчиками из `boards_with_counts`, клик фильтрует `tasks_list` по `board`.

- [ ] **Step 6: Коммит**

```bash
git add src-tauri/src/settings.rs src-tauri/src/sync.rs src-tauri/src/store src-tauri/tests/boards.rs src/App.tsx
git commit -m "feat: boards per project from jql filters"
```

---

### Task 4: Вид «Доска»

**Files:**
- Create: `src/ui/BoardView.tsx`
- Modify: `src/App.tsx`
- Modify: `src/ui/styles/panes.css`
- Test: `src/ui/board.test.ts`

**Interfaces:**
- Consumes: `TaskRow[]`.
- Produces:
  - `groupByStatus(rows: TaskRow[]): { todo: TaskRow[]; progress: TaskRow[]; done: TaskRow[] }`
  - `BoardView({ rows, selected, onSelect })`

- [ ] **Step 1: Тест на раскладку по колонкам**

```ts
it("puts a task without branch into its status column", () => {
  const cols = groupByStatus([{ ...row, status_category: "todo", has_branch: false }]);
  expect(cols.todo).toHaveLength(1);
  expect(cols.progress).toHaveLength(0);
});
```

- [ ] **Step 2: Запустить — падает**

Run: `pnpm vitest run src/ui/board.test.ts`
Expected: FAIL.

- [ ] **Step 3: Реализовать `groupByStatus`**

Три колонки: `To Do`, `In Progress`, `Done` по `status_category`; задача без ветки и MR остаётся в своей колонке (Review Focus 1).

- [ ] **Step 4: Компонент и переключатель**

`BoardView` — колонки с карточками (ключ, заголовок, мета). В `App.tsx` — сегмент «Список / Доска / Матрица» в шапке панели.

- [ ] **Step 5: Проверить на демо-данных**

Run: `pnpm dev`, открыть `localhost:1420`, переключить вид.
Expected: три колонки, карточки на месте, выбор карточки открывает карточку справа.

- [ ] **Step 6: Коммит**

```bash
git add src/ui/BoardView.tsx src/ui/board.test.ts src/App.tsx src/ui/styles/panes.css
git commit -m "feat: board view by status category"
```

---

### Task 5: Вид «Матрица»

**Files:**
- Create: `src/ui/MatrixView.tsx`
- Modify: `src/App.tsx`
- Test: `src/ui/matrix.test.ts`

**Interfaces:**
- Consumes: `TaskRow[]`, `boards: { id, name }[]`.
- Produces: `matrixRows(rows: TaskRow[], boards: { id: string; name: string }[]): MatrixRow[]`
- `MatrixRow { board: string; cells: { todo: TaskRow[]; progress: TaskRow[]; done: TaskRow[] }; total: number; isTotals?: boolean; totals?: { todo: number; progress: number; done: number } }`

- [ ] **Step 1: Тест на итоги**

```ts
it("counts totals per status across boards", () => {
  const rows = matrixRows(tasks, boards);
  expect(rows[0].total).toBe(3);
  expect(rows.at(-1)?.totals?.progress).toBe(2);
});

it("counts every task, not just the first page", () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ ...row, id: `abc:ABC-${i}` }));
  const rows = matrixRows(many, boards);
  expect(rows.at(-1)?.totals?.todo ?? 0).toBe(120);
});
```

- [ ] **Step 2: Запустить — падает**

Run: `pnpm vitest run src/ui/matrix.test.ts`
Expected: FAIL.

- [ ] **Step 3: Реализовать `matrixRows`**

Строки — доски, столбцы — три категории, последняя строка «Итого». Задача без доски попадает в синтетическую строку «Без доски» (Review Focus 4).

- [ ] **Step 4: Компонент**

`MatrixView` — таблица с уменьшенными карточками и горизонтальным скроллом при нехватке ширины.

- [ ] **Step 5: Коммит**

```bash
git add src/ui/MatrixView.tsx src/ui/matrix.test.ts src/App.tsx
git commit -m "feat: matrix view boards by statuses"
```

---

### Task 6: Раздел «Ревью»

**Files:**
- Modify: `src-tauri/src/store/mod.rs` (`review_tasks`)
- Modify: `src-tauri/src/commands.rs`
- Modify: `src/App.tsx`
- Test: `src-tauri/tests/review.rs`

**Interfaces:**
- Consumes: `Store` (link kind='mr', is_mine=false).
- Produces: `Store::review_tasks() -> Vec<TaskRow>`, команда `tasks_review()`.

- [ ] **Step 1: Тест: только чужие MR в интеграционную ветку**

```rust
#[test]
fn review_lists_only_foreign_open_mrs() {
    let store = seeded_store();
    let rows = store.review_tasks().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].key, "ABC-455");
}
```

- [ ] **Step 2: Запустить — падает**

Run: `cargo test --test review`
Expected: FAIL.

- [ ] **Step 3: Реализовать запрос**

`SELECT ... FROM task t JOIN link l ON l.task_id=t.id AND l.kind='mr' WHERE t.is_mine=0`, MR только с `state='opened'` и целью `integration_branch` (Review Focus 2).

- [ ] **Step 4: Пункт в сайдбаре**

`App.tsx`: «Ревью» с счётчиком, фильтр передаёт `view: review`; карточка открывается в обычном `DetailPane` без кнопок записи.

- [ ] **Step 5: Коммит**

```bash
git add src-tauri/src/store/mod.rs src-tauri/tests/review.rs src/App.tsx
git commit -m "feat: review section for foreign merge requests"
```

---

### Task 7: Поповер в менюбаре

**Files:**
- Create: `src-tauri/src/tray.rs`
- Modify: `src-tauri/src/lib.rs`
- Create: `src/ui/Popover.tsx`
- Test: ручная проверка в шаге 4

**Interfaces:**
- Consumes: `digest_get`, `tasks_list`.
- Produces: окно `popover` 340×420, `tray::show_popover(app)`.

- [ ] **Step 1: Окно**

В `tauri.conf.json` второе окно `popover`: `visible:false`, `decorations:false`, `alwaysOnTop:true`, `width:340`, `height:420`.

- [ ] **Step 2: Позиционирование**

`tray.rs`: по клику на иконку вычислить позицию менюбара (`tauri::tray::TrayIconEvent::Click { position, .. }`) и поставить окно под иконкой; повторный клик скрывает.

- [ ] **Step 3: Содержимое**

`Popover.tsx`: три строки дайджеста, «Открыть окно» (показывает главное окно и закрывает поповер), «Настройки».

- [ ] **Step 4: Ручная проверка**

Run: `pnpm tauri dev`, клик по иконке в менюбаре.
Expected: поповер под иконкой, клик мимо закрывает, «Открыть окно» поднимает главное.

- [ ] **Step 5: Коммит**

```bash
git add src-tauri/src/tray.rs src-tauri/src/lib.rs src-tauri/tauri.conf.json src/ui/Popover.tsx
git commit -m "feat: menu bar popover with digest"
```

---

### Task 8: Настройки вкладками и цвет проекта

**Files:**
- Modify: `src/ui/SettingsSheet.tsx`
- Modify: `src-tauri/src/settings.rs`
- Modify: `src/ui/ListPane.tsx`
- Test: `src/ui/colors.test.ts`

**Interfaces:**
- Consumes: `Settings`.
- Produces: `ProjectConfig.color: Option<String>`; `projectColor(id, projects)` вместо хеша.

- [ ] **Step 1: Тест на приоритет цвета**

```ts
it("uses configured color over the generated one", () => {
  expect(projectColor("abc", [{ id: "abc", color: "#6fc2bd" }])).toBe("#6fc2bd");
  expect(projectColor("abc", [])).toMatch(/^#[0-9a-f]{6}$/);
});
```

- [ ] **Step 2: Запустить — падает**

Run: `pnpm vitest run src/ui/colors.test.ts`
Expected: FAIL.

- [ ] **Step 3: Реализовать `projectColor`**

Настроенный цвет → он; иначе детерминированный из палитры прототипа (6 значений).

- [ ] **Step 4: Вкладки**

`SettingsSheet`: «Проекты», «ИИ», «Вид». «ИИ» — endpoint и модель (пока только сохранение, без вызовов), «Вид» — масштаб текста 100/115/130%, применяется `document.documentElement.style.fontSize`.

- [ ] **Step 5: Коммит**

```bash
git add src/ui/SettingsSheet.tsx src-tauri/src/settings.rs src/ui/ListPane.tsx src/ui/colors.test.ts
git commit -m "feat: settings tabs and per-project color"
```

---

### Task 9: Хром — Jira-ссылки, тосты, полоски

**Files:**
- Modify: `src/ui/DetailPane.tsx`
- Create: `src/ui/Toast.tsx`
- Modify: `src/ui/ListPane.tsx`
- Modify: `src/ui/styles/panes.css`

**Interfaces:**
- Consumes: `ProjectConfig.base_url`.
- Produces: `openInJira(key, baseUrl)`; `toast(message, kind)`.

- [ ] **Step 1: «Открыть в Jira»**

Кнопка в шапке карточки: `opener.openUrl("{base}/browse/{key}")`; для эпика — та же функция с `epic_key`. Ключи задач открываются только если `base_url` известен.

- [ ] **Step 2: Тосты**

`Toast.tsx`: очередь с автоскрытием 4 с, ошибка — `var(--warn)`, успех — `var(--good)`. Использовать в статусах и комментариях вместо инлайн-ошибок в шапке.

- [ ] **Step 3: Полоски активности**

В строке списка — 7 узких столбиков (последние 7 дней с коммитами), как в прототипе; данные из `link.kind='commit'` по датам.

- [ ] **Step 4: Проверка**

Run: `pnpm dev` (витрина) — проверить кнопку, тост по ошибке отправки комментария, полоски у задач с коммитами.

- [ ] **Step 5: Коммит**

```bash
git add src/ui/Toast.tsx src/ui/DetailPane.tsx src/ui/ListPane.tsx src/ui/styles/panes.css
git commit -m "feat: jira links, toasts and activity strips"
```

---

## Что остаётся за пределами этого плана

**Ассистент и разбор чужого MR в чате** — отдельный план: нужен endpoint с tool calling, инструменты только на чтение и кнопка «Спросить». Сейчас кнопка в карточке стоит неактивной намеренно.

**Периодическая синхронизация** (раз в 5 минут) — одна задача после того, как паритет закрыт: таймер бессмысленно включать, пока виды и дайджест не готовы.
