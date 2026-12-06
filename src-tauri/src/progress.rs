use serde::Serialize;
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize)]
pub struct SyncStep {
    pub id: String,
    pub label: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct SyncProgress {
    pub running: bool,
    pub stage: String,
    pub detail: String,
    pub done: u32,
    pub total: u32,
    pub steps: Vec<SyncStep>,
}

const STEPS: &[(&str, &str)] = &[
    ("tokens", "Ключ"),
    ("jira", "Jira"),
    ("db", "База"),
    ("git", "Git"),
    ("gitlab", "GitLab"),
];

fn fresh_steps() -> Vec<SyncStep> {
    STEPS
        .iter()
        .map(|(id, label)| SyncStep {
            id: (*id).into(),
            label: (*label).into(),
            status: "queued".into(),
        })
        .collect()
}

fn state() -> &'static Mutex<SyncProgress> {
    static STATE: OnceLock<Mutex<SyncProgress>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(SyncProgress::default()))
}

fn index_of(id: &str) -> Option<usize> {
    STEPS.iter().position(|(step, _)| *step == id)
}

pub fn start() {
    if let Ok(mut p) = state().lock() {
        *p = SyncProgress {
            running: true,
            stage: "Старт".into(),
            detail: "Готовлю синхронизацию".into(),
            done: 0,
            total: 0,
            steps: fresh_steps(),
        };
    }
}

pub fn step(id: &str, detail: impl Into<String>, done: u32, total: u32) {
    let Some(idx) = index_of(id) else { return };
    if let Ok(mut p) = state().lock() {
        p.running = true;
        p.stage = STEPS[idx].1.into();
        p.detail = detail.into();
        p.done = done;
        p.total = total;
        for (i, step) in p.steps.iter_mut().enumerate() {
            step.status = if i < idx {
                if step.status == "failed" { "failed".into() } else { "done".into() }
            } else if i == idx {
                "running".into()
            } else {
                "queued".into()
            };
        }
    }
}

pub fn finish(detail: impl Into<String>, done: u32, total: u32) {
    if let Ok(mut p) = state().lock() {
        p.running = false;
        let failed = p.steps.iter().any(|step| step.status == "failed");
        p.stage = if failed { "Готово с ошибкой".into() } else { "Готово".into() };
        p.detail = detail.into();
        p.done = done;
        p.total = total;
        for step in &mut p.steps {
            if step.status != "failed" {
                step.status = "done".into();
            }
        }
    }
}

pub fn mark_failed(id: &str, detail: impl Into<String>) {
    if let Ok(mut p) = state().lock() {
        if let Some(step) = p.steps.iter_mut().find(|step| step.id == id) {
            step.status = "failed".into();
        }
        p.stage = "Ошибка".into();
        p.detail = detail.into();
    }
}

pub fn fail(detail: impl Into<String>) {
    if let Ok(mut p) = state().lock() {
        p.running = false;
        p.stage = "Ошибка".into();
        p.detail = detail.into();
        for step in &mut p.steps {
            if step.status == "running" {
                step.status = "failed".into();
            }
        }
    }
}

pub fn snapshot() -> SyncProgress {
    state().lock().map(|p| p.clone()).unwrap_or_default()
}
