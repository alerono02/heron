/// Определение открытого MR в интеграционную ветку.
/// Провайдер один — GitLab; Github добавляется отдельным вариантом, когда понадобится.
#[derive(Debug, Clone)]
pub struct Mr {
    pub num: String,
    pub target: String,
    pub state: String,
}

pub enum MrProvider {
    GitLab { base_url: String, token: String },
}

pub fn gitlab_path(remote: &str) -> Option<String> {
    let trimmed = remote.trim().trim_end_matches(".git");
    let idx = trimmed.find("://")?;
    let after = &trimmed[idx + 3..];
    let without_host = after.split_once('/')?.1;
    Some(without_host.to_string())
}

pub fn encode_path(path: &str) -> String {
    let mut out = String::new();
    for b in path.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

impl MrProvider {
    pub fn label(&self) -> &'static str {
        match self {
            MrProvider::GitLab { .. } => "GitLab",
        }
    }
}

/// Ищет открытый MR из ветки задачи в интеграционную ветку.
pub async fn detect_mr(
    provider: &MrProvider,
    remote: &str,
    source_branch: &str,
    target: &str,
) -> std::result::Result<Option<Mr>, String> {
    let MrProvider::GitLab { base_url, token } = provider;
    let path = gitlab_path(remote).ok_or_else(|| format!("не разобрать remote [{remote}]"))?;
    let url = format!(
        "{}/api/v4/projects/{}/merge_requests?source_branch={}&target_branch={}&state=opened",
        base_url.trim_end_matches('/'),
        encode_path(&path),
        encode_path(source_branch),
        encode_path(target)
    );
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    let resp = client
        .get(&url)
        .header("PRIVATE-TOKEN", token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitLab ответил {}", resp.status().as_u16()));
    }
    let list: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let first = list.as_array().and_then(|a| a.first()).cloned();
    Ok(first.map(|mr| Mr {
        num: mr
            .get("iid")
            .and_then(|v| v.as_i64())
            .map(|n| format!("!{n}"))
            .unwrap_or_else(|| "!?".into()),
        target: target.to_string(),
        state: mr
            .get("state")
            .and_then(|v| v.as_str())
            .unwrap_or("opened")
            .to_string(),
    }))
}
