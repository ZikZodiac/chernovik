# ADR-0005: Схема SQLite

## Контекст

Desktop на Electron и Android должны использовать одну переносимую схему SQLite для заметок, Yjs-обновлений, извлечённых метаданных и поиска. Встроенная SQLite Android — от версии 3.22 с включённым при сборке FTS5; поэтому схема не должна зависеть от более новых возможностей SQLite.

## Решение

Схема версии `PRAGMA user_version = 1` находится в `packages/core/schema.sql`. При открытии базы приложение отдельно включает `PRAGMA foreign_keys = ON` и задаёт `PRAGMA journal_mode = WAL`; эти режимы не являются частью schema-файла. Обновление `user_version` и создание таблиц выполняются в транзакции вызывающей миграции.

### Таблицы и колонки

- `notes`: `fts_id` — стабильный целочисленный ключ для внешнего содержимого FTS; `id` — UUIDv7 заметки; `title` — извлечённый заголовок; `title_key` — NFC и lowercase ключ заголовка; `excerpt` — фрагмент списка; `created_at`, `updated_at` — Unix epoch в миллисекундах UTC; `is_pinned`, `is_favorite`, `is_archived` — флаги; `trashed_at` — время помещения в корзину либо `NULL`; `search_text` — извлечённый текст; `search_tags` — индексируемые текстовые теги.
- `note_updates`: `note_id` — заметка; `sequence` — локальный порядок обновлений; `update_blob` — Yjs update v1 в BLOB; `created_at` — Unix epoch в миллисекундах UTC.
- `tags`: `tag_key` — NFC-нормализованный lowercase путь; `display_name` — отображаемое имя; `color` — цвет либо `NULL`.
- `note_tags`: `note_id` — заметка; `tag_key` — ключ тега.
- `note_links`: `source_note_id` — заметка-источник; `target_key` — NFC-нормализованный lowercase ключ заголовка-цели.
- `attachments`: `id` — идентификатор вложения; `note_id` — владелец; `relative_path` — относительный путь к файлу; `mime_type` — MIME-тип; `byte_size` — размер в байтах; `created_at` — Unix epoch в миллисекундах UTC.
- `settings`: `key` — ключ настройки; `value` — строковое значение.
- `notes_fts`: FTS5-виртуальная таблица с колонками `title`, `search_text`, `search_tags`; `content='notes'` и `content_rowid='fts_id'` используют колонки таблицы `notes`, не копируя их в хранилище FTS.

### Индексы и выборки

- `idx_notes_active_updated`, `idx_notes_active_created`, `idx_notes_active_title` обслуживают активные заметки и варианты сортировки по обновлению, созданию и ключу заголовка; `is_pinned DESC` стоит перед ключом сортировки. Активный список фильтрует `trashed_at IS NULL` и `is_archived = 0`, архив — `trashed_at IS NULL` и `is_archived = 1`.
- `idx_notes_favorite_updated` обслуживает избранное (`trashed_at IS NULL`, `is_favorite = 1`, `is_archived = 0`) с закреплёнными сверху и сортировкой по `updated_at DESC`.
- `idx_notes_trash_updated` обслуживает корзину; сортировка — `trashed_at DESC, updated_at DESC`.
- Первичный ключ `note_tags(note_id, tag_key)` обслуживает список тегов заметки; `idx_note_tags_tag_note(tag_key, note_id)` — выборку заметок по ключу тега. Для родительского тега вызывающий код передаёт ключи самого тега и его потомков.
- Первичный ключ `note_links(source_note_id, target_key)` обслуживает ссылки заметки; `idx_note_links_target_source(target_key, source_note_id)` — обратные ссылки.
- `idx_attachments_note(note_id)` обслуживает выборку и удаление вложений заметки.
- Первичные ключи и внешние ключи покрывают чтение журнала, загрузку тега и связанные с заметкой вложения.

`notes_fts` использует токенайзер `unicode61 remove_diacritics 2` и префиксные индексы `2 3 4`; `trigram` не используется. FTS5 — единственное требование к опции сборки SQLite. Триггеры синхронизируют внешнюю таблицу при вставке, обновлении индексируемых колонок и удалении `notes`.

Используются возможности SQLite, доступные в версии 3.22: обычные таблицы, `INTEGER PRIMARY KEY AUTOINCREMENT`, `UNIQUE`, `CHECK`, первичные и внешние ключи с `ON DELETE CASCADE`, `CREATE INDEX`, триггеры, `PRAGMA user_version`, FTS5 external-content с `unicode61` и префиксами. `WITHOUT ROWID`, частичные индексы, `STRICT`, `RETURNING`, generated columns, UPSERT, JSON1 и расширения не используются. FTS5 должен быть включён в сборке SQLite; системная сборка Android без него не удовлетворяет контракту.

## Последствия

В Yjs остаётся единственный источник Markdown; в `notes` хранится извлечённый обычный текст, необходимый внешнему содержимому FTS, вместо дублирования того же текста внутри FTS. При каждой транзакции сохранения вызывающая сторона обновляет производные поля заметки, привязки, ссылки и журнал согласованно; триггеры обеспечивают согласованность FTS с `notes`. SQLite не может проверить UUIDv7, NFC и lowercase Unicode-преобразование; их гарантирует код ядра. Изменение таблиц требует следующей миграции и увеличения `user_version`.

## Статус

Принято.
