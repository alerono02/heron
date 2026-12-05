#[test]
fn transition_payload_is_exactly_id() {
    assert_eq!(heron_lib::jira::transition_body("31"), r#"{"transition":{"id":"31"}}"#);
}
