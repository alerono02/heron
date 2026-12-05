# Heron

Личный диспетчер для macOS: мои задачи из нескольких Jira и связи с кодом в одном окне.

## Запуск

```bash
pnpm install
pnpm tauri dev
```

**Запускай из Терминала или Finder, не из песочницы/агента.** Приложению нужен доступ к
Keychain macOS для токенов Jira; процессы под песочницей получают
`UNIX[Operation not permitted]` и не могут ни сохранить токен, ни прочитать его.

## Что уже работает

- настройки проектов (Cloud: email + API-токен, Data Center: PAT), токены в Keychain
- чтение Jira: JQL, ADF-описание, поля, комментарии, переходы
- снимок в SQLite (`~/Library/Application Support/Heron/heron.db`)
- список задач с фильтром «только мои»
- карточка задачи: описание, эпик, код по ключу, обсуждение, поля Jira
- смена статуса через transitions
- комментарий с локальным черновиком

## Чего ещё нет

- чтение git: ветки, коммиты, MR в интеграционную ветку
- дайджест, ассистент, раздел «Ревью»

План: `docs/superpowers/plans/2026-12-05-heron-first-connection.md`
Дизайн: `docs/superpowers/specs/2026-11-20-heron-design.md`
