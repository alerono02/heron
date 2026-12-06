use heron_lib::git::{discover_repos, find_refs};
use std::path::PathBuf;
use std::process::Command;

fn temp_repo(name: &str, branches: &[(&str, &str)]) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("heron-git-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let run = |args: &[&str]| {
        let out = Command::new("/usr/bin/git")
            .args(["-C", dir.to_str().unwrap()])
            .args(["-c", "user.email=t@t", "-c", "user.name=t"])
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {:?}: {}", args, String::from_utf8_lossy(&out.stderr));
    };
    run(&["init", "-q", "-b", "main"]);
    std::fs::write(dir.join("README"), "x").unwrap();
    run(&["add", "."]);
    run(&["commit", "-qm", "chore: init"]);
    for (branch, msg) in branches {
        run(&["checkout", "-q", "-b", branch]);
        std::fs::write(dir.join("f.txt"), msg).unwrap();
        run(&["add", "."]);
        run(&["commit", "-qm", msg]);
        run(&["checkout", "-q", "main"]);
    }
    dir
}

#[test]
fn finds_branch_and_commits_by_key() {
    let repo = temp_repo("branch", &[("feature/ABC-412-retries", "fix: retry ABC-412")]);
    let refs = find_refs(&repo, "ABC-412").unwrap();
    assert_eq!(refs.branches, vec!["feature/ABC-412-retries"]);
    assert_eq!(refs.commits.len(), 1);
    assert!(refs.commits[0].msg.contains("ABC-412"));
}

#[test]
fn task_without_branch_returns_empty() {
    let repo = temp_repo("empty", &[]);
    let refs = find_refs(&repo, "ABC-999").unwrap();
    assert!(refs.branches.is_empty() && refs.commits.is_empty());
}

#[test]
fn discovers_clones_inside_workspace_folder() {
    let root = std::env::temp_dir().join(format!("heron-workspace-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(root.join("api/.git")).unwrap();
    std::fs::create_dir_all(root.join("metrics/.git")).unwrap();
    std::fs::create_dir_all(root.join(".hidden/.git")).unwrap();
    std::fs::create_dir_all(root.join("not-a-repo")).unwrap();

    let repos = discover_repos(&root);
    assert_eq!(repos.len(), 2);
    assert!(repos.iter().any(|p| p.ends_with("api")));
    assert!(repos.iter().any(|p| p.ends_with("metrics")));
    assert!(discover_repos(&root.join("api")) == vec![root.join("api")]);

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn branch_tip_is_shown_even_when_commit_has_no_key() {
    let repo = temp_repo("branch-tip", &[("feature/ABC-777", "feat: no key in message")]);
    let refs = find_refs(&repo, "ABC-777").unwrap();
    assert_eq!(refs.branches, vec!["feature/ABC-777"]);
    assert_eq!(refs.commits.len(), 1);
    assert_eq!(refs.commits[0].msg, "feat: no key in message");
}

#[test]
fn batches_keys_in_one_pass() {
    let repo = temp_repo(
        "batch",
        &[
            ("feature/ABC-1", "feat: first"),
            ("feature/ABC-2", "feat: second"),
        ],
    );
    let found = heron_lib::git::find_refs_many(
        &repo,
        &["ABC-1".to_string(), "ABC-2".to_string()],
    )
    .unwrap();
    assert_eq!(found["ABC-1"].branches, vec!["feature/ABC-1"]);
    assert_eq!(found["ABC-2"].branches, vec!["feature/ABC-2"]);
    assert_eq!(found["ABC-1"].commits.len(), 1);
    assert_eq!(found["ABC-2"].commits.len(), 1);
}
