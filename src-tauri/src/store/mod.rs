use rusqlite::{params, Connection, OptionalExtension};
use std::collections::BTreeMap;
use std::path::Path;

use crate::jira::{Block, JiraIssue};

const MIGRATION: &str = include_str!("migrations/001_init.sql");

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("База: {0}")]
    Db(String),
}

pub type Result<T> = std::result::Result<T, StoreError>;

impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        StoreError::Db(e.to_string())
    }
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct TaskFilter {
    pub mine_only: bool,
    /// Подключение из настроек — зонтик для нескольких проектов Jira.
    pub project: Option<String>,
    /// Конкретный проект Jira внутри подключения (PLAVNO, OIL, PH).
    pub jira_project: Option<String>,
    pub board: Option<String>,
    pub query: Option<String>,
    /// `Some(false)` — скрыть done. `None` — не фильтровать (обратная совместимость).
    pub include_done: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct TaskRow {
    pub id: String,
    pub key: String,
    /// Подключение (настройки проекта).
    pub project_id: String,
    /// Проект Jira, к которому относится задача.
    pub jira_project: String,
    pub title: String,
    pub status: String,
    pub status_category: String,
    pub issue_type: Option<String>,
    pub updated: String,
    pub has_branch: bool,
    /// Сколько коммитов по ключу нашлось в клоне.
    pub commit_count: usize,
    pub mr_num: Option<String>,
    pub mr_target: Option<String>,
    pub is_mine: bool,
    /// Имя ветки по ключу задачи, если она нашлась в клоне.
    pub branch: Option<String>,
    /// Активность за 7 дней, от старого к сегодняшнему: 1 — был коммит,
    /// комментарий или смена статуса.
    pub activity: Vec<u8>,
    /// Доски Jira, на которых лежит задача.
    pub boards: Vec<String>,
    /// Исполнитель и приоритет для строки списка/карточки.
    pub assignee: Option<String>,
    pub priority: Option<String>,
    /// Дата решения (Jira `duedate`), `YYYY-MM-DD`.
    pub due: Option<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct EventRow {
    pub kind: String,
    pub from_value: Option<String>,
    pub to_value: Option<String>,
    pub author: Option<String>,
    pub at: String,
    /// Разметка комментария; пусто у событий статуса/исполнителя.
    pub blocks: Vec<Block>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct LinkRow {
    pub kind: String,
    pub reference: String,
    pub title: Option<String>,
    /// Для коммитов — дата коммита, иначе момент записи.
    pub updated_at: Option<String>,
    pub repository: Option<String>,
    pub insertions: Option<u32>,
    pub deletions: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct TaskDetail {
    pub row: TaskRow,
    pub description: String,
    /// Безопасные блоки описания: заголовки, списки, код, inline-разметка.
    pub description_blocks: Vec<Block>,
    pub epic_key: Option<String>,
    pub epic_summary: Option<String>,
    pub epic_color: Option<String>,
    /// Цвета всех эпиков проекта: key → hex.
    pub epic_colors: Vec<(String, String)>,
    /// Автор задачи из Jira (`reporter`).
    pub reporter: Option<String>,
    /// Исполнитель из Jira (`assignee`).
    pub assignee: Option<String>,
    /// id поля, подпись, значение.
    pub fields: Vec<(String, String, String)>,
    pub events: Vec<EventRow>,
    pub links: Vec<LinkRow>,
}

pub struct Store {
    conn: Connection,
}

impl Store {
    fn from_conn(conn: Connection) -> Result<Store> {
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")?;
        conn.execute_batch(MIGRATION)?;
        // ALTER-миграции: выполняем только если колонки ещё нет.
        let has_due: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('task') WHERE name = 'due_at'",
            [],
            |r| r.get(0),
        )?;
        if has_due == 0 {
            conn.execute_batch("ALTER TABLE task ADD COLUMN due_at TEXT")?;
        }
        let has_project: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('task') WHERE name = 'jira_project'",
            [],
            |r| r.get(0),
        )?;
        if has_project == 0 {
            conn.execute_batch("ALTER TABLE task ADD COLUMN jira_project TEXT NOT NULL DEFAULT ''")?;
        }
        let has_description_blocks: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('task') WHERE name = 'description_blocks'",
            [],
            |r| r.get(0),
        )?;
        if has_description_blocks == 0 {
            conn.execute_batch(
                "ALTER TABLE task ADD COLUMN description_blocks TEXT NOT NULL DEFAULT '[]'",
            )?;
        }
        let has_priority: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('task') WHERE name = 'priority'",
            [],
            |r| r.get(0),
        )?;
        if has_priority == 0 {
            conn.execute_batch("ALTER TABLE task ADD COLUMN priority TEXT")?;
        }
        let has_epic_color: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('task') WHERE name = 'epic_color'",
            [],
            |r| r.get(0),
        )?;
        if has_epic_color == 0 {
            conn.execute_batch("ALTER TABLE task ADD COLUMN epic_color TEXT")?;
        }
        let has_issue_type: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('task') WHERE name = 'issue_type'",
            [],
            |r| r.get(0),
        )?;
        if has_issue_type == 0 {
            conn.execute_batch("ALTER TABLE task ADD COLUMN issue_type TEXT")?;
        }
        for (name, sql) in [
            ("repository", "ALTER TABLE link ADD COLUMN repository TEXT"),
            ("insertions", "ALTER TABLE link ADD COLUMN insertions INTEGER"),
            ("deletions", "ALTER TABLE link ADD COLUMN deletions INTEGER"),
        ] {
            let exists: i64 = conn.query_row(
                "SELECT COUNT(*) FROM pragma_table_info('link') WHERE name = ?1",
                params![name],
                |r| r.get(0),
            )?;
            if exists == 0 {
                conn.execute_batch(sql)?;
            }
        }
        let has_event_blocks: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('event') WHERE name = 'blocks_json'",
            [],
            |r| r.get(0),
        )?;
        if has_event_blocks == 0 {
            conn.execute_batch(
                "ALTER TABLE event ADD COLUMN blocks_json TEXT NOT NULL DEFAULT '[]'",
            )?;
        }
        // Для старых задач приоритет уже есть в fields_json — заполняем колонку
        // без ожидания следующей синхронизации.
        let mut pending: Vec<(String, String)> = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, fields_json FROM task
                 WHERE (priority IS NULL OR epic_color IS NULL OR epic_key IS NULL OR issue_type IS NULL)
                   AND fields_json <> ''",
            )?;
            let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
            for row in rows {
                pending.push(row?);
            }
        }
        for (id, json) in pending {
            let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) else {
                continue;
            };
            if let Some(priority) = value
                .get("f")
                .and_then(|f| f.get("priority"))
                .and_then(|v| v.as_str())
            {
                conn.execute(
                    "UPDATE task SET priority = ?1 WHERE id = ?2",
                    rusqlite::params![priority, id],
                )?;
            }
            if let Some(color) = value
                .get("f")
                .and_then(|f| f.get("customfield_10106"))
                .and_then(|v| v.as_str())
                .and_then(crate::jira::epic_color_hex)
            {
                conn.execute(
                    "UPDATE task SET epic_color = ?1 WHERE id = ?2",
                    rusqlite::params![color, id],
                )?;
            }
            if let Some(issue_type) = value
                .get("f")
                .and_then(|f| f.get("issuetype"))
                .and_then(|v| v.as_str())
            {
                conn.execute(
                    "UPDATE task SET issue_type = ?1 WHERE id = ?2",
                    rusqlite::params![issue_type, id],
                )?;
            }
            if let Some(epic_key) = value
                .get("f")
                .and_then(|f| f.get("customfield_10109"))
                .and_then(|v| v.as_str())
            {
                conn.execute(
                    "UPDATE task SET epic_key = ?1 WHERE id = ?2 AND (epic_key IS NULL OR epic_key = '')",
                    rusqlite::params![epic_key, id],
                )?;
                conn.execute(
                    "UPDATE task SET epic_summary = (
                        SELECT summary FROM task e
                        WHERE e.project_id = task.project_id AND e.jira_key = ?1
                     ) WHERE id = ?2 AND (epic_summary IS NULL OR epic_summary = '')",
                    rusqlite::params![epic_key, id],
                )?;
            }
        }
        Ok(Store { conn })
    }

    pub fn open(path: &Path) -> Result<Store> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| StoreError::Db(e.to_string()))?;
        }
        let conn = Connection::open(path)?;
        Self::from_conn(conn)
    }

    pub fn open_in_memory() -> Result<Store> {
        Self::from_conn(Connection::open_in_memory()?)
    }

    pub fn upsert_task(&self, project_id: &str, issue: &JiraIssue, is_mine: bool) -> Result<()> {
        let id = format!("{project_id}:{}", issue.key);
        let fields_json = serde_json::to_string(&serde_json::json!({
            "f": issue.fields,
            "n": issue.field_names,
        }))
        .unwrap_or_else(|_| "{\"f\":{},\"n\":{}}".into());
        let blocks_json =
            serde_json::to_string(&issue.description_blocks).unwrap_or_else(|_| "[]".into());
        self.conn.execute(
            "INSERT INTO task (id, project_id, jira_key, summary, status, status_category,
                               description, description_blocks, assignee, reporter, updated_at,
                               epic_key, epic_summary, is_mine, fields_json, due_at, jira_project,
                               priority, epic_color, issue_type)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)
             ON CONFLICT(id) DO UPDATE SET
               summary=excluded.summary, status=excluded.status,
               status_category=excluded.status_category, description=excluded.description,
               description_blocks=excluded.description_blocks,
               assignee=excluded.assignee, reporter=excluded.reporter,
               updated_at=excluded.updated_at, epic_key=excluded.epic_key,
               epic_summary=excluded.epic_summary, is_mine=excluded.is_mine,
               fields_json=excluded.fields_json, due_at=excluded.due_at,
               jira_project=excluded.jira_project, priority=excluded.priority,
               epic_color=excluded.epic_color, issue_type=excluded.issue_type",
            params![
                id,
                project_id,
                issue.key,
                issue.summary,
                issue.status,
                issue.status_category,
                issue.description,
                blocks_json,
                issue.assignee,
                issue.reporter,
                issue.updated,
                issue.epic_key,
                issue.epic_summary,
                if is_mine { 1 } else { 0 },
                fields_json,
                due_of(issue),
                issue.project_key,
                priority_of(issue),
                issue.epic_color,
                issue.issue_type,
            ],
        )?;
        self.replace_comments(&id, &issue.comments)?;
        Ok(())
    }

    fn replace_comments(&self, task_id: &str, comments: &[crate::jira::Comment]) -> Result<()> {
        self.conn
            .execute("DELETE FROM event WHERE task_id = ?1 AND kind = 'comment'", params![task_id])?;
        for c in comments {
            let blocks_json =
                serde_json::to_string(&c.blocks).unwrap_or_else(|_| "[]".into());
            self.conn.execute(
                "INSERT INTO event (task_id, kind, from_value, to_value, author, at, blocks_json)
                 VALUES (?1, 'comment', NULL, ?2, ?3, ?4, ?5)",
                params![task_id, c.body, c.author, c.created, blocks_json],
            )?;
        }
        Ok(())
    }

    pub fn list_tasks(&self, filter: TaskFilter) -> Result<Vec<TaskRow>> {
        let mut sql = String::from(
            "SELECT t.id, t.jira_key, t.project_id, t.summary, t.status, t.status_category, t.issue_type,
                    t.updated_at, t.is_mine,
                    (SELECT COUNT(*) FROM link l WHERE l.task_id = t.id AND l.kind = 'branch'),
                    (SELECT COUNT(*) FROM link l WHERE l.task_id = t.id AND l.kind = 'commit'),
                    (SELECT l.reference FROM link l WHERE l.task_id = t.id AND l.kind = 'mr' LIMIT 1),
                    (SELECT l.reference FROM link l WHERE l.task_id = t.id AND l.kind = 'branch' LIMIT 1),
                    (SELECT group_concat(tb.board_id) FROM task_board tb WHERE tb.task_id = t.id),
                    t.due_at, t.jira_project, t.assignee, t.priority
             FROM task t WHERE 1=1",
        );
        let mut args: Vec<rusqlite::types::Value> = Vec::new();

        if filter.mine_only {
            sql.push_str(" AND t.is_mine = 1");
        }
        if let Some(p) = filter.project {
            sql.push_str(" AND t.project_id = ?");
            args.push(p.into());
        }
        if let Some(p) = filter.jira_project {
            sql.push_str(" AND t.jira_project = ?");
            args.push(p.into());
        }
        if let Some(b) = filter.board {
            sql.push_str(" AND EXISTS (SELECT 1 FROM task_board tb WHERE tb.task_id = t.id AND tb.board_id = ?)");
            args.push(b.into());
        }
        if let Some(q) = filter.query {
            sql.push_str(" AND (lower(t.jira_key) LIKE ? OR lower(t.summary) LIKE ?)");
            let like = format!("%{}%", q.to_lowercase());
            args.push(like.clone().into());
            args.push(like.into());
        }
        if filter.include_done == Some(false) {
            sql.push_str(" AND t.status_category <> 'done'");
        }
        sql.push_str(" ORDER BY t.updated_at DESC");

        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt
            .query_map(rusqlite::params_from_iter(args), |r| {
                let mr: Option<String> = r.get(11)?;
                let (mr_num, mr_target) = match mr {
                    Some(spec) => {
                        let mut parts = spec.splitn(2, ' ');
                        (
                            parts.next().map(|s| s.to_string()),
                            parts.next().map(|s| s.to_string()),
                        )
                    }
                    None => (None, None),
                };
                Ok(TaskRow {
                    id: r.get(0)?,
                    key: r.get(1)?,
                    project_id: r.get(2)?,
                    title: r.get(3)?,
                    status: r.get(4)?,
                    status_category: r.get(5)?,
                    issue_type: r.get(6)?,
                    updated: r.get(7)?,
                    is_mine: r.get::<_, i64>(8)? == 1,
                    has_branch: r.get::<_, i64>(9)? > 0,
                    commit_count: r.get::<_, i64>(10)? as usize,
                    mr_num,
                    mr_target,
                    branch: r.get(12)?,
                    activity: Vec::new(),
                    boards: split_boards(r.get::<_, Option<String>>(13)?),
                    due: r.get(14)?,
                    jira_project: r.get(15)?,
                    assignee: r.get(16)?,
                    priority: r.get(17)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let activity = self.activity_by_task()?;
        let mut rows = rows;
        for row in &mut rows {
            row.activity = activity.get(&row.id).cloned().unwrap_or_else(|| vec![0; 7]);
        }
        Ok(rows)
    }

    /// Оставляет в базе только задачи указанного Jira-проекта.
    pub fn prune_other_jira_projects(&self, project_id: &str, keep_key: &str) -> Result<()> {
        let keep: Vec<String> = {
            let mut stmt = self
                .conn
                .prepare("SELECT jira_key FROM task WHERE project_id = ?1 AND jira_project = ?2")?;
            let rows = stmt.query_map(params![project_id, keep_key], |r| r.get(0))?;
            let mut keys = Vec::new();
            for row in rows {
                keys.push(row?);
            }
            keys
        };
        if keep.is_empty() {
            return Ok(());
        }
        self.prune_tasks(project_id, &keep)
    }

    /// Удаляет задачи проекта, которых больше нет в выборке Jira.
    /// Используется, когда у проекта задан конкретный код.
    pub fn prune_tasks(&self, project_id: &str, keep: &[String]) -> Result<()> {
        let ids: Vec<String> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id, jira_key FROM task WHERE project_id = ?1")?;
            let rows = stmt.query_map(params![project_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            let mut ids = Vec::new();
            for row in rows {
                let (id, key) = row?;
                if !keep.iter().any(|k| k == &key) {
                    ids.push(id);
                }
            }
            ids
        };
        for id in ids {
            self.conn.execute("DELETE FROM link WHERE task_id = ?1", params![id])?;
            self.conn.execute("DELETE FROM event WHERE task_id = ?1", params![id])?;
            self.conn.execute("DELETE FROM task_board WHERE task_id = ?1", params![id])?;
            self.conn.execute("DELETE FROM draft WHERE task_id = ?1", params![id])?;
            self.conn.execute("DELETE FROM task WHERE id = ?1", params![id])?;
        }
        Ok(())
    }

    /// Активность по дням за последнюю неделю: коммиты и события Jira.
    fn activity_by_task(&self) -> Result<std::collections::HashMap<String, Vec<u8>>> {
        let mut stmt = self.conn.prepare(
            "SELECT task_id, CAST(julianday('now','start of day') - julianday(date(ts)) AS INTEGER) AS ago
             FROM (
                SELECT task_id, at AS ts FROM event WHERE at <> ''
                UNION ALL
                SELECT task_id, updated_at AS ts FROM link
                 WHERE kind = 'commit' AND updated_at IS NOT NULL AND updated_at <> ''
             )
             WHERE ago BETWEEN 0 AND 6",
        )?;
        let mut out: std::collections::HashMap<String, Vec<u8>> = std::collections::HashMap::new();
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        for row in rows {
            let (task_id, ago) = row?;
            let slot = out.entry(task_id).or_insert_with(|| vec![0; 7]);
            if let Some(cell) = slot.get_mut((6 - ago) as usize) {
                *cell = 1;
            }
        }
        Ok(out)
    }

    pub fn get_task(&self, task_id: &str) -> Result<Option<TaskDetail>> {
        let row = self
            .conn
            .query_row(
                "SELECT id, jira_key, project_id, summary, status, status_category, updated_at, is_mine,
                        due_at, jira_project, assignee, priority
                 FROM task WHERE id = ?1",
                params![task_id],
                |r| {
                    Ok(TaskRow {
                        id: r.get(0)?,
                        key: r.get(1)?,
                        project_id: r.get(2)?,
                        title: r.get(3)?,
                        status: r.get(4)?,
                        status_category: r.get(5)?,
                        issue_type: None,
                        updated: r.get(6)?,
                        is_mine: r.get::<_, i64>(7)? == 1,
                        has_branch: false,
                        commit_count: 0,
                        mr_num: None,
                        mr_target: None,
                        branch: None,
                        activity: Vec::new(),
                        boards: Vec::new(),
                        due: r.get(8)?,
                        jira_project: r.get(9)?,
                        assignee: r.get(10)?,
                        priority: r.get(11)?,
                    })
                },
            )
            .optional()?;
        let Some(row) = row else { return Ok(None) };

        let (description, blocks_json): (String, String) = self.conn.query_row(
            "SELECT description, description_blocks FROM task WHERE id = ?1",
            params![task_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let mut description_blocks: Vec<Block> =
            serde_json::from_str(&blocks_json).unwrap_or_default();
        // Записи, сохранённые до появления колонки, ещё не знают блоков.
        // Data Center мог сохранить wiki-разметку обычным текстом — перечитываем.
        if !description.trim().is_empty() {
            if looks_like_wiki(&description) {
                description_blocks = crate::jira::blocks_from_wiki(&description);
            } else if description_blocks.is_empty() {
                description_blocks = crate::jira::blocks_from_plain(&description);
            }
        }
        let (epic_key, epic_summary, reporter, assignee): (
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
        ) = self.conn.query_row(
            "SELECT epic_key, epic_summary, reporter, assignee FROM task WHERE id = ?1",
            params![task_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?;
        let epic_colors: Vec<(String, String)> = {
            let mut stmt = self.conn.prepare(
                "SELECT jira_key, epic_color FROM task
                 WHERE project_id = ?1 AND epic_color IS NOT NULL AND epic_color <> ''",
            )?;
            let rows = stmt.query_map(params![row.project_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };
        let epic_color = epic_key.as_ref().and_then(|key| {
            epic_colors
                .iter()
                .find(|(k, _)| k == key)
                .map(|(_, color)| color.clone())
        });
        let fields_json: String = self.conn.query_row(
            "SELECT fields_json FROM task WHERE id = ?1",
            params![task_id],
            |r| r.get(0),
        )?;
        let (fields, names) = parse_fields_json(&fields_json);

        let mut ev = self.conn.prepare(
            "SELECT kind, from_value, to_value, author, at, blocks_json FROM event WHERE task_id = ?1 ORDER BY at",
        )?;
        let events = ev
            .query_map(params![task_id], |r| {
                let to_value: Option<String> = r.get(2)?;
                let blocks_json: String = r.get(5)?;
                let mut blocks: Vec<Block> =
                    serde_json::from_str(&blocks_json).unwrap_or_default();
                if let Some(text) = &to_value {
                    if looks_like_wiki(text) {
                        blocks = crate::jira::blocks_from_wiki(text);
                    } else if blocks.is_empty() {
                        blocks = crate::jira::blocks_from_plain(text);
                    }
                }
                Ok(EventRow {
                    kind: r.get(0)?,
                    from_value: r.get(1)?,
                    to_value,
                    author: r.get(3)?,
                    at: r.get(4)?,
                    blocks,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        let mut lk = self.conn.prepare(
            "SELECT kind, reference, title, updated_at, repository, insertions, deletions
             FROM link WHERE task_id = ?1 ORDER BY kind, reference",
        )?;
        let links = lk
            .query_map(params![task_id], |r| {
                Ok(LinkRow {
                    kind: r.get(0)?,
                    reference: r.get(1)?,
                    title: r.get(2)?,
                    updated_at: r.get(3)?,
                    repository: r.get(4)?,
                    insertions: r.get(5)?,
                    deletions: r.get(6)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        Ok(Some(TaskDetail {
            row,
            description,
            description_blocks,
            epic_key,
            epic_summary,
            epic_color,
            epic_colors,
            reporter,
            assignee,
            fields: fields
                .into_iter()
                .map(|(id, value)| {
                    let name = names.get(&id).cloned().unwrap_or_else(|| id.clone());
                    (id, name, value)
                })
                .collect(),
            events,
            links,
        }))
    }

    pub fn set_task_boards(&self, task_id: &str, board_ids: &[String]) -> Result<()> {
        self.conn
            .execute("DELETE FROM task_board WHERE task_id = ?1", params![task_id])?;
        for board in board_ids {
            self.conn.execute(
                "INSERT OR REPLACE INTO task_board (task_id, board_id) VALUES (?1, ?2)",
                params![task_id, board],
            )?;
        }
        Ok(())
    }

    /// Чистит привязки задач подключения, которых не было ни на одной доске
    /// в этом проходе. Вызывать только если все доски опрошены успешно.
    pub fn clear_boards_for_missing(&self, project_id: &str, keep: &[String]) -> Result<()> {
        let mut stmt = self
            .conn
            .prepare("SELECT id FROM task WHERE project_id = ?1")?;
        let ids: Vec<String> = stmt
            .query_map(params![project_id], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        for id in ids {
            if !keep.iter().any(|k| k == &id) {
                self.conn
                    .execute("DELETE FROM task_board WHERE task_id = ?1", params![id])?;
            }
        }
        Ok(())
    }

    /// Убирает связи с досками, которых больше нет в настройках.
    pub fn prune_board_links(&self, keep: &[String]) -> Result<()> {
        let mut stmt = self.conn.prepare("SELECT DISTINCT board_id FROM task_board")?;
        let ids: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        for id in ids {
            if !keep.iter().any(|k| k == &id) {
                self.conn
                    .execute("DELETE FROM task_board WHERE board_id = ?1", params![id])?;
            }
        }
        Ok(())
    }

    /// Сколько задач в каждой доске. Считается по снимку, чтобы сайдбар
    /// не ходил в Jira на каждую отрисовку.
    /// Чужие MR в интеграционную ветку — то, что ждёт моего ревью.
    pub fn review_tasks(&self) -> Result<Vec<TaskRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT t.id, t.jira_key, t.project_id, t.summary, t.status, t.status_category, t.issue_type,
                    t.updated_at, t.is_mine,
                    (SELECT COUNT(*) FROM link l WHERE l.task_id = t.id AND l.kind = 'branch'),
                    (SELECT COUNT(*) FROM link l WHERE l.task_id = t.id AND l.kind = 'commit'),
                    (SELECT l.reference FROM link l WHERE l.task_id = t.id AND l.kind = 'mr' LIMIT 1),
                    (SELECT l.reference FROM link l WHERE l.task_id = t.id AND l.kind = 'branch' LIMIT 1),
                    (SELECT group_concat(tb.board_id) FROM task_board tb WHERE tb.task_id = t.id),
                    t.due_at, t.jira_project, t.assignee, t.priority
             FROM task t
             WHERE t.is_mine = 0
               AND EXISTS (SELECT 1 FROM link l WHERE l.task_id = t.id AND l.kind = 'mr')
             ORDER BY t.updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let mr: Option<String> = r.get(11)?;
                let (mr_num, mr_target) = match mr {
                    Some(spec) => {
                        let mut parts = spec.splitn(2, ' ');
                        (parts.next().map(str::to_string), parts.next().map(str::to_string))
                    }
                    None => (None, None),
                };
                Ok(TaskRow {
                    id: r.get(0)?,
                    key: r.get(1)?,
                    project_id: r.get(2)?,
                    title: r.get(3)?,
                    status: r.get(4)?,
                    status_category: r.get(5)?,
                    issue_type: r.get(6)?,
                    updated: r.get(7)?,
                    is_mine: r.get::<_, i64>(8)? == 1,
                    has_branch: r.get::<_, i64>(9)? > 0,
                    commit_count: r.get::<_, i64>(10)? as usize,
                    mr_num,
                    mr_target,
                    branch: r.get(12)?,
                    activity: Vec::new(),
                    boards: split_boards(r.get::<_, Option<String>>(13)?),
                    due: r.get(14)?,
                    jira_project: r.get(15)?,
                    assignee: r.get(16)?,
                    priority: r.get(17)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let activity = self.activity_by_task()?;
        let mut rows = rows;
        for row in &mut rows {
            row.activity = activity.get(&row.id).cloned().unwrap_or_else(|| vec![0; 7]);
        }
        Ok(rows)
    }

    pub fn board_counts(&self, mine_only: bool) -> Result<Vec<(String, usize)>> {
        let sql = if mine_only {
            "SELECT tb.board_id, COUNT(*) FROM task_board tb
             JOIN task t ON t.id = tb.task_id
             WHERE t.is_mine = 1 GROUP BY tb.board_id"
        } else {
            "SELECT board_id, COUNT(*) FROM task_board GROUP BY board_id"
        };
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as usize)))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn replace_links(&self, task_id: &str, links: &[LinkRow]) -> Result<()> {
        self.conn
            .execute("DELETE FROM link WHERE task_id = ?1", params![task_id])?;
        for l in links {
            self.conn.execute(
                "INSERT OR REPLACE INTO link
                   (task_id, kind, reference, title, updated_at, repository, insertions, deletions)
                 VALUES (?1, ?2, ?3, ?4, COALESCE(?5, datetime('now')), ?6, ?7, ?8)",
                params![
                    task_id,
                    l.kind,
                    l.reference,
                    l.title,
                    l.updated_at,
                    l.repository,
                    l.insertions,
                    l.deletions
                ],
            )?;
        }
        Ok(())
    }

    pub fn save_draft(&self, task_id: &str, text: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO draft (task_id, text, updated_at) VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(task_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at",
            params![task_id, text],
        )?;
        Ok(())
    }

    pub fn get_draft(&self, task_id: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT text FROM draft WHERE task_id = ?1", params![task_id], |r| r.get(0))
            .optional()?)
    }

    pub fn clear_draft(&self, task_id: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM draft WHERE task_id = ?1", params![task_id])?;
        Ok(())
    }
}

/// Поля из `fields_json`. Новый формат — `{"f": {id: value}, "n": {id: name}}`;
/// у записей до этой версии был просто `{id: value}`, их тоже читаем.
fn parse_fields_json(raw: &str) -> (BTreeMap<String, String>, BTreeMap<String, String>) {
    let v: serde_json::Value = match serde_json::from_str(raw) {
        Ok(v) => v,
        Err(_) => return (BTreeMap::new(), BTreeMap::new()),
    };
    let as_strings = |o: &serde_json::Map<String, serde_json::Value>| {
        o.iter()
            .filter_map(|(k, x)| x.as_str().map(|s| (k.clone(), s.to_string())))
            .collect::<BTreeMap<_, _>>()
    };
    if let Some(f) = v.get("f").and_then(|x| x.as_object()) {
        let names = v
            .get("n")
            .and_then(|x| x.as_object())
            .map(as_strings)
            .unwrap_or_default();
        return (as_strings(f), names);
    }
    match v.as_object() {
        Some(o) => (as_strings(o), BTreeMap::new()),
        None => (BTreeMap::new(), BTreeMap::new()),
    }
}

fn split_boards(raw: Option<String>) -> Vec<String> {
    raw.map(|s| {
        s.split(',')
            .map(str::trim)
            .filter(|x| !x.is_empty())
            .map(str::to_string)
            .collect()
    })
    .unwrap_or_default()
}

/// Старые записи Data Center могли сохранить wiki-разметку как обычный текст.
/// По маркерам понимаем, что её надо перечитать в блоки.
fn looks_like_wiki(text: &str) -> bool {
    text.lines().any(|line| {
        let line = line.trim_start();
        (line.starts_with('h')
            && line.as_bytes().get(1).is_some_and(|c| (b'1'..=b'6').contains(c))
            && line.as_bytes().get(2) == Some(&b'.')
            && line.as_bytes().get(3) == Some(&b' '))
            || line.starts_with("{code")
            || line.starts_with("bq. ")
            || line.starts_with("> ")
            || line.starts_with("* ")
            || line.starts_with("# ")
            || line.starts_with('|')
            || (line.contains('[') && line.contains('|') && line.contains(']'))
    })
}

fn priority_of(issue: &JiraIssue) -> Option<String> {
    issue.fields.get("priority").cloned()
}

/// Дата решения: штатный `duedate`, иначе кастомное поле с подходящим названием
/// («Дата решения», «Срок», «Дедлайн»). Jira отдаёт такие поля как `YYYY-MM-DD`.
fn due_of(issue: &JiraIssue) -> Option<String> {
    if let Some(d) = issue.fields.get("duedate") {
        if !d.trim().is_empty() {
            return Some(d.clone());
        }
    }
    const HINTS: [&str; 4] = ["дата решения", "срок", "дедлайн", "due"];
    let (id, _) = issue.field_names.iter().find(|(_, name)| {
        let n = name.to_lowercase();
        HINTS.iter().any(|h| n.contains(h))
    })?;
    let value = issue.fields.get(id)?;
    let looks_like_date = value.len() >= 10 && value.as_bytes().get(4) == Some(&b'-');
    looks_like_date.then(|| value.clone())
}
