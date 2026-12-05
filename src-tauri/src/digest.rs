use crate::store::{Store, TaskFilter};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DigestKind {
    MrOpened,
    Stale,
    StatusChanged,
}

impl DigestKind {
    fn rank(self) -> u8 {
        match self {
            DigestKind::MrOpened => 0,
            DigestKind::Stale => 1,
            DigestKind::StatusChanged => 2,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DigestItem {
    pub task_id: String,
    pub key: String,
    pub kind: DigestKind,
    pub text: String,
}

const MAX_ITEMS: usize = 5;
const STALE_AFTER_DAYS: i64 = 5;

/// Дайджест — «что изменилось с прошлого взгляда». Считается по снимку,
/// без обращения к Jira: свежесть берётся из task.updated_at и ссылок на MR.
pub fn build_digest(
    store: &Store,
    filter: TaskFilter,
    now: &str,
) -> crate::store::Result<Vec<DigestItem>> {
    let now_ts = parse_iso(now).unwrap_or(0);
    let mut items: Vec<DigestItem> = Vec::new();

    for row in store.list_tasks(filter)? {
        let task_id = row.id.clone();
        let updated = parse_iso(&row.updated).unwrap_or(0);
        let days = if now_ts > 0 && updated > 0 {
            (now_ts - updated) / 86_400
        } else {
            0
        };

        if let Some(mr) = row.mr_num.clone() {
            items.push(DigestItem {
                task_id: task_id.clone(),
                key: row.key.clone(),
                kind: DigestKind::MrOpened,
                text: format!("{} → {} ждёт ревью", mr, row.mr_target.clone().unwrap_or_default()),
            });
        }

        if days >= STALE_AFTER_DAYS {
            items.push(DigestItem {
                task_id: task_id.clone(),
                key: row.key.clone(),
                kind: DigestKind::Stale,
                text: format!("статус не менялся {days} дн."),
            });
        } else if days < 1 && updated > 0 {
            items.push(DigestItem {
                task_id: task_id.clone(),
                key: row.key.clone(),
                kind: DigestKind::StatusChanged,
                text: "обновлена сегодня".into(),
            });
        }
    }

    items.sort_by(|a, b| a.kind.rank().cmp(&b.kind.rank()).then(a.key.cmp(&b.key)));
    items.truncate(MAX_ITEMS);
    Ok(items)
}

/// Разбирает `2026-12-05T10:00:00.000+0300` или `2026-12-05T10:00:00` в секунды.
fn parse_iso(s: &str) -> Option<i64> {
    let date = s.get(0..10)?;
    let time = s.get(11..19).unwrap_or("00:00:00");
    let (y, m, d) = (
        date.get(0..4)?.parse::<i64>().ok()?,
        date.get(5..7)?.parse::<i64>().ok()?,
        date.get(8..10)?.parse::<i64>().ok()?,
    );
    let (hh, mm, ss) = (
        time.get(0..2)?.parse::<i64>().ok()?,
        time.get(3..5)?.parse::<i64>().ok()?,
        time.get(6..8)?.parse::<i64>().ok()?,
    );
    Some(days_from_civil(y, m, d) * 86_400 + hh * 3600 + mm * 60 + ss)
}

/// Дни с 1970-01-01 (алгоритм Ховарда Хиннанта, без внешних зависимостей).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Текущее время в том же формате, что отдаёт Jira: `YYYY-MM-DDTHH:MM:SS`.
pub fn now_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}
