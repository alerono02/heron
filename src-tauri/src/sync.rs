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

/// `*all` — чтобы в карточку попадали все кастомные поля Jira, а не только
/// захардкоженный список. Подписи приходят вместе с `expand=names`.
pub const ISSUE_FIELDS: &[&str] = &["*all"];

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
            repository: None,
            insertions: None,
            deletions: None,
        });
    }
    for commit in &refs.commits {
        links.push(LinkRow {
            kind: "commit".into(),
            reference: commit.sha.clone(),
            title: Some(commit.msg.clone()),
            updated_at: Some(commit.date.clone()),
            repository: Some(commit.repository.clone()),
            insertions: Some(commit.insertions),
            deletions: Some(commit.deletions),
        });
    }
    if let Some(mr) = mr {
        links.push(LinkRow {
            kind: "mr".into(),
            reference: format!("{} {}", mr.num, mr.target),
            title: Some(mr.state.clone()),
            updated_at: None,
            repository: None,
            insertions: None,
            deletions: None,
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
        let clones = crate::git::discover_repos(&repo.path);
        if clones.is_empty() {
            continue;
        }
        let mut by_key: std::collections::BTreeMap<String, Refs> = keys
            .iter()
            .map(|key| (key.clone(), Refs::default()))
            .collect();
        let mut source: std::collections::HashMap<String, std::path::PathBuf> =
            std::collections::HashMap::new();
        let clone_count = clones.len() as u32;
        for (index, clone) in clones.iter().enumerate() {
            let name = clone
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("репозиторий");
            crate::progress::step(
                "git",
                format!("Клон {name} ({}/{clone_count})", index + 1),
                index as u32,
                clone_count,
            );
            let Ok(found) = crate::git::find_refs_many(clone, keys) else {
                continue;
            };
            for (key, found_refs) in found {
                let Some(refs) = by_key.get_mut(&key) else { continue };
                for branch in found_refs.branches {
                    if !refs.branches.contains(&branch) {
                        source.entry(key.clone()).or_insert_with(|| clone.clone());
                        refs.branches.push(branch);
                    }
                }
                for commit in found_refs.commits {
                    if !refs.commits.iter().any(|c| c.sha == commit.sha) {
                        refs.commits.push(commit);
                    }
                }
            }
        }
        for (key, refs) in by_key {
            if refs.branches.is_empty() && refs.commits.is_empty() {
                continue;
            }
            let mut mr: Option<Mr> = None;
            if let (Some(provider), Some(branch), Some(path)) =
                (provider, refs.branches.first(), source.get(&key))
            {
                if let Some(remote) = crate::git::remote_url(path) {
                    crate::progress::step("gitlab", format!("Проверяю MR: {branch}"), 0, 0);
                    mr = crate::git::mr::detect_mr(provider, &remote, branch, &repo.integration_branch)
                        .await
                        .unwrap_or(None);
                }
            }
            out.push(Collected { key, refs, mr });
        }
    }
    out
}

pub fn apply_links(store: &Store, project_id: &str, collected: &[Collected]) {
    for item in collected {
        let _ = sync_links(store, project_id, &item.key, &item.refs, item.mr.as_ref());
    }
}
