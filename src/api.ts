import { invoke } from "@tauri-apps/api/core";

/** В браузере (без Tauri) показываем витрину, чтобы можно было смотреть вёрстку. */
const DEMO = typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);

const demoRows: TaskRow[] = [
  {
    id: "ABC:ABC-412",
    key: "ABC-412",
    project_id: "ABC",
    title: "Починить ретрай в очереди",
    status: "In Progress",
    status_category: "progress",
    updated: new Date().toISOString(),
    has_branch: true,
    mr_num: null,
    mr_target: null,
    is_mine: true,
  },
  {
    id: "ABC:ABC-390",
    key: "ABC-390",
    project_id: "ABC",
    title: "Экспорт отчёта в CSV",
    status: "In Progress",
    status_category: "progress",
    updated: new Date(Date.now() - 86400000).toISOString(),
    has_branch: true,
    mr_num: "!220",
    mr_target: "develop",
    is_mine: true,
  },
  {
    id: "ABC:ABC-401",
    key: "ABC-401",
    project_id: "ABC",
    title: "Убрать N+1 в биллинге",
    status: "To Do",
    status_category: "todo",
    updated: new Date(Date.now() - 3 * 86400000).toISOString(),
    has_branch: false,
    mr_num: null,
    mr_target: null,
    is_mine: true,
  },
  {
    id: "PLAVNO:PLAVNO-501",
    key: "PLAVNO-501",
    project_id: "PLAVNO",
    title: "QR-меню: вход и просмотр",
    status: "In Progress",
    status_category: "progress",
    updated: new Date(Date.now() - 2 * 3600000).toISOString(),
    has_branch: true,
    mr_num: "!231",
    mr_target: "develop",
    is_mine: true,
  },
];

const demoPeople: Record<string, [string, string]> = {
  "ABC-412": ["Анна Ширшова", "High"],
  "ABC-390": ["Рыбаков Александр", "Medium"],
  "ABC-401": ["Владимир Подъяпольский", "Low"],
  "ABC-380": ["Анна Ширшова", "Medium"],
  "PLAVNO-501": ["Рыбаков Александр", "High"],
  "OIL-10": ["Владимир Подъяпольский", "Low"],
  "PH-3": ["Анна Ширшова", "Medium"],
};
const demTypes: Record<string, string> = {
  "ABC-412": "Ошибка",
  "ABC-390": "Задача",
  "ABC-401": "Задача",
  "ABC-380": "История",
  "PLAVNO-501": "Feature",
  "OIL-10": "Задача",
  "PH-3": "Задача",
};
for (const row of demoRows) {
  const [assignee, priority] = demoPeople[row.key] ?? [];
  row.assignee = assignee ?? null;
  row.priority = priority ?? null;
  row.issue_type = demTypes[row.key] ?? null;
}

const demoDetail = (id: string): TaskDetail => ({
  row: demoRows.find((r) => r.id === id) ?? demoRows[0],
  description:
    "В шапке страницы оплаты заказа из r_keeper и iikoCloud при любом количестве блюд используется одна форма слова — «блюд». При одном блюде получается «1 блюд», при двух — «2 блюд».\n\nШаги воспроизведения: открыть страницу оплаты, добавить одно блюдо, затем два, затем одиннадцать.",
  description_blocks: [
    {
      type: "paragraph",
      spans: [
        { text: "В шапке страницы оплаты заказа из " },
        { text: "r_keeper", marks: ["strong"] },
        { text: " и " },
        { text: "iikoCloud", marks: ["strong"] },
        {
          text: " при любом количестве блюд используется одна форма слова — «блюд». При одном блюде получается «1 блюд», при двух — «2 блюд».",
        },
      ],
    },
    { type: "heading", level: 3, spans: [{ text: "Шаги воспроизведения" }] },
    {
      type: "list",
      ordered: true,
      items: [
        { blocks: [{ type: "paragraph", spans: [{ text: "Открыть страницу оплаты заказа." }] }] },
        { blocks: [{ type: "paragraph", spans: [{ text: "Добавить в заказ одно блюдо." }] }] },
        { blocks: [{ type: "paragraph", spans: [{ text: "Добавить два блюда." }] }] },
        {
          blocks: [
            {
              type: "paragraph",
              spans: [
                { text: "Довести до одиннадцати — " },
                { text: "«11 блюд»", marks: ["code"] },
                { text: " совпадает случайно." },
              ],
            },
          ],
        },
      ],
    },
    {
      type: "paragraph",
      spans: [
        { text: "Правило склонения уже есть в " },
        { text: "plural.ts", marks: ["code"] },
        { text: ", но в шапке оплаты берётся другая функция из " },
        { text: "format.ts", marks: ["code"] },
        { text: ". Подробнее — в " },
        { text: "задаче ABC-390", href: "https://example.atlassian.net/browse/ABC-390" },
        { text: "." },
      ],
    },
  ],
  epic_key: "ABC-100",
  epic_summary: "Биллинг: новый шлюз",
  epic_color: "#ff8b00",
  epic_colors: [
    ["ABC-100", "#ff8b00"],
    ["ABC-399", "#2684ff"],
  ],
  reporter: "Анна Ширшова",
  assignee: "Анна Ширшова",
  fields: [
    ["issuetype", "Тип", "Ошибка"],
    ["priority", "Приоритет", "Medium"],
    ["components", "Компоненты", "payments, ui"],
    ["labels", "Метки", "i18n, plural"],
    ["versions", "Затронуты версии", "14.09"],
    ["platform", "Platform", "FE"],
    ["customfield_10016", "Story Points", "5"],
    [
      "customfield_10020",
      "Sprint",
      "com.atlassian.greenhopper.service.sprint.Sprint@37824ff5[activateDate=2026-09-17T20:41:39.551Z,name=14.09,state=ACTIVE]",
    ],
    ["customfield_10101", "Команда", "Payments"],
    ["created", "Создано", "2026-11-25T11:17:24.000+0300"],
    ["customfield_19999", "Development", "{summaryBean=com.atlassian.jira.plugin...}"],
    ["customfield_19998", "Rank", "0|i005tj:"],
  ],
  events: [
    {
      kind: "comment",
      from_value: null,
      to_value: "Логи приложила, на стейдже воспроизводится стабильно.",
      blocks: [
        {
          type: "paragraph",
          spans: [
            { text: "Логи приложила, на " },
            { text: "стейдже", marks: ["strong"] },
            { text: " воспроизводится стабильно." },
          ],
        },
      ],
      author: "Марина Ковалёва",
      at: "2026-12-04T12:00:00.000+0300",
    },
    {
      kind: "comment",
      from_value: null,
      to_value: "Похоже на гонку в воркере. Ретрай срабатывает только на первом сообщении пачки.",
      author: "Ты",
      at: "2026-12-05T10:00:00.000+0300",
    },
    {
      kind: "comment",
      from_value: null,
      to_value:
        "[Alexander Rybakov](https://git.plvn.cc/arybakov) mentioned this issue in a commit of plvn / web_client on branch feature/PLAVNO-403-404: «FIX: PLAVNO-403, PLAVNO-404». Длинный автоматический комментарий от GitLab, который раньше растягивал блок обсуждения на пол-экрана.",
      blocks: [
        {
          type: "paragraph",
          spans: [
            { text: "Alexander Rybakov", href: "https://git.plvn.cc/arybakov" },
            {
              text: " mentioned this issue in a commit of plvn / web_client on branch feature/PLAVNO-403-404: «FIX: PLAVNO-403, PLAVNO-404».",
            },
          ],
        },
      ],
      author: "GitLab",
      at: "2026-12-04T10:00:00.000+0300",
    },
  ],
  links: [
    { kind: "branch", reference: "feature/ABC-412-retries", title: null, updated_at: null },
    {
      kind: "commit",
      reference: "a1b2c3d",
      title: "fix: retry every message in batch",
      updated_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    },
    {
      kind: "commit",
      reference: "e4f5a6b",
      title: "test: batch retry case",
      updated_at: new Date(Date.now() - 3 * 86400000).toISOString(),
    },
    { kind: "mr", reference: "!220 develop", title: "open", updated_at: null },
  ],
});

demoRows.forEach((r) => {
  r.jira_project = r.project_id;
});

const demoActivity = [
  [1, 1, 1, 0, 1, 0, 0],
  [0, 1, 1, 1, 1, 0, 0],
  [0, 0, 1, 0, 0, 0, 0],
  [0, 0, 0, 1, 1, 1, 1],
];
demoRows.forEach((r, i) => {
  r.activity = demoActivity[i] ?? [0, 0, 0, 0, 0, 0, 0];
  r.branch = r.has_branch ? `feature/${r.key.toLowerCase()}` : null;
  r.boards = r.project_id === "ABC" ? ["ABC-s42"] : ["PLAVNO-qr"];
});
// ещё два проекта Jira на том же подключении — как в реальном Jira
demoRows.push(
  {
    id: "PLAVNO:OIL-10",
    key: "OIL-10",
    project_id: "PLAVNO",
    jira_project: "OIL",
    title: "Сезонное меню: согласование",
    status: "In Progress",
    status_category: "progress",
    updated: new Date(Date.now() - 2 * 86400000).toISOString(),
    has_branch: false,
    mr_num: null,
    mr_target: null,
    is_mine: true,
  },
  {
    id: "PLAVNO:PH-3",
    key: "PH-3",
    project_id: "PLAVNO",
    jira_project: "PH",
    title: "Вкладка «Персонал»: доступы",
    status: "To Do",
    status_category: "todo",
    updated: new Date(Date.now() - 5 * 86400000).toISOString(),
    has_branch: false,
    mr_num: null,
    mr_target: null,
    is_mine: true,
  },
);
const demoDue = ["2026-12-06", "2026-12-12", "2026-12-02", null, "2026-12-04", "2026-12-15"];
demoRows.forEach((r, i) => {
  r.due = demoDue[i] ?? null;
});
demoRows[4].boards = ["OIL-oil"];
demoRows[5].boards = ["PH-ph"];
demoRows[4].activity = [1, 0, 1, 1, 0, 1, 0];
demoRows[5].activity = [0, 0, 0, 1, 0, 0, 0];
const demoCommits: Record<string, number> = {
  "ABC-412": 2,
  "ABC-390": 2,
  "PLAVNO-501": 3,
  "OIL-10": 1,
};
demoRows.forEach((r) => {
  r.commit_count = demoCommits[r.key] ?? 0;
});
// Закрытая задача для проверки тумблера «Показать готовые» — по умолчанию скрыта.
demoRows.push({
  id: "ABC:ABC-380",
  key: "ABC-380",
  project_id: "ABC",
  jira_project: "ABC",
  title: "Релиз 14.10",
  status: "Done",
  status_category: "done",
  updated: new Date(Date.now() - 4 * 86400000).toISOString(),
  has_branch: false,
  mr_num: null,
  mr_target: null,
  is_mine: true,
  branch: null,
  activity: [0, 0, 0, 1, 0, 0, 0],
  boards: ["ABC-s42"],
  due: null,
  commit_count: 0,
});

export type AuthMode = "cloud" | "dc";

export interface RepoConfig {
  path: string;
  integration_branch: string;
}

export interface ProjectConfig {
  id: string;
  name: string;
  base_url: string;
  auth: AuthMode;
  email: string | null;
  jql: string;
  project_key?: string;
  repos: RepoConfig[];
  /** Подписи и цвета досок (проектов Jira) внутри компании. */
  subprojects?: { key: string; name?: string | null; color?: string | null }[];
  boards: {
    id: string;
    name: string;
    jql: string;
    color?: string | null;
    jira_board_id?: number | null;
    jira_project?: string | null;
  }[];
  mr_base_url?: string | null;
  color?: string | null;
}

export interface Settings {
  projects: ProjectConfig[];
}

const demoSettings: Settings = {
  projects: [
    {
      id: "PLAVNO",
      name: "Плавно",
      base_url: "https://jira.plvn.cc",
      auth: "dc",
      email: null,
      jql: "assignee = currentUser() AND project = PLAVNO",
      repos: [{ path: "/Users/me/Code/plavno-web", integration_branch: "develop" }],
      boards: [
        {
          id: "PLAVNO-qr",
          name: "QR Меню",
          jql: "project = PLAVNO AND board = 42",
          color: "#6fc2bd",
          jira_project: "PLAVNO",
        },
        {
          id: "OIL-oil",
          name: "Разработка",
          jql: "project = OIL AND board = 51",
          color: "#6fd39a",
          jira_project: "OIL",
        },
        {
          id: "PH-ph",
          name: "Персонал",
          jql: "project = PH AND board = 52",
          color: "#e08cb0",
          jira_project: "PH",
        },
      ],
      subprojects: [
        { key: "PLAVNO", name: "PLAVNO", color: "#6fc2bd" },
        { key: "OIL", name: "OIL", color: "#6fd39a" },
        { key: "PH", name: "PH", color: "#e08cb0" },
      ],
      mr_base_url: "https://git.plvn.cc",
      color: "#6fc2bd",
    },
    {
      id: "ABC",
      name: "ABC · Payments",
      base_url: "https://acme.atlassian.net",
      auth: "cloud",
      email: "me@acme.dev",
      jql: "assignee = currentUser() AND project = ABC",
      repos: [{ path: "/Users/me/Code/abc-payments", integration_branch: "develop" }],
      boards: [
        {
          id: "ABC-s42",
          name: "s42",
          jql: "project = ABC AND sprint = 42",
          color: "#7c9cff",
          jira_project: "ABC",
        },
      ],
      mr_base_url: null,
      color: "#7c9cff",
    },
  ],
};

export const getSettings = () =>
  DEMO ? Promise.resolve(demoSettings) : invoke<Settings>("settings_get");
export const saveSettings = (settings: Settings) =>
  DEMO ? Promise.resolve() : invoke<void>("settings_save", { settings });
export const setToken = (projectId: string, token: string) =>
  DEMO ? Promise.resolve() : invoke<void>("token_set", { projectId, token });
export const clearToken = (projectId: string) =>
  DEMO ? Promise.resolve() : invoke<void>("token_clear", { projectId });
export const tokenPresent = (projectId: string) =>
  DEMO ? Promise.resolve(true) : invoke<boolean>("token_present", { projectId });

const demoGitlabTokens = new Set<string>();
export const setGitlabToken = (projectId: string, token: string) => {
  if (DEMO) {
    demoGitlabTokens.add(projectId);
    return Promise.resolve();
  }
  return invoke<void>("gitlab_token_set", { projectId, token });
};
export const clearGitlabToken = (projectId: string) => {
  if (DEMO) {
    demoGitlabTokens.delete(projectId);
    return Promise.resolve();
  }
  return invoke<void>("gitlab_token_clear", { projectId });
};
export const gitlabTokenPresent = (projectId: string) =>
  DEMO
    ? Promise.resolve(demoGitlabTokens.has(projectId))
    : invoke<boolean>("gitlab_token_present", { projectId });

export const testConnection = (projectId: string) =>
  DEMO ? Promise.resolve("Подключено (демо)") : invoke<string>("jira_test_connection", { projectId });

export interface TaskFilter {
  mine_only: boolean;
  project: string | null;
  jira_project?: string | null;
  board: string | null;
  query: string | null;
  /** false — скрыть закрытые/готовые задачи. */
  include_done?: boolean;
}

export interface TaskRow {
  id: string;
  key: string;
  project_id: string;
  jira_project?: string;
  title: string;
  status: string;
  status_category: string;
  issue_type?: string | null;
  updated: string;
  has_branch: boolean;
  /** Сколько коммитов по ключу нашлось в клоне. */
  commit_count?: number;
  mr_num: string | null;
  mr_target: string | null;
  is_mine: boolean;
  branch?: string | null;
  activity?: number[];
  boards?: string[];
  due?: string | null;
  assignee?: string | null;
  priority?: string | null;
}

export interface SyncReport {
  project_id: string;
  fetched: number;
  updated: number;
  error: string | null;
}

export interface TextSpan {
  text: string;
  marks?: string[];
  href?: string | null;
}

export interface DescriptionListItem {
  blocks: DescriptionBlock[];
}

export type DescriptionBlock =
  | { type: "paragraph"; spans: TextSpan[] }
  | { type: "heading"; level: number; spans: TextSpan[] }
  | { type: "list"; ordered: boolean; items: DescriptionListItem[] }
  | { type: "code_block"; language: string | null; text: string }
  | { type: "quote"; blocks: DescriptionBlock[] }
  | { type: "table"; headers: TextSpan[][]; rows: TextSpan[][][] }
  | { type: "rule" };

export interface TaskLink {
  kind: string;
  reference: string;
  title: string | null;
  /** Для коммитов — дата коммита. */
  updated_at?: string | null;
  repository?: string | null;
  insertions?: number | null;
  deletions?: number | null;
}

export interface TaskDetail {
  row: TaskRow;
  description: string;
  /** Блоки ADF с бэкенда; HTML в них нет и не будет. */
  description_blocks: DescriptionBlock[];
  epic_key: string | null;
  epic_summary: string | null;
  epic_color?: string | null;
  epic_colors?: [string, string][];
  reporter: string | null;
  assignee: string | null;
  fields: [string, string, string][];
  events: {
    kind: string;
    from_value: string | null;
    to_value: string | null;
    author: string | null;
    at: string;
    blocks?: DescriptionBlock[];
  }[];
  links: TaskLink[];
}

export const listTasks = (filter: TaskFilter) =>
  DEMO
    ? Promise.resolve(
        demoRows.filter((r) => {
          if (filter.mine_only && !r.is_mine) return false;
          if (filter.include_done === false && r.status_category === "done") return false;
          if (filter.project && r.project_id !== filter.project) return false;
          if (filter.jira_project && (r.jira_project || r.project_id) !== filter.jira_project) {
            return false;
          }
          if (filter.board && !(r.boards ?? []).includes(filter.board)) return false;
          if (filter.query) {
            const q = filter.query.trim().toLowerCase();
            if (!`${r.key} ${r.title}`.toLowerCase().includes(q)) return false;
          }
          return true;
        }),
      )
    : invoke<TaskRow[]>("tasks_list", { filter });
export const syncNow = () =>
  DEMO
    ? Promise.resolve([{ project_id: "ABC", fetched: 4, updated: 4, error: null }])
    : invoke<SyncReport[]>("sync_now");

export interface SyncStep {
  id: string;
  label: string;
  status: "queued" | "running" | "done" | "failed";
  logs: string[];
}

export interface SyncProgress {
  running: boolean;
  stage: string;
  detail: string;
  done: number;
  total: number;
  steps: SyncStep[];
}

export const getSyncProgress = () =>
  DEMO
    ? Promise.resolve({
        running: false,
        stage: "",
        detail: "",
        done: 0,
        total: 0,
        steps: [],
      })
    : invoke<SyncProgress>("sync_progress");
export const getTask = (taskId: string) =>
  DEMO ? Promise.resolve(demoDetail(taskId)) : invoke<TaskDetail | null>("task_get", { taskId });

export interface TaskAttachment {
  filename: string;
  mime_type: string;
  size: number;
  data_url: string | null;
}

export const getTaskAttachments = (taskId: string) =>
  DEMO
    ? Promise.resolve<TaskAttachment[]>([])
    : invoke<TaskAttachment[]>("task_attachments", { taskId });

export const openTaskAttachment = (taskId: string, filename: string) =>
  DEMO
    ? Promise.resolve("")
    : invoke<string>("task_attachment_open", { taskId, filename });

export interface Transition {
  id: string;
  name: string;
  to_status: string;
  to_status_category: string;
}

export const taskTransitions = (taskId: string) =>
  DEMO
    ? Promise.resolve([
        { id: "31", name: "В работу", to_status: "In Progress", to_status_category: "progress" },
        { id: "41", name: "Готово", to_status: "Done", to_status_category: "done" },
      ])
    : invoke<Transition[]>("task_transitions", { taskId });
export const taskTransition = (taskId: string, transitionId: string) =>
  DEMO
    ? Promise.reject(new Error("Демо-режим: смена статуса в Jira недоступна"))
    : invoke<void>("task_transition", { taskId, transitionId });

export const getDraft = (taskId: string) =>
  DEMO ? Promise.resolve("") : invoke<string | null>("comment_draft_get", { taskId });
export const saveDraft = (taskId: string, text: string) =>
  DEMO ? Promise.resolve() : invoke<void>("comment_draft_save", { taskId, text });
export const sendComment = (taskId: string, text: string) =>
  DEMO
    ? Promise.reject(new Error("Демо-режим: отправка комментария в Jira недоступна"))
    : invoke<void>("comment_send", { taskId, text });

export interface DigestItem {
  task_id: string;
  key: string;
  kind: "due_overdue" | "due_soon" | "mr_opened" | "status_changed";
  text: string;
}

export const getDigest = (mineOnly: boolean) =>
  DEMO
    ? Promise.resolve<DigestItem[]>([
        { task_id: "ABC:ABC-401", key: "ABC-401", kind: "due_overdue", text: "просрочен на 3 дн." },
        { task_id: "ABC:ABC-412", key: "ABC-412", kind: "due_soon", text: "срок завтра" },
        { task_id: "ABC:ABC-390", key: "ABC-390", kind: "mr_opened", text: "!220 → develop ждёт ревью" },
      ])
    : invoke<DigestItem[]>("digest_get", { mineOnly });

export interface DiscoveredBoard {
  id: number;
  name: string;
  jql: string;
}

export const boardsDiscover = (projectId: string) =>
  DEMO
    ? Promise.resolve<DiscoveredBoard[]>([
        { id: 42, name: "QR Меню", jql: "project = PLAVNO AND board = 42" },
        { id: 43, name: "PH", jql: "project = PLAVNO AND board = 43" },
        { id: 44, name: "OIL", jql: "project = PLAVNO AND board = 44" },
      ])
    : invoke<DiscoveredBoard[]>("boards_discover", { projectId });

export interface BoardInfo {
  id: string;
  name: string;
  count: number;
  color?: string | null;
  jira_project?: string | null;
  /** Подключение, которому принадлежит доска. */
  project_id?: string | null;
}

export const boardsGet = (projectId: string, mineOnly: boolean) =>
  DEMO
    ? Promise.resolve<BoardInfo[]>(
        (demoSettings.projects.find((p) => p.id === projectId)?.boards ?? []).map((b) => ({
          id: b.id,
          name: b.name,
          count: demoRows.filter((r) => r.boards?.includes(b.id)).length,
          color: b.color ?? null,
          jira_project: (b as { jira_project?: string }).jira_project ?? null,
        })),
      )
    : invoke<BoardInfo[]>("boards_get", { projectId, mineOnly });

export const reviewTasks = () =>
  DEMO ? Promise.resolve<TaskRow[]>([]) : invoke<TaskRow[]>("tasks_review");

export const openExternal = (url: string) => invoke<void>("plugin:opener|open_url", { url });
