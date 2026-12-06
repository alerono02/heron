use heron_lib::comments::{to_adf, validate_comment};
use heron_lib::jira::JiraClient;
use heron_lib::settings::{AuthMode, ProjectConfig};
use heron_lib::store::Store;

fn cfg() -> ProjectConfig {
    ProjectConfig {
        id: "abc".into(),
        name: "ABC".into(),
        base_url: "http://127.0.0.1:9".into(),
        auth: AuthMode::DataCenter,
        email: None,
        jql: "project = ABC".into(),
        project_key: String::new(),
        repos: Vec::new(),
        mr_base_url: None,
        boards: Vec::new(),
        subprojects: Vec::new(),
        color: None,
    }
}

#[test]
fn rejects_empty_and_whitespace_only() {
    assert!(validate_comment("").is_err());
    assert!(validate_comment("   \n\t ").is_err());
}

#[test]
fn rejects_over_32767_chars() {
    assert!(validate_comment(&"а".repeat(32_768)).is_err());
    assert!(validate_comment(&"а".repeat(32_767)).is_ok());
}

#[test]
fn adf_splits_lines_into_paragraphs() {
    let adf = to_adf("первая\nвторая");
    assert_eq!(adf["type"], "doc");
    assert_eq!(adf["content"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn draft_survives_failed_send() {
    let store = Store::open_in_memory().unwrap();
    store.save_draft("abc:ABC-1", "текст").unwrap();
    let client = JiraClient::new(&cfg(), "tok".into());
    let res = heron_lib::comments::send(&client, "ABC-1", "текст").await;
    assert!(res.is_err());
    assert_eq!(store.get_draft("abc:ABC-1").unwrap().as_deref(), Some("текст"));
}
