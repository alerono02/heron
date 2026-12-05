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

pub fn remote_url(repo: &Path) -> Option<String> {
    git(repo, &["remote", "get-url", "origin"]).ok().map(|s| s.trim().to_string())
}

/// Ветки и коммиты, в имени или сообщении которых встречается ключ задачи.
/// Пустой результат — нормальный случай для задачи без кода.
pub fn find_refs(repo: &PathBuf, key: &str) -> Result<Refs> {
    if !is_repo(repo) {
        return Err(GitError::Repo(repo.display().to_string()));
    }
    let refs_out = git(repo, &["for-each-ref", "--format=%(refname:short)", "refs/heads"])?;
    let branches: Vec<String> = refs_out
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| l.contains(key))
        .collect();

    let log_out = git(
        repo,
        &["log", "--all", &format!("--grep={key}"), "--format=%H%x09%s%x09%aI", "-n", "20"],
    )?;
    let commits = log_out
        .lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|line| {
            let mut parts = line.splitn(3, '\t');
            let sha = parts.next()?.to_string();
            let msg = parts.next()?.to_string();
            let date = parts.next()?.to_string();
            Some(Commit { sha, msg, date })
        })
        .collect();

    Ok(Refs { branches, commits })
}
