use crate::jira::JiraIssue;
use crate::store::Store;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct SyncReport {
    pub project_id: String,
    pub fetched: usize,
    pub updated: usize,
    pub error: Option<String>,
}

pub struct Job {
    pub project_id: String,
    pub me: String,
    pub result: std::result::Result<Vec<JiraIssue>, String>,
}

pub fn sync_many(store: &Store, jobs: Vec<Job>) -> Vec<SyncReport> {
    jobs.into_iter()
        .map(|job| match job.result {
            Ok(issues) => {
                let mut updated = 0;
                for issue in &issues {
                    let is_mine = issue
                        .assignee
                        .as_deref()
                        .map(|a| a == job.me)
                        .unwrap_or(false);
                    if store.upsert_task(&job.project_id, issue, is_mine).is_ok() {
                        updated += 1;
                    }
                }
                SyncReport {
                    project_id: job.project_id,
                    fetched: issues.len(),
                    updated,
                    error: None,
                }
            }
            Err(e) => SyncReport {
                project_id: job.project_id,
                fetched: 0,
                updated: 0,
                error: Some(e),
            },
        })
        .collect()
}

pub const ISSUE_FIELDS: &[&str] = &[
    "summary",
    "status",
    "assignee",
    "reporter",
    "updated",
    "description",
    "comment",
    "parent",
    "priority",
    "issuetype",
    "labels",
    "components",
    "fixVersions",
    "versions",
    "customfield_10020",
];

use crate::git::mr::{Mr, MrProvider};
use crate::git::Refs;
use crate::store::LinkRow;

/// Пишет связи задачи с кодом в store. Полностью заменяет предыдущий набор:
/// ветки и коммиты, затем MR, если он нашёлся.
pub fn sync_links(
    store: &Store,
    project_id: &str,
    key: &str,
    refs: &Refs,
    mr: Option<&Mr>,
) -> crate::store::Result<()> {
    let task_id = format!("{project_id}:{key}");
    let mut links: Vec<LinkRow> = Vec::new();
    for branch in &refs.branches {
        links.push(LinkRow {
            kind: "branch".into(),
            reference: branch.clone(),
            title: None,
            updated_at: None,
        });
    }
    for commit in &refs.commits {
        links.push(LinkRow {
            kind: "commit".into(),
            reference: commit.sha.clone(),
            title: Some(commit.msg.clone()),
            updated_at: Some(commit.date.clone()),
        });
    }
    if let Some(mr) = mr {
        links.push(LinkRow {
            kind: "mr".into(),
            reference: format!("{} {}", mr.num, mr.target),
            title: Some(mr.state.clone()),
            updated_at: None,
        });
    }
    store.replace_links(&task_id, &links)
}

pub struct Collected {
    pub key: String,
    pub refs: Refs,
    pub mr: Option<Mr>,
}

/// Ходит в git и GitLab, ничего не пишет в базу: store не Send, его нельзя
/// держать через await в tauri-команде.
pub async fn collect_for_repos(
    keys: &[String],
    repos: &[crate::settings::RepoConfig],
    provider: Option<&MrProvider>,
) -> Vec<Collected> {
    let mut out = Vec::new();
    for repo in repos {
        for key in keys {
            let Ok(refs) = crate::git::find_refs(&repo.path, key) else {
                continue;
            };
            let mut mr: Option<Mr> = None;
            if let (Some(provider), Some(branch)) = (provider, refs.branches.first()) {
                if let Some(remote) = crate::git::remote_url(&repo.path) {
                    mr = crate::git::mr::detect_mr(provider, &remote, branch, &repo.integration_branch)
                        .await
                        .unwrap_or(None);
                }
            }
            out.push(Collected { key: key.clone(), refs, mr });
        }
    }
    out
}

pub fn apply_links(store: &Store, project_id: &str, collected: &[Collected]) {
    for item in collected {
        let _ = sync_links(store, project_id, &item.key, &item.refs, item.mr.as_ref());
    }
}
