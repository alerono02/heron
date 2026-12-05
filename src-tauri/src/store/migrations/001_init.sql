CREATE TABLE IF NOT EXISTS task (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  jira_key TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL,
  status_category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  description_blocks TEXT NOT NULL DEFAULT '[]',
  assignee TEXT,
  reporter TEXT,
  updated_at TEXT NOT NULL DEFAULT '',
  epic_key TEXT,
  epic_summary TEXT,
  is_mine INTEGER NOT NULL DEFAULT 0,
  fields_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE (project_id, jira_key)
);

CREATE TABLE IF NOT EXISTS task_board (
  task_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  PRIMARY KEY (task_id, board_id)
);

CREATE TABLE IF NOT EXISTS link (
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  title TEXT,
  updated_at TEXT,
  PRIMARY KEY (task_id, kind, reference)
);

CREATE TABLE IF NOT EXISTS event (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  from_value TEXT,
  to_value TEXT,
  author TEXT,
  at TEXT NOT NULL,
  blocks_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS draft (
  task_id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_state (
  project_id TEXT PRIMARY KEY,
  last_sync_at TEXT,
  last_error TEXT
);
