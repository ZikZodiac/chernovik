ALTER TABLE notes
  ADD COLUMN open_task_count INTEGER NOT NULL DEFAULT -1
  CHECK (open_task_count >= -1);
--#

CREATE INDEX idx_notes_active_tasks
  ON notes (
    trashed_at, is_archived, open_task_count,
    is_pinned DESC, updated_at DESC, fts_id DESC
  );
--#
