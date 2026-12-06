use base64::Engine;
use serde_json::Value;
use std::collections::BTreeMap;
use std::time::Duration;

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
    /// Разметка комментария: ADF (Cloud) или wiki (Data Center).
    pub blocks: Vec<Block>,
    pub created: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Transition {
    pub id: String,
    pub name: String,
    pub to_status: String,
    /// `todo` / `progress` / `done` — для цвета в меню.
    pub to_status_category: String,
}

/// Кусок inline-текста с разметкой ADF. `marks` — только те, что нужны
/// карточке: `strong`, `em`, `code`, `underline`, `strike`.
/// `href` заполняется ссылкой из mark `link`.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, Default)]
pub struct Span {
    pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub marks: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub href: Option<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, Default)]
pub struct ListItem {
    pub blocks: Vec<Block>,
}

/// Описание задачи, разобранное из ADF в безопасные блоки. Фронтенд рисует
/// их React-элементами и никогда не вставляет HTML.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Block {
    Paragraph {
        spans: Vec<Span>,
    },
    Heading {
        level: u8,
        spans: Vec<Span>,
    },
    List {
        ordered: bool,
        items: Vec<ListItem>,
    },
    CodeBlock {
        language: Option<String>,
        text: String,
    },
    Quote {
        blocks: Vec<Block>,
    },
    Table {
        headers: Vec<Vec<Span>>,
        rows: Vec<Vec<Vec<Span>>>,
    },
    Rule,
}

#[derive(Debug, Clone, PartialEq)]
pub struct JiraIssue {
    pub key: String,
    /// Ключ проекта Jira, к которому относится задача (PLAVNO, OIL, PH).
    pub project_key: String,
    pub summary: String,
    pub status: String,
    pub status_category: String,
    pub issue_type: Option<String>,
    pub description: String,
    /// То же описание, но структурой: заголовки, списки, код, ссылки.
    pub description_blocks: Vec<Block>,
    pub updated: String,
    pub assignee: Option<String>,
    pub reporter: Option<String>,
    pub epic_key: Option<String>,
    pub epic_summary: Option<String>,
    /// Цвет эпика из Jira (`Epic Colour`, `ghx-label-N`) в виде hex.
    pub epic_color: Option<String>,
    pub fields: BTreeMap<String, String>,
    /// Человеческие названия полей из `names` Jira: id → «Story Points».
    pub field_names: BTreeMap<String, String>,
    pub comments: Vec<Comment>,
}

#[derive(Debug, Clone)]
pub struct Attachment {
    pub filename: String,
    pub mime_type: String,
    pub size: u64,
    pub content: String,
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
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new()),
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

    pub async fn attachments(&self, key: &str) -> Result<Vec<Attachment>> {
        let v = self
            .get_json(&format!("issue/{key}?fields=attachment"))
            .await?;
        let list = v
            .get("fields")
            .and_then(|f| f.get("attachment"))
            .and_then(|a| a.as_array())
            .cloned()
            .unwrap_or_default();
        Ok(list
            .iter()
            .filter_map(|a| {
                Some(Attachment {
                    filename: a.get("filename")?.as_str()?.to_string(),
                    mime_type: a
                        .get("mimeType")
                        .and_then(|m| m.as_str())
                        .unwrap_or("application/octet-stream")
                        .to_string(),
                    size: a.get("size").and_then(|s| s.as_u64()).unwrap_or(0),
                    content: a.get("content")?.as_str()?.to_string(),
                })
            })
            .collect())
    }

    pub async fn attachment_bytes(&self, url: &str) -> Result<Vec<u8>> {
        if !url.starts_with(self.base_url.trim_end_matches('/')) {
            return Err(JiraError::Network("недопустимый адрес вложения".into()));
        }
        let resp = self
            .http
            .get(url)
            .header("Authorization", &self.auth)
            .send()
            .await
            .map_err(|e| JiraError::Network(e.to_string()))?;
        if !resp.status().is_success() {
            return Err(JiraError::Http {
                status: resp.status().as_u16(),
                message: "не удалось скачать вложение".into(),
            });
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| JiraError::Network(e.to_string()))?;
        Ok(bytes.to_vec())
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
                to_status_category: match t
                    .get("to")
                    .and_then(|to| to.get("statusCategory"))
                    .and_then(|c| c.get("key"))
                    .and_then(|k| k.as_str())
                    .unwrap_or("indeterminate")
                {
                    "new" => "todo",
                    "done" => "done",
                    _ => "progress",
                }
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
    api_version: u8,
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

    let issue_type = f
        .get("issuetype")
        .and_then(|v| v.get("name").or_else(|| v.get("displayName")))
        .and_then(|v| v.as_str())
        .map(str::to_string);

    let (description, description_blocks) = match f.get("description") {
        Some(Value::String(s)) => {
            let text = s.replace("\r\n", "\n");
            // Data Center отдаёт wiki-разметку, Cloud — ADF.
            let blocks = if api_version < 3 {
                blocks_from_wiki(&text)
            } else {
                blocks_from_plain(&text)
            };
            (text, blocks)
        }
        Some(v) => (adf_to_text(v), blocks_from_adf(v)),
        None => (String::new(), Vec::new()),
    };

    let epic_key = f
        .get("parent")
        .and_then(|p| p.get("key"))
        .and_then(|k| k.as_str())
        .map(|s| s.to_string())
        .or_else(|| {
            f.get("customfield_10109")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
        });
    let epic_color = f
        .get("customfield_10106")
        .and_then(|v| v.as_str())
        .and_then(epic_color_hex);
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
                .map(|c| {
                    let (body, blocks) = match c.get("body") {
                        Some(Value::String(s)) => {
                            let text = s.replace("\r\n", "\n");
                            let blocks = if api_version < 3 {
                                blocks_from_wiki(&text)
                            } else {
                                blocks_from_plain(&text)
                            };
                            (text, blocks)
                        }
                        Some(v) => (adf_to_text(v), blocks_from_adf(v)),
                        None => (String::new(), Vec::new()),
                    };
                    Comment {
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
                        body,
                        blocks,
                        created: c
                            .get("created")
                            .and_then(|i| i.as_str())
                            .unwrap_or_default()
                            .to_string(),
                    }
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
        issue_type,
        description,
        description_blocks,
        updated: f
            .get("updated")
            .and_then(|s| s.as_str())
            .unwrap_or_default()
            .to_string(),
        assignee: display_name(f.get("assignee")),
        reporter: display_name(f.get("reporter")),
        epic_key,
        epic_summary,
        epic_color,
        fields,
        field_names,
        comments,
    })
}

pub fn epic_color_hex(raw: &str) -> Option<String> {
    let n = raw.trim().strip_prefix("ghx-label-")?.parse::<u8>().ok()?;
    let color = match n {
        1 => "#4bade8",
        2 => "#ff8b00",
        3 => "#57d9a3",
        4 => "#ff7452",
        5 => "#8777d9",
        6 => "#2684ff",
        7 => "#998dd9",
        8 => "#ffc400",
        9 => "#79f2c0",
        10 => "#ff5630",
        11 => "#00b8d9",
        12 => "#36b37e",
        13 => "#ffab00",
        14 => "#6554c0",
        15 => "#403294",
        _ => return None,
    };
    Some(color.to_string())
}

fn display_name(v: Option<&Value>) -> Option<String> {
    v.and_then(|v| v.get("displayName"))
        .and_then(|n| n.as_str())
        .map(|s| s.to_string())
}

fn field_to_string(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if s.is_empty() => None,
        Value::String(s) => clean_field_value(s),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(if *b { "да" } else { "нет" }.to_string()),
        Value::Object(o) => o
            .get("displayName")
            .or_else(|| o.get("value"))
            .or_else(|| o.get("name"))
            .and_then(|x| x.as_str())
            .and_then(clean_field_value),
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

/// Data Center иногда кладёт в строковое поле Java-объект:
/// `com.atlassian...Sprint@37824ff5[name=14.09, ...]`.
/// Достаём `name`, иначе такое значение бесполезно показывать.
fn clean_field_value(raw: &str) -> Option<String> {
    let value = raw.trim();
    if value.is_empty() || is_noise_field_value(value) {
        return None;
    }
    if let Some(open) = value.find('[') {
        if value[..open].contains('@') {
            let args = value[open + 1..].split(']').next().unwrap_or("");
            let name = args.split(',').find_map(|part| {
                let part = part.trim();
                part.strip_prefix("name=").map(str::trim).filter(|s| !s.is_empty())
            });
            return name.map(str::to_string);
        }
    }
    Some(value.to_string())
}

/// Jira Data Center иногда отдаёт в кастомных полях Java-объекты и LexoRank
/// (`{summaryBean=com.atlassian...}`, `0|i005tj:`). Это не значения для человека.
fn is_noise_field_value(raw: &str) -> bool {
    let value = raw.trim();
    (value.starts_with('{') && value.ends_with('}'))
        || (value.starts_with('{') && value.contains('='))
        || (value.contains('|')
            && value.ends_with(':')
            && !value.contains(' ')
            && value.chars().next().is_some_and(|c| c.is_ascii_digit()))
}

/// Data Center присылает wiki-разметку: `h3.`, `*жирный*`, `{{code}}`,
/// `[текст|url]`, `* пункт`, `{code}`. Разбираем основные конструкции,
/// неизвестное оставляем текстом.
pub fn blocks_from_wiki(text: &str) -> Vec<Block> {
    let normalized = text.replace("\r\n", "\n");
    let lines: Vec<&str> = normalized.lines().collect();
    let mut blocks = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let before = i;
        let line = lines[i].trim_end();
        let trimmed = line.trim_start();
        if trimmed.is_empty() || trimmed == "*" || trimmed == "#" {
            i += 1;
            continue;
        }

        if trimmed.starts_with("{code") {
            let language = trimmed
                .strip_prefix("{code")
                .and_then(|rest| rest.strip_suffix('}'))
                .map(|rest| rest.trim_start_matches(':').trim())
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            i += 1;
            let mut code = Vec::new();
            while i < lines.len() && lines[i].trim() != "{code}" {
                code.push(lines[i]);
                i += 1;
            }
            if i < lines.len() {
                i += 1;
            }
            blocks.push(Block::CodeBlock {
                language,
                text: code.join("\n"),
            });
            continue;
        }

        if let Some(level) = wiki_heading_level(trimmed) {
            blocks.push(Block::Heading {
                level,
                spans: inline_wiki(trimmed[3..].trim()),
            });
            i += 1;
            continue;
        }

        if trimmed == "----" {
            blocks.push(Block::Rule);
            i += 1;
            continue;
        }

        if let Some(content) = trimmed
            .strip_prefix("bq. ")
            .or_else(|| trimmed.strip_prefix("> "))
        {
            let mut quote = vec![content.to_string()];
            i += 1;
            while i < lines.len() {
                let next = lines[i].trim_start();
                if let Some(content) = next
                    .strip_prefix("bq. ")
                    .or_else(|| next.strip_prefix("> "))
                {
                    quote.push(content.to_string());
                    i += 1;
                } else {
                    break;
                }
            }
            blocks.push(Block::Quote {
                blocks: vec![Block::Paragraph {
                    spans: inline_wiki(&quote.join("\n")),
                }],
            });
            continue;
        }

        if wiki_bullet(trimmed).is_some() {
            let mut items = Vec::new();
            while i < lines.len() {
                let next = lines[i].trim_start();
                let Some(content) = wiki_bullet(next) else { break };
                items.push(ListItem {
                    blocks: vec![Block::Paragraph {
                        spans: inline_wiki(content),
                    }],
                });
                i += 1;
            }
            blocks.push(Block::List {
                ordered: false,
                items,
            });
            continue;
        }

        if wiki_ordered(trimmed).is_some() {
            let mut items = Vec::new();
            while i < lines.len() {
                let next = lines[i].trim_start();
                let Some(content) = wiki_ordered(next) else { break };
                items.push(ListItem {
                    blocks: vec![Block::Paragraph {
                        spans: inline_wiki(content),
                    }],
                });
                i += 1;
            }
            blocks.push(Block::List {
                ordered: true,
                items,
            });
            continue;
        }

        if trimmed.starts_with('|') {
            let mut headers: Vec<Vec<Span>> = Vec::new();
            let mut rows: Vec<Vec<Vec<Span>>> = Vec::new();
            while i < lines.len() {
                let line = lines[i].trim();
                if !line.starts_with('|') {
                    break;
                }
                if line.starts_with("||") {
                    headers = table_cells(line, "||");
                } else {
                    rows.push(table_cells(line, "|"));
                }
                i += 1;
            }
            if headers.is_empty() && !rows.is_empty() {
                headers = rows.remove(0);
            }
            blocks.push(Block::Table { headers, rows });
            continue;
        }

        let mut paragraph = Vec::new();
        while i < lines.len() {
            let next = lines[i].trim_start();
            if next.is_empty() || is_wiki_block_start(next) {
                break;
            }
            paragraph.push(lines[i].trim_end());
            i += 1;
        }
        if !paragraph.is_empty() {
            blocks.push(Block::Paragraph {
                spans: inline_wiki(&paragraph.join("\n")),
            });
        }
        if i == before {
            i += 1;
        }
    }
    blocks
}

fn wiki_heading_level(line: &str) -> Option<u8> {
    let bytes = line.as_bytes();
    if bytes.len() >= 4
        && bytes[0] == b'h'
        && (b'1'..=b'6').contains(&bytes[1])
        && bytes[2] == b'.'
        && bytes[3] == b' '
    {
        Some(bytes[1] - b'0')
    } else {
        None
    }
}

fn wiki_bullet(line: &str) -> Option<&str> {
    let prefix = line.chars().take_while(|c| *c == '*').count();
    if prefix > 0 && line[prefix..].starts_with(' ') {
        Some(line[prefix..].trim_start())
    } else {
        None
    }
}

fn wiki_ordered(line: &str) -> Option<&str> {
    let prefix = line.chars().take_while(|c| *c == '#').count();
    if prefix > 0 && line[prefix..].starts_with(' ') {
        Some(line[prefix..].trim_start())
    } else {
        None
    }
}

fn table_cells(line: &str, marker: &str) -> Vec<Vec<Span>> {
    let body = line.strip_prefix(marker).unwrap_or(line);
    let body = body.strip_suffix(marker).unwrap_or(body);
    let cells: Vec<String> = if marker == "||" {
        body.split("||").map(str::to_string).collect()
    } else {
        let mut cells: Vec<String> = vec![String::new()];
        let mut escaped = false;
        for ch in body.chars() {
            if escaped {
                cells.last_mut().unwrap().push(ch);
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '|' {
                cells.push(String::new());
            } else {
                cells.last_mut().unwrap().push(ch);
            }
        }
        cells
    };
    cells
        .iter()
        .map(|cell| inline_wiki(cell.trim()))
        .collect()
}

fn is_wiki_block_start(line: &str) -> bool {
    wiki_heading_level(line).is_some()
        || line.starts_with("{code")
        || line == "----"
        || line.starts_with("bq. ")
        || line.starts_with("> ")
        || line.starts_with('|')
        || wiki_bullet(line).is_some()
        || wiki_ordered(line).is_some()
}

fn inline_wiki(text: &str) -> Vec<Span> {
    let mut out = Vec::new();
    let mut buf = String::new();
    let mut rest = text;
    while !rest.is_empty() {
        if let Some(after) = rest.strip_prefix("\\\\") {
            flush_span(&mut out, &mut buf);
            out.push(Span {
                text: "\n".into(),
                marks: Vec::new(),
                href: None,
            });
            rest = after;
            continue;
        }
        if let Some(after) = rest.strip_prefix("{{") {
            if let Some(end) = after.find("}}") {
                flush_span(&mut out, &mut buf);
                out.push(Span {
                    text: after[..end].to_string(),
                    marks: vec!["code".into()],
                    href: None,
                });
                rest = &after[end + 2..];
                continue;
            }
        }
        if let Some(inner) = rest.strip_prefix('*') {
            if let Some(end) = inner.find('*') {
                if end > 0 {
                    flush_span(&mut out, &mut buf);
                    out.push(Span {
                        text: inner[..end].to_string(),
                        marks: vec!["strong".into()],
                        href: None,
                    });
                    rest = &inner[end + 1..];
                    continue;
                }
            }
        }
        if let Some(inner) = rest.strip_prefix('_') {
            if let Some(end) = inner.find('_') {
                if end > 0 {
                    flush_span(&mut out, &mut buf);
                    out.push(Span {
                        text: inner[..end].to_string(),
                        marks: vec!["em".into()],
                        href: None,
                    });
                    rest = &inner[end + 1..];
                    continue;
                }
            }
        }
        if let Some(inner) = rest.strip_prefix('[') {
            if let Some(end) = inner.find(']') {
                let raw = &inner[..end];
                let (label, href) = match raw.split_once('|') {
                    Some((label, href)) => (label, href),
                    None => (raw, raw),
                };
                flush_span(&mut out, &mut buf);
                out.push(Span {
                    text: label.to_string(),
                    marks: Vec::new(),
                    href: Some(href.to_string()),
                });
                rest = &inner[end + 1..];
                continue;
            }
        }
        let ch = rest.chars().next().unwrap_or_default();
        buf.push(ch);
        rest = &rest[ch.len_utf8()..];
    }
    flush_span(&mut out, &mut buf);
    out
}

fn flush_span(out: &mut Vec<Span>, buf: &mut String) {
    if !buf.is_empty() {
        out.push(Span {
            text: std::mem::take(buf),
            marks: Vec::new(),
            href: None,
        });
    }
}

/// Описание из простого текста (Jira Cloud, если пришла строка): абзацы по пустой строке.
pub fn blocks_from_plain(text: &str) -> Vec<Block> {
    text.replace("\r\n", "\n")
        .split("\n\n")
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(|p| Block::Paragraph {
            spans: vec![Span {
                text: p.to_string(),
                marks: Vec::new(),
                href: None,
            }],
        })
        .collect()
}

/// ADF-документ в блочную модель карточки. Неизвестные контейнеры
/// разворачиваются, чтобы текст не терялся; типы, которых нет в модели,
/// не изобретаются.
pub fn blocks_from_adf(v: &Value) -> Vec<Block> {
    let kind = v.get("type").and_then(|t| t.as_str()).unwrap_or_default();
    if kind == "doc" {
        return blocks_from_children(v);
    }
    block_from_node(v)
}

fn blocks_from_children(node: &Value) -> Vec<Block> {
    node.get("content")
        .and_then(|c| c.as_array())
        .map(|children| children.iter().flat_map(block_from_node).collect())
        .unwrap_or_default()
}

fn block_from_node(node: &Value) -> Vec<Block> {
    let kind = node.get("type").and_then(|t| t.as_str()).unwrap_or_default();
    match kind {
        "paragraph" => {
            let spans = inline_spans(node);
            if spans.is_empty() {
                Vec::new()
            } else {
                vec![Block::Paragraph { spans }]
            }
        }
        "heading" => {
            let level = node
                .get("attrs")
                .and_then(|a| a.get("level"))
                .and_then(|l| l.as_u64())
                .unwrap_or(2)
                .clamp(1, 6) as u8;
            let spans = inline_spans(node);
            if spans.is_empty() {
                Vec::new()
            } else {
                vec![Block::Heading { level, spans }]
            }
        }
        "bulletList" | "orderedList" => {
            let items = node
                .get("content")
                .and_then(|c| c.as_array())
                .map(|list| {
                    list.iter()
                        .map(|item| ListItem {
                            blocks: blocks_from_children(item),
                        })
                        .filter(|item| !item.blocks.is_empty())
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            if items.is_empty() {
                Vec::new()
            } else {
                vec![Block::List {
                    ordered: kind == "orderedList",
                    items,
                }]
            }
        }
        "codeBlock" => {
            let text = node_text(node);
            if text.is_empty() {
                Vec::new()
            } else {
                vec![Block::CodeBlock {
                    language: node
                        .get("attrs")
                        .and_then(|a| a.get("language"))
                        .and_then(|l| l.as_str())
                        .map(str::to_string),
                    text,
                }]
            }
        }
        "blockquote" => {
            let blocks = blocks_from_children(node);
            if blocks.is_empty() {
                Vec::new()
            } else {
                vec![Block::Quote { blocks }]
            }
        }
        "rule" => vec![Block::Rule],
        "text" | "hardBreak" | "mention" | "emoji" | "inlineCard" | "date" | "status" => {
            let mut spans = Vec::new();
            inline_node(node, &mut spans);
            if spans.is_empty() {
                Vec::new()
            } else {
                vec![Block::Paragraph { spans }]
            }
        }
        // media/table/panel/expand и прочие контейнеры: не выдумываем
        // представление, но и не теряем вложенный текст.
        _ => blocks_from_children(node),
    }
}

fn inline_spans(node: &Value) -> Vec<Span> {
    let mut spans = Vec::new();
    if let Some(children) = node.get("content").and_then(|c| c.as_array()) {
        for child in children {
            inline_node(child, &mut spans);
        }
    }
    spans
}

fn inline_node(node: &Value, out: &mut Vec<Span>) {
    let kind = node.get("type").and_then(|t| t.as_str()).unwrap_or_default();
    match kind {
        "text" => {
            let text = node.get("text").and_then(|t| t.as_str()).unwrap_or_default();
            if text.is_empty() {
                return;
            }
            let mut marks = Vec::new();
            let mut href = None;
            if let Some(list) = node.get("marks").and_then(|m| m.as_array()) {
                for mark in list {
                    let kind = mark.get("type").and_then(|t| t.as_str()).unwrap_or_default();
                    match kind {
                        "link" => {
                            href = mark
                                .get("attrs")
                                .and_then(|a| a.get("href"))
                                .and_then(|h| h.as_str())
                                .map(str::to_string);
                        }
                        "strong" | "em" | "code" | "underline" | "strike" => {
                            marks.push(kind.to_string());
                        }
                        _ => {}
                    }
                }
            }
            out.push(Span {
                text: text.to_string(),
                marks,
                href,
            });
        }
        "hardBreak" => out.push(Span {
            text: "\n".to_string(),
            marks: Vec::new(),
            href: None,
        }),
        "mention" => {
            let text = node
                .get("attrs")
                .and_then(|a| a.get("text"))
                .and_then(|t| t.as_str())
                .map(str::to_string)
                .or_else(|| {
                    node.get("attrs")
                        .and_then(|a| a.get("id"))
                        .and_then(|t| t.as_str())
                        .map(|id| format!("@{id}"))
                });
            if let Some(text) = text {
                out.push(Span {
                    text,
                    marks: Vec::new(),
                    href: None,
                });
            }
        }
        "emoji" => {
            if let Some(text) = node
                .get("attrs")
                .and_then(|a| a.get("text"))
                .and_then(|t| t.as_str())
            {
                out.push(Span {
                    text: text.to_string(),
                    marks: Vec::new(),
                    href: None,
                });
            }
        }
        "inlineCard" => {
            if let Some(url) = node
                .get("attrs")
                .and_then(|a| a.get("url"))
                .and_then(|t| t.as_str())
            {
                out.push(Span {
                    text: url.to_string(),
                    marks: Vec::new(),
                    href: Some(url.to_string()),
                });
            }
        }
        "date" => {
            if let Some(text) = node
                .get("attrs")
                .and_then(|a| a.get("timestamp"))
                .and_then(|t| t.as_i64())
                .map(|ms| ms.to_string())
            {
                out.push(Span {
                    text,
                    marks: Vec::new(),
                    href: None,
                });
            }
        }
        "status" => {
            if let Some(text) = node
                .get("attrs")
                .and_then(|a| a.get("text"))
                .and_then(|t| t.as_str())
            {
                out.push(Span {
                    text: text.to_string(),
                    marks: Vec::new(),
                    href: None,
                });
            }
        }
        _ => {
            if let Some(children) = node.get("content").and_then(|c| c.as_array()) {
                for child in children {
                    inline_node(child, out);
                }
            } else if let Some(text) = node.get("text").and_then(|t| t.as_str()) {
                out.push(Span {
                    text: text.to_string(),
                    marks: Vec::new(),
                    href: None,
                });
            }
        }
    }
}

fn node_text(node: &Value) -> String {
    let mut out = String::new();
    if let Some(children) = node.get("content").and_then(|c| c.as_array()) {
        for child in children {
            match child
                .get("type")
                .and_then(|t| t.as_str())
                .unwrap_or_default()
            {
                "text" => out.push_str(
                    child
                        .get("text")
                        .and_then(|t| t.as_str())
                        .unwrap_or_default(),
                ),
                "hardBreak" => out.push('\n'),
                _ => out.push_str(&node_text(child)),
            }
        }
    }
    out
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
