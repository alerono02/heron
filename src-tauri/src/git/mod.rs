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
/// Сначала читаем ветки, затем одним `git log` с несколькими `--grep`
/// ищем коммиты, в конце добавляем верхушки найденных веток.
pub fn find_refs_many(
    repo: &Path,
    keys: &[String],
) -> Result<std::collections::BTreeMap<String, Refs>> {
    if !is_repo(repo) {
        return Err(GitError::Repo(repo.display().to_string()));
    }
    let mut out: std::collections::BTreeMap<String, Refs> = keys
        .iter()
        .map(|key| (key.clone(), Refs::default()))
        .collect();

    let refs_out = git(repo, &["for-each-ref", "--format=%(refname:short)", "refs/heads"])?;
    let branches: Vec<String> = refs_out
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect();
    for branch in &branches {
        for key in keys {
            if branch.contains(key) {
                if let Some(refs) = out.get_mut(key) {
                    refs.branches.push(branch.clone());
                }
            }
        }
    }

    if !keys.is_empty() {
        let mut args = vec![
            "log".to_string(),
            "--all".to_string(),
            "--format=%H%x09%s%x09%aI".to_string(),
            "-n".to_string(),
            "200".to_string(),
        ];
        for key in keys {
            args.push(format!("--grep={key}"));
        }
        let borrowed: Vec<&str> = args.iter().map(String::as_str).collect();
        let log_out = git(repo, &borrowed)?;
        for line in log_out.lines().filter(|l| !l.trim().is_empty()) {
            let mut parts = line.splitn(3, '\t');
            let (Some(sha), Some(msg), Some(date)) = (parts.next(), parts.next(), parts.next()) else {
                continue;
            };
            for key in keys {
                if msg.contains(key) {
                    if let Some(refs) = out.get_mut(key) {
                        if !refs.commits.iter().any(|c| c.sha == sha) {
                            refs.commits.push(Commit {
                                sha: sha.to_string(),
                                msg: msg.to_string(),
                                date: date.to_string(),
                            });
                        }
                    }
                }
            }
        }
    }

    for key in keys {
        let Some(refs) = out.get_mut(key) else { continue };
        let branches = refs.branches.clone();
        for branch in branches {
            let Ok(tip) = git(repo, &["log", "-1", "--format=%H%x09%s%x09%aI", &branch]) else {
                continue;
            };
            let line = tip.trim();
            let mut parts = line.splitn(3, '\t');
            let (Some(sha), Some(msg), Some(date)) = (parts.next(), parts.next(), parts.next()) else {
                continue;
            };
            if !refs.commits.iter().any(|c| c.sha == sha) {
                refs.commits.push(Commit {
                    sha: sha.to_string(),
                    msg: msg.to_string(),
                    date: date.to_string(),
                });
            }
        }
    }

    Ok(out)
}
