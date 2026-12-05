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
