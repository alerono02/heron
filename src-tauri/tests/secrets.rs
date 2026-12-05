#[test]
fn missing_token_has_actionable_message() {
    let e = heron_lib::secrets::load_token("no-such-project-xyz").unwrap_err();
    assert!(
        e.to_string().contains("Keychain"),
        "сообщение должно указывать на Keychain, а не на внутреннюю ошибку: {e}"
    );
}
