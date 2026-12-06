use heron_lib::jira::{Block, JiraClient, blocks_from_wiki, parse_issue};
use heron_lib::settings::{AuthMode, ProjectConfig};

fn cfg(auth: AuthMode, email: Option<&str>) -> ProjectConfig {
    ProjectConfig {
        id: "abc".into(),
        name: "ABC".into(),
        base_url: "https://abc.atlassian.net".into(),
        auth,
        email: email.map(|e| e.to_string()),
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
    // Data Center отдаёт plain text — он тоже приходит блоками, чтобы
    // карточка рисовала его тем же безопасным путём.
    assert_eq!(iss.description_blocks.len(), 1, "{:?}", iss.description_blocks);
    assert!(matches!(iss.description_blocks[0], Block::Paragraph { .. }));
}

#[test]
fn adf_becomes_structured_blocks_with_marks_and_links() {
    let iss = parse_issue(include_str!("fixtures/rich_adf.json"), 3).unwrap();
    assert!(matches!(
        iss.description_blocks.first(),
        Some(Block::Heading { level: 3, .. })
    ));

    let Block::Paragraph { spans } = &iss.description_blocks[1] else {
        panic!("второй блок должен быть абзацем: {:?}", iss.description_blocks);
    };
    assert!(spans.iter().any(|s| s.text == "жирный" && s.marks.iter().any(|m| m == "strong")));
    assert!(spans.iter().any(|s| s.text == "code" && s.marks.iter().any(|m| m == "code")));
    let link = spans.iter().find(|s| s.text == "ссылка").expect("link span");
    assert_eq!(link.href.as_deref(), Some("https://example.com/doc"));
    // HTML из Jira остаётся текстом, а не разметкой.
    assert!(spans.iter().any(|s| s.text.contains("<script>")));

    let Block::List { ordered, items } = &iss.description_blocks[2] else {
        panic!("третий блок должен быть списком: {:?}", iss.description_blocks);
    };
    assert!(*ordered);
    assert_eq!(items.len(), 2);

    let Block::CodeBlock { language, text } = &iss.description_blocks[3] else {
        panic!("четвёртый блок должен быть кодом: {:?}", iss.description_blocks);
    };
    assert_eq!(language.as_deref(), Some("ts"));
    assert!(text.contains("const x = 1;"));
    assert!(text.contains("return x;"));
}

#[test]
fn data_center_wiki_description_and_comments_become_blocks() {
    let iss = parse_issue(include_str!("fixtures/dc_wiki_issue.json"), 2).unwrap();
    assert!(matches!(
        iss.description_blocks.first(),
        Some(Block::Heading { level: 3, .. })
    ));

    let Block::Paragraph { spans } = &iss.description_blocks[1] else {
        panic!("ожидался абзац: {:?}", iss.description_blocks);
    };
    assert!(spans.iter().any(|s| s.text == "жирным" && s.marks.iter().any(|m| m == "strong")));
    let link = spans.iter().find(|s| s.text == "ссылкой").expect("wiki link");
    assert_eq!(link.href.as_deref(), Some("https://example.com/doc"));

    assert!(matches!(
        &iss.description_blocks[2],
        Block::List { ordered: false, items } if items.len() == 2
    ));
    assert!(matches!(
        &iss.description_blocks[3],
        Block::CodeBlock { language: Some(language), text } if language == "ts" && text.contains("const x = 1;")
    ));

    let comment = &iss.comments[0];
    assert!(matches!(comment.blocks.first(), Some(Block::Heading { level: 4, .. })));
    let Block::Paragraph { spans } = &comment.blocks[1] else {
        panic!("ожидался абзац комментария: {:?}", comment.blocks);
    };
    assert!(spans.iter().any(|s| s.text == "plural.ts" && s.marks.iter().any(|m| m == "code")));
    assert!(spans.iter().any(|s| s.text == "важно" && s.marks.iter().any(|m| m == "strong")));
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


#[test]
fn empty_bullet_marker_does_not_loop_forever() {
    let blocks = blocks_from_wiki(" * \n\n*Цель:* текст");
    assert!(!blocks.is_empty());
    assert!(matches!(blocks.last(), Some(Block::Paragraph { .. })));
}

#[test]
fn wiki_table_becomes_structured_table() {
    let blocks = blocks_from_wiki("|A|B|\n|1|2|");
    let Block::Table { headers, rows } = &blocks[0] else {
        panic!("ожидалась таблица: {:?}", blocks);
    };
    assert_eq!(headers.len(), 2);
    assert_eq!(headers[0][0].text, "A");
    assert_eq!(headers[1][0].text, "B");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0][0][0].text, "1");
}
