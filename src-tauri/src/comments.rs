use serde_json::{json, Value};

use crate::jira::{Comment, JiraClient, JiraError};

pub const MAX_COMMENT_LEN: usize = 32_767;

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum CommentError {
    #[error("Комментарий пустой")]
    Empty,
    #[error("Jira не примет комментарий длиннее {MAX_COMMENT_LEN} символов, сейчас {len}")]
    TooLong { len: usize },
}

pub fn validate_comment(body: &str) -> std::result::Result<(), CommentError> {
    if body.trim().is_empty() {
        return Err(CommentError::Empty);
    }
    let len = body.chars().count();
    if len > MAX_COMMENT_LEN {
        return Err(CommentError::TooLong { len });
    }
    Ok(())
}

pub fn to_adf(text: &str) -> Value {
    let paragraphs: Vec<Value> = text
        .split('\n')
        .map(|line| {
            json!({
                "type": "paragraph",
                "content": if line.is_empty() {
                    Vec::<Value>::new()
                } else {
                    vec![json!({ "type": "text", "text": line })]
                }
            })
        })
        .collect();
    json!({ "type": "doc", "version": 1, "content": paragraphs })
}

pub async fn post_comment(
    client: &JiraClient,
    key: &str,
    body: &str,
    api_version: u8,
) -> std::result::Result<Comment, JiraError> {
    let payload = if api_version >= 3 {
        json!({ "body": to_adf(body) })
    } else {
        json!({ "body": body })
    };
    let v = client.post_json(&format!("issue/{key}/comment"), payload).await?;
    Ok(Comment {
        id: v
            .get("id")
            .and_then(|i| i.as_str())
            .unwrap_or_default()
            .to_string(),
        author: v
            .get("author")
            .and_then(|a| a.get("displayName"))
            .and_then(|n| n.as_str())
            .unwrap_or_default()
            .to_string(),
        body: body.to_string(),
        blocks: crate::jira::blocks_from_plain(body),
        created: v
            .get("created")
            .and_then(|c| c.as_str())
            .unwrap_or_default()
            .to_string(),
    })
}

/// Отправляет комментарий. Черновик чистит только при успехе.
/// Store сюда не передаётся: rusqlite::Connection не Send, и держать его
/// через await в tauri-команде нельзя. Команда открывает стор уже после ответа.
pub async fn send(
    client: &JiraClient,
    key: &str,
    body: &str,
) -> std::result::Result<Comment, String> {
    validate_comment(body).map_err(|e| e.to_string())?;
    post_comment(client, key, body, client.api_version())
        .await
        .map_err(|e| e.to_string())
}
