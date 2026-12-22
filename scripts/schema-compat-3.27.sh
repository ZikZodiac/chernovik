#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"
schema_file="$repo_root/packages/core/schema.sql"
migration_file="$repo_root/packages/core/schema-v2.sql"
work_dir="$(mktemp -d)"
trap 'rm -rf -- "$work_dir"' EXIT

build_sqlite() {
  local version="$1"
  local sha256

  case "$version" in
    3.26.0)
      sha256=2ac2ac24bdd63229fc1f7b00ddc4fd497a97448c2cc4ca067d600be53ce56ea5
      ;;
    3.27.0)
      sha256=7e4f294e01fe693e406402349367617ecf5cd0dcb7cb92b3d04d327f7e69dfb6
      ;;
    *)
      printf 'Unsupported SQLite version: %s\n' "$version" >&2
      return 1
      ;;
  esac

  local archive="$work_dir/sqlite-$version.tar.gz"
  local source_dir="$work_dir/sqlite-$version"
  local build_log="$work_dir/build-$version.log"
  local configure_log="$work_dir/configure-$version.log"

  curl --fail --location --silent --show-error \
    --output "$archive" \
    "https://codeload.github.com/sqlite/sqlite/tar.gz/refs/tags/version-$version"
  printf '%s  %s\n' "$sha256" "$archive" | sha256sum --check

  mkdir "$source_dir"
  tar --extract --gzip --file "$archive" --directory "$source_dir" --strip-components=1
  if ! (cd "$source_dir" && ./configure --enable-fts5 >"$configure_log" 2>&1); then
    cat "$configure_log" >&2
    return 1
  fi
  if ! (cd "$source_dir" && make -j2 sqlite3 >"$build_log" 2>&1); then
    cat "$build_log" >&2
    return 1
  fi

  sqlite_bin="$source_dir/sqlite3"
  local actual_version
  actual_version="$("$sqlite_bin" -batch :memory: 'SELECT sqlite_version();')"
  if [[ "$actual_version" != "$version" ]]; then
    printf 'Built SQLite %s, expected %s.\n' "$actual_version" "$version" >&2
    return 1
  fi
}

build_sqlite 3.26.0
sqlite_326="$sqlite_bin"
build_sqlite 3.27.0
sqlite_327="$sqlite_bin"

database="$work_dir/schema-3.27.sqlite"
"$sqlite_327" -batch -bail "$database" < "$schema_file"
"$sqlite_327" -batch -bail "$database" < "$migration_file"
"$sqlite_327" -batch -bail "$database" 'PRAGMA user_version = 2;'
version_output="$("$sqlite_327" -batch -bail "$database" 'PRAGMA user_version;')"
if [[ "$version_output" != "2" ]]; then
  printf 'SQLite 3.27.0 migration did not set schema version 2: %s\n' "$version_output" >&2
  exit 1
fi
smoke_output="$("$sqlite_327" -batch -bail "$database" "
  PRAGMA foreign_keys = ON;
  INSERT INTO notes (
    id, title, title_key, created_at, updated_at,
    search_title, search_text, search_tags
  ) VALUES (
    '018f0000-0000-7000-8000-000000000001',
    'Ёж',
    'ёж',
    1,
    1,
    'Еж',
    'Молоко и хлеб',
    'елка'
  );
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'еж';
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'елка';
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'мои';
  UPDATE notes SET search_title = 'Енот', search_text = 'Чай и хлеб'
    WHERE id = '018f0000-0000-7000-8000-000000000001';
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'еж';
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'енот';
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH '\"МОЛО\"*';
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'чай';
  DELETE FROM notes WHERE id = '018f0000-0000-7000-8000-000000000001';
  SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'чай';
")"
if [[ "$smoke_output" != $'1\n1\n0\n0\n1\n0\n1\n0' ]]; then
  printf 'SQLite 3.27.0 schema/FTS trigger smoke test returned:\n%s\nExpected:\n1\n1\n0\n0\n1\n0\n1\n0\n' "$smoke_output" >&2
  exit 1
fi
printf 'SQLite 3.27.0 schema, folded Cyrillic title/tag search, and FTS triggers: passed.\n'

task_index_plan="$("$sqlite_327" -batch -bail "$database" "
  EXPLAIN QUERY PLAN
  SELECT id FROM notes
  WHERE trashed_at IS NULL AND is_archived = 0 AND open_task_count > 0
  ORDER BY is_pinned DESC, updated_at DESC, fts_id DESC
  LIMIT 50;
")"
if [[ "$task_index_plan" != *"idx_notes_active_tasks"* ]]; then
  printf 'SQLite 3.27.0 did not use the open-task navigation index:\n%s\n' "$task_index_plan" >&2
  exit 1
fi
printf 'SQLite 3.27.0 schema-v2 task index query plan: passed.\n'

error_log="$work_dir/schema-3.26-error.log"
set +e
"$sqlite_326" -batch -bail "$work_dir/schema-3.26.sqlite" < "$schema_file" >"$error_log" 2>&1
schema_status=$?
set -e

if [[ "$schema_status" -eq 0 ]] || ! grep -Fq 'error in tokenizer constructor' "$error_log"; then
  cat "$error_log" >&2
  printf 'SQLite 3.26.0 did not fail schema creation at the expected tokenizer option.\n' >&2
  exit 1
fi
printf 'SQLite 3.26.0 rejects remove_diacritics=2 as expected:\n'
cat "$error_log"
