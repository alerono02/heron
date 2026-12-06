use heron_lib::settings::{AuthMode, ProjectConfig};

fn valid_cloud() -> ProjectConfig {
    ProjectConfig {
        id: "abc".into(),
        name: "ABC".into(),
        base_url: "https://abc.atlassian.net".into(),
        auth: AuthMode::Cloud,
        email: Some("me@example.com".into()),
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
fn empty_jql_means_all_boards_projects() {
    let mut p = ProjectConfig {
        jql: "   ".into(),
        ..valid_cloud()
    };
    assert!(p.validate().is_ok());
    assert!(heron_lib::settings::effective_jql(&p).contains("currentUser"));

    p.boards.push(heron_lib::settings::BoardConfig {
        id: "abc-x".into(),
        name: "X".into(),
        jql: "project = ABC".into(),
        color: None,
        jira_board_id: Some(1),
        jira_project: Some("ABC".into()),
    });
    p.boards.push(heron_lib::settings::BoardConfig {
        id: "oil-y".into(),
        name: "Y".into(),
        jql: "project = OIL".into(),
        color: None,
        jira_board_id: Some(2),
        jira_project: Some("OIL".into()),
    });
    let jql = heron_lib::settings::effective_jql(&p);
    assert_eq!(jql, "project in (\"ABC\", \"OIL\") ORDER BY updated DESC");
}


#[test]
fn project_key_limits_jql_to_one_project() {
    let p = ProjectConfig {
        project_key: "plavno".into(),
        jql: "project in (PLAVNO, OIL, PH)".into(),
        ..valid_cloud()
    };
    assert_eq!(
        heron_lib::settings::effective_jql(&p),
        "project = \"PLAVNO\" ORDER BY updated DESC"
    );
}
