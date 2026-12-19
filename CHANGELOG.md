# Журнал изменений

Здесь фиксируются значимые изменения проекта.

Формат основан на [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
версии проекта соответствуют [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.0] - 2026-12-19

### Добавлено

- GitHub Actions CI для TypeScript-пакетов, сгенерированных токенов и Android flavors; Dependabot и шаблон pull request.
- Android-каркас на Kotlin и Compose с flavors RuStore/Google Play, no-op интерфейсами магазинов и экраном проверки дизайн-токенов.
- Единые дизайн-токены CSS, TypeScript и Compose с контрастными текстовыми цветами, состояниями акцента и семантическими статусами.
- Начальный каркас pnpm-монорепозитория и документы для работы агентов.
- Контракты модели Yjs-документа, извлечения Markdown-метаданных, операций с тегами, переименования wiki-ссылок и SQLite-схема версии 1 с тестами.
- Проверка совместимости SQLite-схемы на версиях 3.26.0 и 3.27.0; минимальная версия для Android и Desktop установлена в 3.27.0.

### Изменено

- CI устанавливает pnpm через закреплённый `pnpm/action-setup`; Dependabot игнорирует мажорные обновления TypeScript.
- В базовый TypeScript-конфиг добавлена проверка `noImplicitOverride`.
