use serde::Serialize;
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize, Default)]
pub struct SyncProgress {
    pub running: bool,
    pub stage: String,
    pub detail: String,
    pub done: u32,
    pub total: u32,
}

fn state() -> &'static Mutex<SyncProgress> {
    static STATE: OnceLock<Mutex<SyncProgress>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(SyncProgress::default()))
}

pub fn start() {
    if let Ok(mut p) = state().lock() {
        *p = SyncProgress {
            running: true,
            stage: "Старт".into(),
            detail: "Готовлю синхронизацию".into(),
            done: 0,
            total: 0,
        };
    }
}

pub fn set(stage: &str, detail: impl Into<String>, done: u32, total: u32) {
    if let Ok(mut p) = state().lock() {
        p.running = true;
        p.stage = stage.into();
        p.detail = detail.into();
        p.done = done;
        p.total = total;
    }
}

pub fn finish(detail: impl Into<String>, done: u32, total: u32) {
    if let Ok(mut p) = state().lock() {
        p.running = false;
        p.stage = "Готово".into();
        p.detail = detail.into();
        p.done = done;
        p.total = total;
    }
}

pub fn fail(detail: impl Into<String>) {
    if let Ok(mut p) = state().lock() {
        p.running = false;
        p.stage = "Ошибка".into();
        p.detail = detail.into();
    }
}

pub fn snapshot() -> SyncProgress {
    state().lock().map(|p| p.clone()).unwrap_or_default()
}
