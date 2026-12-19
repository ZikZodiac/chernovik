PRAGMA user_version = 1;

CREATE TABLE notes (
  fts_id INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT '',
  title_key TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  trashed_at INTEGER,
  search_text TEXT NOT NULL DEFAULT '',
  search_tags TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_notes_active_updated
  ON notes (trashed_at, is_archived, is_pinned DESC, updated_at DESC, fts_id DESC);
CREATE INDEX idx_notes_active_created
  ON notes (trashed_at, is_archived, is_pinned DESC, created_at DESC, fts_id DESC);
CREATE INDEX idx_notes_active_title
  ON notes (trashed_at, is_archived, is_pinned DESC, title_key, fts_id DESC);
CREATE INDEX idx_notes_favorite_updated
  ON notes (trashed_at, is_favorite, is_archived, is_pinned DESC, updated_at DESC, fts_id DESC);
CREATE INDEX idx_notes_trash_updated
  ON notes (trashed_at DESC, updated_at DESC, fts_id DESC);

CREATE TABLE note_updates (
  note_id TEXT NOT NULL,
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  update_blob BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (note_id, sequence),
  FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE TABLE tags (
  tag_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  color TEXT
);

CREATE TABLE note_tags (
  note_id TEXT NOT NULL,
  tag_key TEXT NOT NULL,
  PRIMARY KEY (note_id, tag_key),
  FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE,
  FOREIGN KEY (tag_key) REFERENCES tags (tag_key) ON DELETE CASCADE
);

CREATE INDEX idx_note_tags_tag_note
  ON note_tags (tag_key, note_id);

CREATE TABLE note_links (
  source_note_id TEXT NOT NULL,
  target_key TEXT NOT NULL,
  PRIMARY KEY (source_note_id, target_key),
  FOREIGN KEY (source_note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE INDEX idx_note_links_target_source
  ON note_links (target_key, source_note_id);

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX idx_attachments_note
  ON attachments (note_id);

CREATE VIRTUAL TABLE notes_fts USING fts5(
  title,
  search_text,
  search_tags,
  content='notes',
  content_rowid='fts_id',
  tokenize='unicode61 remove_diacritics 2',
  prefix='2 3 4'
);

CREATE TRIGGER notes_fts_insert AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts (rowid, title, search_text, search_tags)
  VALUES (new.fts_id, new.title, new.search_text, new.search_tags);
END;

CREATE TRIGGER notes_fts_delete AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, title, search_text, search_tags)
  VALUES ('delete', old.fts_id, old.title, old.search_text, old.search_tags);
END;

CREATE TRIGGER notes_fts_update
AFTER UPDATE OF title, search_text, search_tags ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, title, search_text, search_tags)
  VALUES ('delete', old.fts_id, old.title, old.search_text, old.search_tags);
  INSERT INTO notes_fts (rowid, title, search_text, search_tags)
  VALUES (new.fts_id, new.title, new.search_text, new.search_tags);
END;
