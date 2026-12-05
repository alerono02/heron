use base64::Engine;
use serde_json::Value;
use std::collections::BTreeMap;

use crate::settings::{AuthMode, ProjectConfig};

#[derive(Debug, thiserror::Error)]
pub enum JiraError {
    #[error("Jira ответила {status}: {message}")]
    Http { status: u16, message: String },
    #[error("Не удалось разобрать ответ Jira: {0}")]
    Parse(String),
    #[error("Сеть: {0}")]
    Network(String),
    #[error("Нет токена для проекта {0}")]
    NoToken(String),
}

pub type Result<T> = std::result::Result<T, JiraError>;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Comment {
    pub id: String,
    pub author: String,
    pub body: String,
    pub created: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Transition {
    pub id: String,
    pub name: String,
    pub to_status: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct JiraIssue {
    pub key: String,
    /// Ключ проекта Jira, к которому относится задача (PLAVNO, OIL, PH).
    pub project_key: String,
    pub summary: String,
    pub status: String,
    pub status_category: String,
    pub description: String,
    pub updated: String,
    pub assignee: Option<String>,
    pub reporter: Option<String>,
    pub epic_key: Option<String>,
    pub epic_summary: Option<String>,
    pub fields: BTreeMap<String, String>,
    /// Человеческие названия полей из `names` Jira: id → «Story Points».
    pub field_names: BTreeMap<String, String>,
    pub comments: Vec<Comment>,
}

pub struct JiraClient {
    base_url: String,
    api: &'static str,
    auth: String,
    mode: &'static str,
    http: reqwest::Client,
}

impl JiraClient {
    pub fn new(cfg: &ProjectConfig, token: String) -> JiraClient {
        let auth = match cfg.auth {
            AuthMode::Cloud => {
                let email = cfg.email.clone().unwrap_or_default();
                let raw = format!("{email}:{token}");
                let encoded = base64::engine::general_purpose::STANDARD.encode(raw);
                format!("Basic {encoded}")
            }
            AuthMode::DataCenter => format!("Bearer {token}"),
        };
        let api = match cfg.auth {
            AuthMode::Cloud => "rest/api/3",
            AuthMode::DataCenter => "rest/api/2",
        };
        let mode = match cfg.auth {
            AuthMode::Cloud => "Jira Cloud (email + API-токен)",
            AuthMode::DataCenter => "Data Center (Personal Access Token)",
        };
        JiraClient {
            base_url: cfg.base_url.trim_end_matches('/').to_string(),
            api,
            auth,
            mode,
            http: reqwest::Client::new(),
        }
    }

    pub fn auth_header(&self) -> &str {
        &self.auth
    }

    pub fn api_version(&self) -> u8 {
        if self.api.ends_with('3') { 3 } else { 2 }
    }

    async fn get_json(&self, path: &str) -> Result<Value> {
        let url = format!("{}/{api}/{path}", self.base_url, api = self.api);
        let resp = self
            .http
            .get(&url)
            .header("Authorization", &self.auth)
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|e| JiraError::Network(e.to_string()))?;

        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| JiraError::Network(e.to_string()))?;

        if !status.is_success() {
            return Err(http_error(status.as_u16(), &text, self.mode));
        }

        serde_json::from_str(&text).map_err(|e| JiraError::Parse(e.to_string()))
    }

    pub async fn search(&self, jql: &str, fields: &[&str]) -> Result<Vec<JiraIssue>> {
        let mut out = Vec::new();
        let mut start_at = 0usize;
        let page = 100usize;
        let flds = fields.join(",");
        loop {
            let path = format!(
                "search?jql={}&fields={}&expand=names&startAt={start_at}&maxResults={page}",
                urlencode(jql),
                urlencode(&flds)
            );
            let v = self.get_json(&path).await?;
            let issues = v
                .get("issues")
                .and_then(|i| i.as_array())
                .ok_or_else(|| JiraError::Parse("в ответе нет issues".into()))?;
            let names = names_map(&v);
            for raw in issues {
                out.push(parse_issue_value(raw, self.api_version(), &names)?);
            }
            let total = v.get("total").and_then(|t| t.as_u64()).unwrap_or(0) as usize;
            start_at += issues.len();
            if issues.is_empty() || start_at >= total {
                break;
            }
        }
        Ok(out)
    }

    pub async fn issue(&self, key: &str) -> Result<JiraIssue> {
        let v = self
            .get_json(&format!("issue/{key}?fields=*all&expand=names,renderedFields"))
            .await?;
        let names = names_map(&v);
        parse_issue_value(&v, self.api_version(), &names)
    }

    /// Agile API живёт отдельно от `/rest/api/{version}`.
    async fn agile_json(&self, path: &str) -> Result<Value> {
        let url = format!("{}/rest/agile/1.0/{path}", self.base_url);
        let resp = self
            .http
            .get(&url)
            .header("Authorization", &self.auth)
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|e| JiraError::Network(e.to_string()))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(http_error(status.as_u16(), &text, self.mode));
        }
        serde_json::from_str(&text).map_err(|e| JiraError::Parse(e.to_string()))
    }

    /// Доски Jira Software проекта. Фильтр доски (JQL) берём, если он доступен:
    /// он нужен только для показа в настройках.
    pub async fn boards(&self, project_key: &str) -> Result<Vec<BoardRef>> {
        let mut out = Vec::new();
        let mut start_at = 0usize;
        loop {
            let v = self
                .agile_json(&format!(
                    "board?projectKeyOrId={project_key}&startAt={start_at}&maxResults=50"
                ))
                .await?;
            let values = v
                .get("values")
                .and_then(|x| x.as_array())
                .cloned()
                .unwrap_or_default();
            for b in &values {
                let Some(id) = b.get("id").and_then(|x| x.as_i64()) else {
                    continue;
                };
                let name = b
                    .get("name")
                    .and_then(|x| x.as_str())
                    .unwrap_or_default()
                    .to_string();
                let jql = self.board_jql(id).await.unwrap_or_default();
                let project_key = b
                    .get("location")
                    .and_then(|l| l.get("projectKey"))
                    .and_then(|k| k.as_str())
                    .map(str::to_string);
                out.push(BoardRef {
                    id,
                    name,
                    jql,
                    project_key,
                });
            }
            start_at += values.len();
            let last = v.get("isLast").and_then(|x| x.as_bool()).unwrap_or(true);
            if last || values.is_empty() {
                break;
            }
        }
        Ok(out)
    }

    /// JQL доски: configuration → filter id → фильтр.
    async fn board_jql(&self, board_id: i64) -> Option<String> {
        let cfg = self
            .agile_json(&format!("board/{board_id}/configuration"))
            .await
            .ok()?;
        let filter_id = cfg.get("filter")?.get("id")?.as_str()?.to_string();
        let filter = self.get_json(&format!("filter/{filter_id}")).await.ok()?;
        filter
            .get("jql")
            .and_then(|x| x.as_str())
            .map(|s| s.to_string())
    }

    /// Все ключи задач на доске, с постраничным обходом.
    pub async fn board_keys(&self, board_id: i64) -> Result<Vec<String>> {
        let mut out = Vec::new();
        let mut start_at = 0usize;
        loop {
            let v = self
                .agile_json(&format!(
                    "board/{board_id}/issue?fields=key&startAt={start_at}&maxResults=100"
                ))
                .await?;
            let issues = v
                .get("issues")
                .and_then(|x| x.as_array())
                .cloned()
                .unwrap_or_default();
            for issue in &issues {
                if let Some(key) = issue.get("key").and_then(|x| x.as_str()) {
                    out.push(key.to_string());
                }
            }
            start_at += issues.len();
            let total = v.get("total").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
            if issues.is_empty() || start_at >= total {
                break;
            }
        }
        Ok(out)
    }

    pub async fn post_json(&self, path: &str, payload: serde_json::Value) -> Result<Value> {
        let url = format!("{}/{api}/{path}", self.base_url, api = self.api);
        let resp = self
            .http
            .post(&url)
            .header("Authorization", &self.auth)
            .header("Accept", "application/json")
            .json(&payload)
            .send()
            .await
            .map_err(|e| JiraError::Network(e.to_string()))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(http_error(status.as_u16(), &text, self.mode));
        }
        serde_json::from_str(&text).map_err(|e| JiraError::Parse(e.to_string()))
    }

    pub async fn transition(&self, key: &str, transition_id: &str) -> Result<()> {
        let url = format!("{}/{api}/issue/{key}/transitions", self.base_url, api = self.api);
        let resp = self
            .http
            .post(&url)
            .header("Authorization", &self.auth)
            .header("Accept", "application/json")
            .json(&serde_json::json!({ "transition": { "id": transition_id } }))
            .send()
            .await
            .map_err(|e| JiraError::Network(e.to_string()))?;
        let status = resp.status();
        if status.is_success() {
            return Ok(());
        }
        let text = resp.text().await.unwrap_or_default();
        let message = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| {
                v.get("errorMessages")
                    .and_then(|m| m.get(0))
                    .and_then(|m| m.as_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_else(|| text.chars().take(300).collect());
        Err(JiraError::Http { status: status.as_u16(), message })
    }

    pub async fn myself(&self) -> Result<String> {
        let v = self.get_json("myself").await?;
        Ok(v.get("displayName")
            .and_then(|n| n.as_str())
            .unwrap_or("неизвестный пользователь")
            .to_string())
    }

    pub async fn transitions(&self, key: &str) -> Result<Vec<Transition>> {
        let v = self.get_json(&format!("issue/{key}/transitions")).await?;
        let list = v
            .get("transitions")
            .and_then(|t| t.as_array())
            .cloned()
            .unwrap_or_default();
        Ok(list
            .iter()
            .map(|t| Transition {
                id: t
                    .get("id")
                    .and_then(|i| i.as_str())
                    .unwrap_or_default()
                    .to_string(),
                name: t
                    .get("name")
                    .and_then(|i| i.as_str())
                    .unwrap_or_default()
                    .to_string(),
                to_status: t
                    .get("to")
                    .and_then(|to| to.get("name"))
                    .and_then(|n| n.as_str())
                    .unwrap_or_default()
                    .to_string(),
            })
            .collect())
    }
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct BoardRef {
    pub id: i64,
    pub name: String,
    pub jql: String,
    /// Проект Jira, к которому привязана доска.
    pub project_key: Option<String>,
}

pub fn parse_issue(json: &str, api_version: u8) -> Result<JiraIssue> {
    let v: Value = serde_json::from_str(json).map_err(|e| JiraError::Parse(e.to_string()))?;
    let names = names_map(&v);
    parse_issue_value(&v, api_version, &names)
}

/// Jira отдаёт `names` при `expand=names`: id поля → подпись.
pub fn names_map(v: &Value) -> BTreeMap<String, String> {
    v.get("names")
        .and_then(|n| n.as_object())
        .map(|o| {
            o.iter()
                .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
                .collect()
        })
        .unwrap_or_default()
}

pub fn parse_issue_value(
    v: &Value,
    _api_version: u8,
    names: &BTreeMap<String, String>,
) -> Result<JiraIssue> {
    let key = v
        .get("key")
        .and_then(|k| k.as_str())
        .ok_or_else(|| JiraError::Parse("у задачи нет key".into()))?
        .to_string();
    let f = v.get("fields").cloned().unwrap_or(Value::Null);

    let project_key = f
        .get("project")
        .and_then(|p| p.get("key"))
        .and_then(|k| k.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| key.split('-').next().unwrap_or_default().to_string());

    let status = f
        .get("status")
        .and_then(|s| s.get("name"))
        .and_then(|n| n.as_str())
        .unwrap_or_default()
        .to_string();

    let status_category = match f
        .get("status")
        .and_then(|s| s.get("statusCategory"))
        .and_then(|c| c.get("key"))
        .and_then(|k| k.as_str())
        .unwrap_or("indeterminate")
    {
        "new" => "todo",
        "done" => "done",
        _ => "progress",
    }
    .to_string();

    let description = match f.get("description") {
        Some(Value::String(s)) => s.replace("\r\n", "\n"),
        Some(v) => adf_to_text(v),
        None => String::new(),
    };

    let epic_key = f
        .get("parent")
        .and_then(|p| p.get("key"))
        .and_then(|k| k.as_str())
        .map(|s| s.to_string());
    let epic_summary = f
        .get("parent")
        .and_then(|p| p.get("fields"))
        .and_then(|p| p.get("summary"))
        .and_then(|s| s.as_str())
        .map(|s| s.to_string());

    let comments = f
        .get("comment")
        .and_then(|c| c.get("comments"))
        .and_then(|c| c.as_array())
        .map(|list| {
            list.iter()
                .map(|c| Comment {
                    id: c
                        .get("id")
                        .and_then(|i| i.as_str())
                        .unwrap_or_default()
                        .to_string(),
                    author: c
                        .get("author")
                        .and_then(|a| a.get("displayName"))
                        .and_then(|n| n.as_str())
                        .unwrap_or_default()
                        .to_string(),
                    body: match c.get("body") {
                        Some(Value::String(s)) => s.clone(),
                        Some(v) => adf_to_text(v),
                        None => String::new(),
                    },
                    created: c
                        .get("created")
                        .and_then(|i| i.as_str())
                        .unwrap_or_default()
                        .to_string(),
                })
                .collect()
        })
        .unwrap_or_default();

    let mut fields = BTreeMap::new();
    if let Some(obj) = f.as_object() {
        for (k, val) in obj {
            if matches!(
                k.as_str(),
                "summary" | "status" | "description" | "comment" | "parent" | "updated"
                    | "assignee" | "reporter" | "project"
                    // служебный шум, который Jira отдаёт в *all
                    | "statuscategorychangedate" | "lastViewed" | "progress"
                    | "aggregateprogress" | "workratio" | "votes" | "watches"
                    | "issuelinks" | "subtasks" | "attachment" | "worklog"
                    | "timetracking" | "timeestimate" | "timespent"
                    | "aggregatetimeestimate" | "aggregatetimespent"
                    | "aggregatetimeoriginalestimate"
            ) {
                continue;
            }
            if let Some(s) = field_to_string(val) {
                fields.insert(k.clone(), s);
            }
        }
    }

    let field_names: BTreeMap<String, String> = fields
        .keys()
        .filter_map(|id| names.get(id).map(|n| (id.clone(), n.clone())))
        .collect();

    Ok(JiraIssue {
        key,
        project_key,
        summary: f
            .get("summary")
            .and_then(|s| s.as_str())
            .unwrap_or_default()
            .to_string(),
        status,
        status_category,
        description,
        updated: f
            .get("updated")
            .and_then(|s| s.as_str())
            .unwrap_or_default()
            .to_string(),
        assignee: display_name(f.get("assignee")),
        reporter: display_name(f.get("reporter")),
        epic_key,
        epic_summary,
        fields,
        field_names,
        comments,
    })
}

fn display_name(v: Option<&Value>) -> Option<String> {
    v.and_then(|v| v.get("displayName"))
        .and_then(|n| n.as_str())
        .map(|s| s.to_string())
}

fn field_to_string(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if s.is_empty() => None,
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(if *b { "да" } else { "нет" }.to_string()),
        Value::Object(o) => o
            .get("displayName")
            .or_else(|| o.get("value"))
            .or_else(|| o.get("name"))
            .and_then(|x| x.as_str())
            .map(|s| s.to_string()),
        Value::Array(items) => {
            let parts: Vec<String> = items.iter().filter_map(field_to_string).collect();
            if parts.is_empty() {
                None
            } else {
                Some(parts.join(", "))
            }
        }
        _ => None,
    }
}

fn adf_to_text(v: &Value) -> String {
    let mut out = String::new();
    walk(v, &mut out, 0);
    out.trim().to_string()
}

fn walk(node: &Value, out: &mut String, depth: usize) {
    match node.get("type").and_then(|t| t.as_str()).unwrap_or_default() {
        "text" => {
            if let Some(t) = node.get("text").and_then(|t| t.as_str()) {
                out.push_str(t);
            }
        }
        "hardBreak" => out.push('\n'),
        "paragraph" | "heading" => {
            if let Some(children) = node.get("content").and_then(|c| c.as_array()) {
                for child in children {
                    walk(child, out, depth);
                }
            }
            out.push_str("\n\n");
        }
        "bulletList" | "orderedList" => {
            if let Some(items) = node.get("content").and_then(|c| c.as_array()) {
                for (i, item) in items.iter().enumerate() {
                    let marker = if node.get("type").and_then(|t| t.as_str()) == Some("orderedList") {
                        format!("{}. ", i + 1)
                    } else {
                        "• ".to_string()
                    };
                    out.push_str(&marker);
                    if let Some(children) = item.get("content").and_then(|c| c.as_array()) {
                        for child in children {
                            walk(child, out, depth + 1);
                        }
                    }
                    while out.ends_with("\n\n") {
                        out.pop();
                    }
                    out.push('\n');
                }
                out.push('\n');
            }
        }
        "codeBlock" => {
            if let Some(children) = node.get("content").and_then(|c| c.as_array()) {
                for child in children {
                    walk(child, out, depth);
                }
            }
            out.push_str("\n\n");
        }
        _ => {
            if let Some(children) = node.get("content").and_then(|c| c.as_array()) {
                for child in children {
                    walk(child, out, depth);
                }
            }
        }
    }
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub fn transition_body(id: &str) -> String {
    format!(r#"{{"transition":{{"id":"{id}"}}}}"#)
}

fn http_error(status: u16, body: &str, mode: &str) -> JiraError {
    if status == 401 {
        return JiraError::Http {
            status,
            message: format!(
                "Jira не приняла учётные данные. Сейчас выбран режим «{mode}». \
                 Для Data Center нужен Personal Access Token и режим Data Center (PAT), \
                 для Cloud — email и API-токен. Проверь домен: atlassian.net — это Cloud."
            ),
        };
    }
    let message = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| {
            v.get("errorMessages")
                .and_then(|m| m.get(0))
                .and_then(|m| m.as_str())
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| plain_text(body));
    JiraError::Http { status, message }
}

fn plain_text(html: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            c if !in_tag => out.push(c),
            _ => {}
        }
    }
    let squeezed = out.split_whitespace().collect::<Vec<_>>().join(" ");
    squeezed.chars().take(200).collect()
}
