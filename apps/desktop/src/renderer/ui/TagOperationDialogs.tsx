import { useEffect, useMemo, useRef, useState } from 'react';

import {
  normalizeTag,
  type TagOperation,
  type TagOperationPreview,
  type TagTreeNode,
} from '@chernovik/core';
import { tokens } from '@chernovik/tokens/tokens';
import { strings } from '../../shared/strings.js';
import { Button } from './kit/Button.js';

export type TagDialogState =
  | { type: 'rename'; key: string; displayName: string }
  | { type: 'move'; key: string; displayName: string }
  | { type: 'delete'; key: string; preview: TagOperationPreview }
  | { type: 'color'; key: string; color: string | null }
  | { type: 'assign'; noteId: string }
  | {
      type: 'merge';
      operation: TagOperation;
      preview: TagOperationPreview;
    };

interface TagOperationDialogsProps {
  dialog: TagDialogState | null;
  tagTree: readonly TagTreeNode[];
  onClose: () => void;
  onSubmit: (operation: TagOperation, confirmCollision?: boolean) => void;
  onSetTagColor: (key: string, color: string | null) => void;
}

const paletteEntries = Object.entries(tokens.tagPalette);

export function TagOperationDialogs({
  dialog,
  tagTree,
  onClose,
  onSubmit,
  onSetTagColor,
}: TagOperationDialogsProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState('');
  const [filter, setFilter] = useState('');

  const flatTags = useMemo(() => flattenTags(tagTree), [tagTree]);
  const tag =
    dialog && 'key' in dialog
      ? flatTags.find((candidate) => candidate.key === dialog.key)
      : undefined;

  useEffect(() => {
    if (!dialog || !dialogRef.current) {
      return;
    }
    if (!dialogRef.current.open) {
      dialogRef.current.showModal();
    }
    if (dialog.type === 'rename') {
      setName(tag?.displayName.split('/').at(-1) ?? dialog.displayName);
    } else if (dialog.type === 'move') {
      const currentDisplayName = tag?.displayName ?? dialog.displayName;
      setParent(
        currentDisplayName.includes('/')
          ? currentDisplayName.slice(0, currentDisplayName.lastIndexOf('/'))
          : '',
      );
    } else {
      setName('');
    }
    setValidationError(null);
    setSelectedTag('');
    setFilter('');
  }, [dialog, tag?.displayName]);

  useEffect(
    () => () => {
      if (dialogRef.current?.open) {
        dialogRef.current.close();
      }
    },
    [],
  );

  if (!dialog) {
    return null;
  }

  const close = (): void => {
    dialogRef.current?.close();
    onClose();
  };
  const submitName = (): void => {
    if (dialog.type !== 'rename') {
      return;
    }
    try {
      const currentPath = tag?.displayName ?? dialog.displayName;
      const parentPath = currentPath.includes('/')
        ? currentPath.slice(0, currentPath.lastIndexOf('/'))
        : '';
      const nextName = parentPath ? `${parentPath}/${name}` : name;
      const normalized = normalizeTag(nextName);
      setValidationError(null);
      onSubmit({ type: 'rename', from: dialog.key, to: normalized.display });
    } catch {
      setValidationError(strings.tagInvalidName);
    }
  };
  const submitMove = (): void => {
    if (dialog.type !== 'move') {
      return;
    }
    onSubmit({
      type: 'move',
      from: dialog.displayName,
      newParent: parent.length > 0 ? parent : null,
    });
  };

  if (dialog.type === 'color') {
    return (
      <dialog
        aria-label={strings.tagColor}
        className="tag-color-dialog"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={onClose}
        ref={dialogRef}
      >
        <h2>{strings.tagColor}</h2>
        <div className="tag-palette">
          {paletteEntries.map(([name, entry]) => (
            <button
              aria-label={getTagPaletteLabel(name)}
              aria-pressed={dialog.color?.toUpperCase() === entry.canonical}
              className="tag-palette-option"
              key={name}
              onClick={() => {
                onSetTagColor(dialog.key, entry.canonical);
                close();
              }}
              style={{ color: `var(--chernovik-${entry.token})` }}
              type="button"
            >
              <span aria-hidden="true" />
            </button>
          ))}
          <button
            aria-label={strings.tagNoColor}
            aria-pressed={dialog.color === null}
            className="tag-palette-option is-no-color"
            onClick={() => {
              onSetTagColor(dialog.key, null);
              close();
            }}
            type="button"
          >
            {strings.tagNoColor}
          </button>
        </div>
      </dialog>
    );
  }

  if (dialog.type === 'merge') {
    return (
      <dialog
        aria-describedby="tag-merge-description"
        aria-labelledby="tag-merge-title"
        className="kit-dialog"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={onClose}
        ref={dialogRef}
      >
        <h2 id="tag-merge-title">{strings.tagMergeTitle}</h2>
        <p id="tag-merge-description">
          {strings.tagMergeDescription(
            dialog.preview.collisionTarget?.displayName ?? '',
            dialog.preview.affectedNoteCount,
          )}
        </p>
        <div className="kit-dialog-actions">
          <Button autoFocus onClick={close} variant="secondary">
            {strings.cancel}
          </Button>
          <Button
            onClick={() => onSubmit(dialog.operation, true)}
            type="button"
          >
            {strings.tagMerge}
          </Button>
        </div>
      </dialog>
    );
  }

  if (dialog.type === 'delete') {
    return (
      <dialog
        aria-describedby="tag-delete-description"
        aria-labelledby="tag-delete-title"
        className="kit-dialog"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={onClose}
        ref={dialogRef}
      >
        <h2 id="tag-delete-title">{strings.tagDeleteTitle}</h2>
        <p id="tag-delete-description">
          {strings.tagDeleteDescription(
            tag?.displayName ?? dialog.key,
            dialog.preview.affectedNoteCount,
            dialog.preview.descendantCount,
          )}
        </p>
        <div className="kit-dialog-actions">
          <Button autoFocus onClick={close} variant="secondary">
            {strings.cancel}
          </Button>
          <Button
            onClick={() => onSubmit({ type: 'delete', tag: dialog.key }, true)}
            variant="danger"
          >
            {strings.tagDelete}
          </Button>
        </div>
      </dialog>
    );
  }

  if (dialog.type === 'assign') {
    const filteredTags = flatTags.filter((candidate) =>
      `${candidate.displayName} ${candidate.key}`
        .toLocaleLowerCase('ru')
        .includes(filter.toLocaleLowerCase('ru')),
    );
    return (
      <dialog
        aria-labelledby="tag-assign-title"
        className="kit-dialog tag-edit-dialog"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={onClose}
        ref={dialogRef}
      >
        <h2 id="tag-assign-title">{strings.tagAssignTitle}</h2>
        <label>
          {strings.tagNameLabel}
          <input
            autoFocus
            onChange={(event) => {
              setFilter(event.currentTarget.value);
              setSelectedTag(event.currentTarget.value);
            }}
            value={selectedTag}
          />
        </label>
        <ul aria-label={strings.tagExistingList} className="tag-existing-list">
          {filteredTags.map((candidate) => (
            <li key={candidate.key}>
              <button
                onClick={() => {
                  setSelectedTag(candidate.displayName);
                  setFilter(candidate.displayName);
                }}
                role="option"
                type="button"
              >
                {candidate.displayName}
              </button>
            </li>
          ))}
        </ul>
        <div className="kit-dialog-actions">
          <Button onClick={close} variant="secondary">
            {strings.cancel}
          </Button>
          <Button
            disabled={selectedTag.trim().length === 0}
            onClick={() =>
              onSubmit({
                type: 'assign',
                noteIds: [dialog.noteId],
                tag: selectedTag.trim(),
              })
            }
          >
            {strings.tagAssign}
          </Button>
        </div>
      </dialog>
    );
  }

  const parentPath =
    tag?.displayName.includes('/') === true
      ? tag.displayName.slice(0, tag.displayName.lastIndexOf('/'))
      : '';
  const validParents = flatTags.filter(
    (candidate) =>
      candidate.key !== dialog.key &&
      !candidate.key.startsWith(`${dialog.key}/`),
  );
  return (
    <dialog
      aria-describedby="tag-edit-description"
      aria-labelledby="tag-edit-title"
      className="kit-dialog tag-edit-dialog"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={onClose}
      ref={dialogRef}
    >
      <h2 id="tag-edit-title">
        {dialog.type === 'rename' ? strings.tagRename : strings.tagMove}
      </h2>
      <p id="tag-edit-description">
        {dialog.type === 'rename'
          ? strings.tagParentPath(parentPath)
          : strings.tagMoveDescription(tag?.displayName ?? dialog.displayName)}
      </p>
      {dialog.type === 'rename' ? (
        <label>
          {strings.tagNameLabel}
          <input
            autoFocus
            aria-invalid={validationError !== null}
            onChange={(event) => setName(event.currentTarget.value)}
            value={name}
          />
        </label>
      ) : (
        <label>
          {strings.tagParentLabel}
          <select
            onChange={(event) => setParent(event.currentTarget.value)}
            value={parent}
          >
            <option value="">{strings.tagRoot}</option>
            {validParents.map((candidate) => (
              <option key={candidate.key} value={candidate.displayName}>
                {candidate.displayName}
              </option>
            ))}
          </select>
        </label>
      )}
      {validationError ? <p role="alert">{validationError}</p> : null}
      <div className="kit-dialog-actions">
        <Button onClick={close} variant="secondary">
          {strings.cancel}
        </Button>
        <Button onClick={dialog.type === 'rename' ? submitName : submitMove}>
          {strings.confirm}
        </Button>
      </div>
    </dialog>
  );
}

function flattenTags(nodes: readonly TagTreeNode[]): TagTreeNode[] {
  return nodes.flatMap((node) => [node, ...flattenTags(node.children)]);
}

function getTagPaletteLabel(name: string): string {
  return (
    Object.entries(strings.tagPalette).find(([key]) => key === name)?.[1] ??
    name
  );
}
