use heron_lib::settings::{AuthMode, ProjectConfig};

fn valid_cloud() -> ProjectConfig {
    ProjectConfig {
        id: "abc".into(),
        name: "ABC".into(),
        base_url: "https://abc.atlassian.net".into(),
        auth: AuthMode::Cloud,
        email: Some("me@example.com".into()),
        jql: "project = ABC".into(),
        repos: Vec::new(),
        mr_base_url: None,
        boards: Vec::new(),
        color: None,
    }
}

#[test]
fn rejects_project_without_https_base_url() {
    let p = ProjectConfig {
        base_url: "http://jira.local".into(),
        ..valid_cloud()
    };
    assert!(p.validate().is_err());
}

#[test]
fn missing_email_is_fine_for_data_center() {
    let p = ProjectConfig {
        auth: AuthMode::DataCenter,
        email: None,
        ..valid_cloud()
    };
    assert!(p.validate().is_ok());
}

#[test]
fn cloud_without_email_is_rejected() {
    let p = ProjectConfig {
        email: None,
        ..valid_cloud()
    };
    assert!(p.validate().is_err());
}

#[test]
fn empty_jql_is_rejected() {
    let p = ProjectConfig {
        jql: "   ".into(),
        ..valid_cloud()
    };
    assert!(p.validate().is_err());
}
