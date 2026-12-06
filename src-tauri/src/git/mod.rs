use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

pub mod mr;

#[derive(Debug, thiserror::Error)]
pub enum GitError {
    #[error("git: {0}")]
    Command(String),
    #[error("не удалось прочитать репозиторий {0}")]
    Repo(String),
}

pub type Result<T> = std::result::Result<T, GitError>;

#[derive(Debug, Clone, PartialEq)]
pub struct Commit {
    pub sha: String,
    pub msg: String,
    pub date: String,
    pub repository: String,
    pub insertions: u32,
    pub deletions: u32,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Refs {
    pub branches: Vec<String>,
    pub commits: Vec<Commit>,
}

fn git(repo: &Path, args: &[&str]) -> Result<String> {
    let out = Command::new("/usr/bin/git")
        .arg("-C")
        .arg(repo)
        .args(args)
        .output()
        .map_err(|e| GitError::Command(e.to_string()))?;
    if !out.status.success() {
        return Err(GitError::Command(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn is_repo(path: &Path) -> bool {
    path.join(".git").exists()
}

/// Настройки могут указывать на папку-воркспейс с несколькими клонами
/// (`~/Code/plvn`), а не на один репозиторий. Ищем клоны на один уровень вглубь.
pub fn discover_repos(path: &Path) -> Vec<PathBuf> {
    if is_repo(path) {
        return vec![path.to_path_buf()];
    }
    let mut repos = Vec::new();
    if let Ok(entries) = fs::read_dir(path) {
        for entry in entries.flatten() {
            let child = entry.path();
            let hidden = child
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with('.'));
            if !hidden && child.is_dir() && is_repo(&child) {
                repos.push(child);
            }
        }
    }
    repos.sort();
    repos
}

pub fn remote_url(repo: &Path) -> Option<String> {
    git(repo, &["remote", "get-url", "origin"]).ok().map(|s| s.trim().to_string())
}

/// Ветки и коммиты по одному ключу. Тонкая обёртка над пакетным поиском.
pub fn find_refs(repo: &PathBuf, key: &str) -> Result<Refs> {
    let mut found = find_refs_many(repo, &[key.to_string()])?;
    Ok(found.remove(key).unwrap_or_default())
}

/// Один проход по репозиторию сразу для всех ключей задач.
/// Ветки и их верхушки читаются одним `for-each-ref`, коммиты — одним
/// `git log` с общим regex по ключам. Это важно: задач могут быть сотни.
pub fn find_refs_many(
    repo: &Path,
    keys: &[String],
) -> Result<std::collections::BTreeMap<String, Refs>> {
    if !is_repo(repo) {
        return Err(GitError::Repo(repo.display().to_string()));
    }
    let repository = repo
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("repo")
        .to_string();
    let mut out: std::collections::BTreeMap<String, Refs> = keys
        .iter()
        .map(|key| (key.clone(), Refs::default()))
        .collect();

    let refs_out = git(
        repo,
        &[
            "for-each-ref",
            "--format=%(refname:short)%09%(objectname)%09%(contents:subject)%09%(authordate:iso-strict)",
            "refs/heads",
        ],
    )?;
    for line in refs_out.lines().filter(|l| !l.trim().is_empty()) {
        let mut parts = line.splitn(4, '\t');
        let (Some(branch), Some(sha), Some(subject), Some(date)) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        for key in keys {
            if !branch.contains(key) {
                continue;
            }
            let Some(refs) = out.get_mut(key) else { continue };
            refs.branches.push(branch.to_string());
            if !refs.commits.iter().any(|c| c.sha == sha) {
                refs.commits.push(Commit {
                    sha: sha.to_string(),
                    msg: subject.to_string(),
                    date: date.to_string(),
                    repository: repository.clone(),
                    insertions: 0,
                    deletions: 0,
                });
            }
        }
    }

    if !keys.is_empty() {
        let pattern = keys
            .iter()
            .map(|key| escape_git_regex(key))
            .collect::<Vec<_>>()
            .join("|");
        let grep = format!("--grep=({pattern})");
        let log_out = git(
            repo,
            &[
                "log",
                "--all",
                "--extended-regexp",
                &grep,
                "--format=%H%x09%s%x09%aI",
                "-n",
                "500",
            ],
        )?;
        for line in log_out.lines().filter(|l| !l.trim().is_empty()) {
            let mut parts = line.splitn(3, '\t');
            let (Some(sha), Some(msg), Some(date)) = (parts.next(), parts.next(), parts.next()) else {
                continue;
            };
            for key in keys {
                if !msg.contains(key) {
                    continue;
                }
                let Some(refs) = out.get_mut(key) else { continue };
                if !refs.commits.iter().any(|c| c.sha == sha) {
                    refs.commits.push(Commit {
                        sha: sha.to_string(),
                        msg: msg.to_string(),
                        date: date.to_string(),
                        repository: repository.clone(),
                        insertions: 0,
                        deletions: 0,
                    });
                }
            }
        }
    }

    let shas: Vec<String> = out
        .values()
        .flat_map(|refs| refs.commits.iter().map(|commit| commit.sha.clone()))
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .take(500)
        .collect();
    if !shas.is_empty() {
        let mut args: Vec<String> = vec![
            "show".into(),
            "--numstat".into(),
            "--format=COMMIT%x09%H".into(),
        ];
        args.extend(shas.iter().cloned());
        let borrowed: Vec<&str> = args.iter().map(String::as_str).collect();
        if let Ok(output) = git(repo, &borrowed) {
            let mut stats: std::collections::HashMap<String, (u32, u32)> =
                std::collections::HashMap::new();
            let mut current: Option<String> = None;
            for line in output.lines() {
                if let Some(sha) = line.strip_prefix("COMMIT\t") {
                    current = Some(sha.trim().to_string());
                    stats.entry(sha.trim().to_string()).or_default();
                    continue;
                }
                let Some(sha) = current.as_ref() else { continue };
                let mut parts = line.splitn(3, '\t');
                let (Some(add), Some(del)) = (parts.next(), parts.next()) else {
                    continue;
                };
                let entry = stats.entry(sha.clone()).or_default();
                entry.0 += add.parse::<u32>().unwrap_or(0);
                entry.1 += del.parse::<u32>().unwrap_or(0);
            }
            for refs in out.values_mut() {
                for commit in &mut refs.commits {
                    if let Some((insertions, deletions)) = stats.get(&commit.sha) {
                        commit.insertions = *insertions;
                        commit.deletions = *deletions;
                    }
                }
            }
        }
    }

    Ok(out)
}

fn escape_git_regex(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if matches!(ch, '\\' | '.' | '^' | '$' | '|' | '?' | '*' | '+' | '(' | ')' | '[' | ']' | '{' | '}') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}
