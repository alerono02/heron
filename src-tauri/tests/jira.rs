use heron_lib::jira::{JiraClient, parse_issue};
use heron_lib::settings::{AuthMode, ProjectConfig};

fn cfg(auth: AuthMode, email: Option<&str>) -> ProjectConfig {
    ProjectConfig {
        id: "abc".into(),
        name: "ABC".into(),
        base_url: "https://abc.atlassian.net".into(),
        auth,
        email: email.map(|e| e.to_string()),
        jql: "project = ABC".into(),
        repos: Vec::new(),
        mr_base_url: None,
        boards: Vec::new(),
        subprojects: Vec::new(),
        color: None,
    }
}

#[test]
fn cloud_uses_basic_auth_with_email() {
    let c = JiraClient::new(&cfg(AuthMode::Cloud, Some("me@example.com")), "tok".into());
    let header = c.auth_header();
    assert!(header.starts_with("Basic "), "{header}");
    let decoded = String::from_utf8(base64_decode(&header[6..])).unwrap();
    assert_eq!(decoded, "me@example.com:tok");
}

#[test]
fn data_center_uses_bearer() {
    let c = JiraClient::new(&cfg(AuthMode::DataCenter, None), "tok".into());
    assert_eq!(c.auth_header(), "Bearer tok");
}

#[test]
fn parses_cloud_issue_with_adf_description() {
    let iss = parse_issue(include_str!("fixtures/cloud_issue.json"), 3).unwrap();
    assert_eq!(iss.key, "ABC-412");
    assert!(iss.description.contains("ретрай"), "{}", iss.description);
    assert!(iss.description.contains("пункт три"));
    assert_eq!(iss.status, "In Progress");
    assert_eq!(iss.status_category, "progress");
    assert_eq!(iss.epic_key.as_deref(), Some("ABC-100"));
    assert_eq!(iss.comments.len(), 1);
}

#[test]
fn parses_dc_issue_with_plain_description() {
    let iss = parse_issue(include_str!("fixtures/dc_issue.json"), 2).unwrap();
    assert_eq!(iss.key, "PROJ-88");
    assert!(iss.description.contains("Vault"));
    assert!(iss.epic_key.is_none());
    assert!(iss.comments.is_empty());
}

fn base64_decode(s: &str) -> Vec<u8> {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = Vec::new();
    let mut buf = 0u32;
    let mut bits = 0;
    for ch in s.bytes() {
        if ch == b'=' { break; }
        let v = T.iter().position(|&c| c == ch).expect("base64") as u32;
        buf = (buf << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    out
}
