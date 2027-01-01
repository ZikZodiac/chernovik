import { describe, expect, it } from 'vitest';

import { resolveInitialNavigationArgument } from '../src/preload/navigation-arguments.js';
import { resolveInitialListViewArgument } from '../src/preload/list-view-arguments.js';
import { resolveInitialThemeArguments } from '../src/preload/theme-arguments.js';
import { ipcContracts } from '../src/shared/ipc.js';

describe('IPC schemas', () => {
  it('validates strict list view sorting requests and responses', () => {
    const setListView = ipcContracts['listView:set'].request;
    expect(
      setListView.safeParse({ listView: { sort: 'created' } }).success,
    ).toBe(true);
    expect(
      setListView.safeParse({
        listView: { sort: 'updated', extra: true },
      }).success,
    ).toBe(false);
    expect(setListView.safeParse({ listView: { sort: 'trash' } }).success).toBe(
      false,
    );
    expect(
      ipcContracts['listView:get'].request.safeParse({ extra: true }).success,
    ).toBe(false);
  });

  it('uses the initial list sort from a validated preload argument', () => {
    const encoded = Buffer.from(
      JSON.stringify({ sort: 'title' }),
      'utf8',
    ).toString('base64url');
    expect(
      resolveInitialListViewArgument([`--chernovik-list-view=${encoded}`]),
    ).toEqual({ sort: 'title' });
    expect(
      resolveInitialListViewArgument([
        '--chernovik-list-view=eyJzb3J0IjoidHJhc2gifQ',
      ]),
    ).toEqual({ sort: 'updated' });
  });

  it('validates strict navigation settings and their size limits', () => {
    const navigation = ipcContracts['navigation:set'].request;
    const valid = {
      navigation: {
        selected: { tag: 'work/project' },
        notesGroupExpanded: false,
        expandedTags: ['work'],
      },
    };

    expect(navigation.safeParse(valid).success).toBe(true);
    expect(
      navigation.safeParse({
        ...valid,
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      navigation.safeParse({
        navigation: {
          ...valid.navigation,
          extra: true,
        },
      }).success,
    ).toBe(false);
    expect(
      navigation.safeParse({
        navigation: {
          ...valid.navigation,
          selected: { tag: 'x'.repeat(513) },
        },
      }).success,
    ).toBe(false);
    expect(
      navigation.safeParse({
        navigation: {
          ...valid.navigation,
          expandedTags: ['x'.repeat(513)],
        },
      }).success,
    ).toBe(false);
    expect(
      navigation.safeParse({
        navigation: {
          ...valid.navigation,
          expandedTags: Array.from(
            { length: 2001 },
            (_, index) => `tag${index}`,
          ),
        },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['navigation:get'].request.safeParse({ extra: true }).success,
    ).toBe(false);
  });

  it('validates the small initial navigation preload argument', () => {
    const value = {
      selected: { tag: 'work/project' },
      notesGroupExpanded: false,
    };
    const encoded = Buffer.from(JSON.stringify(value), 'utf8').toString(
      'base64url',
    );

    expect(
      resolveInitialNavigationArgument([`--chernovik-navigation=${encoded}`]),
    ).toEqual(value);
    expect(
      resolveInitialNavigationArgument([
        '--chernovik-navigation=eyJzZWxlY3RlZCI6ImJhZCJ9',
      ]),
    ).toEqual({ selected: 'all', notesGroupExpanded: true });
    expect(
      resolveInitialNavigationArgument([
        `--chernovik-navigation=${Buffer.from(
          JSON.stringify({ ...value, expandedTags: ['large'] }),
          'utf8',
        ).toString('base64url')}`,
      ]),
    ).toEqual({ selected: 'all', notesGroupExpanded: true });
  });

  it('rejects invalid theme values and extra request properties', () => {
    const schema = ipcContracts['theme:set'].request;

    expect(schema.safeParse({ theme: 'automatic' }).success).toBe(false);
    expect(schema.safeParse({ theme: 'dark', extra: true }).success).toBe(
      false,
    );
  });

  it('rejects renderer responses with invalid theme values', () => {
    const schema = ipcContracts['theme:changed'].event;

    expect(schema.safeParse('sepia').success).toBe(false);
  });

  it('validates layout requests and panel-toggle events', () => {
    expect(
      ipcContracts['layout:set'].request.safeParse({
        layout: {
          navigationWidth: -10,
          listWidth: 999,
          navigationVisible: true,
          listVisible: false,
        },
      }).success,
    ).toBe(true);
    expect(
      ipcContracts['layout:set'].request.safeParse({
        layout: {
          navigationWidth: 236,
          listWidth: 300,
          navigationVisible: true,
          listVisible: true,
          extra: true,
        },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['layout:toggle-panel'].event.safeParse({
        panel: 'sidebar',
      }).success,
    ).toBe(false);
  });

  it('accepts additive flush acknowledgement reasons', () => {
    const schema = ipcContracts['notes:flush-request'].event;
    expect(
      schema.safeParse({
        type: 'ack',
        requestId: 1,
        success: false,
        reason: 'save-failed',
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        type: 'ack',
        requestId: 1,
        success: false,
        reason: 'busy',
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        type: 'ack',
        requestId: 1,
        success: false,
        reason: 'unknown',
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        type: 'ack',
        requestId: 1,
        success: true,
        reason: 'busy',
      }).success,
    ).toBe(false);
  });

  it('validates strict note IPC requests and response payloads', () => {
    const id = '018f0000-0000-7000-8000-000000000001';
    const createSchema = ipcContracts['notes:create'].request;
    const updateSchema = ipcContracts['notes:appendUpdate'].request;
    const listSchema = ipcContracts['notes:list'].request;
    const searchSchema = ipcContracts['notes:search'].request;

    expect(createSchema.safeParse({}).success).toBe(true);
    expect(createSchema.safeParse({ extra: true }).success).toBe(false);
    expect(
      updateSchema.safeParse({ id, update: new Uint8Array([1, 2, 3]) }).success,
    ).toBe(true);
    expect(
      updateSchema.safeParse({
        id,
        update: new Uint8Array(8 * 1024 * 1024 + 1),
      }).success,
    ).toBe(false);
    expect(listSchema.safeParse({ limit: 200 }).success).toBe(true);
    expect(listSchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(listSchema.safeParse({ filter: 'untagged' }).success).toBe(true);
    expect(listSchema.safeParse({ filter: 'not-a-filter' }).success).toBe(
      false,
    );
    expect(
      listSchema.safeParse({
        filter: { activeBetween: { from: 0, to: 48 * 60 * 60 * 1000 } },
      }).success,
    ).toBe(true);
    expect(
      listSchema.safeParse({
        filter: { activeBetween: { from: 0, to: 48 * 60 * 60 * 1000 + 1 } },
      }).success,
    ).toBe(false);
    expect(
      listSchema.safeParse({
        filter: { activeBetween: { from: 1.5, to: 3 } },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['notes:navigationCounts'].request.safeParse({
        today: { from: 0, to: 86_400_000 },
      }).success,
    ).toBe(true);
    expect(searchSchema.safeParse({ query: 'x'.repeat(512) }).success).toBe(
      true,
    );
    expect(searchSchema.safeParse({ query: 'x'.repeat(513) }).success).toBe(
      false,
    );
    expect(searchSchema.safeParse({ query: 'ok', extra: true }).success).toBe(
      false,
    );

    const createResponse = ipcContracts['notes:create'].response;
    expect(
      createResponse.safeParse({ ok: true, data: { id, extra: true } }).success,
    ).toBe(false);
    expect(
      createResponse.safeParse({
        ok: false,
        error: { code: 'STORAGE_ERROR', message: 'Unavailable', extra: true },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['notes:list'].response.safeParse({
        ok: true,
        data: {
          notes: [],
          derivedMetadataPending: false,
          titleMetadataPending: false,
        },
      }).success,
    ).toBe(true);
    expect(
      ipcContracts['notes:list'].response.safeParse({
        ok: true,
        data: {
          notes: [
            {
              id,
              title: '',
              titleKey: '',
              excerpt: '',
              createdAt: 0,
              updatedAt: 0,
              isPinned: false,
              isFavorite: false,
              isArchived: false,
              trashedAt: null,
              tags: [{ key: 'work', displayName: 'Работа' }],
            },
          ],
          derivedMetadataPending: false,
          titleMetadataPending: false,
        },
      }).success,
    ).toBe(true);
    expect(
      ipcContracts['notes:list'].response.safeParse({
        ok: true,
        data: {
          notes: [
            {
              id,
              title: '',
              titleKey: '',
              excerpt: '',
              createdAt: 0,
              updatedAt: 0,
              isPinned: false,
              isFavorite: false,
              isArchived: false,
              trashedAt: null,
              tags: Array.from({ length: 11 }, (_, index) => ({
                key: `tag-${index}`,
                displayName: `tag-${index}`,
              })),
              tagCount: 11,
            },
          ],
          derivedMetadataPending: false,
          titleMetadataPending: false,
        },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['notes:list'].response.safeParse({
        ok: true,
        data: {
          notes: [],
          derivedMetadataPending: false,
          titleMetadataPending: false,
          extra: true,
        },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['notes:navigationCounts'].response.safeParse({
        ok: true,
        data: {
          counts: {
            all: 0,
            untagged: 0,
            tasks: 0,
            today: 0,
            pinned: 0,
            archive: 0,
            trash: 0,
          },
          derivedMetadataPending: false,
          titleMetadataPending: false,
          titleMetadataFailed: false,
        },
      }).success,
    ).toBe(true);
  });

  it('validates tag operation IPC payloads and explicit limits', () => {
    const noteIds = Array.from(
      { length: 200 },
      (_, index) =>
        `018f0000-0000-7000-8000-${index.toString().padStart(12, '0')}`,
    );
    const assign = ipcContracts['tags:assign'].request;
    const move = ipcContracts['tags:move'].request;
    const preview = ipcContracts['tags:preview'].request;
    const setColor = ipcContracts['tags:setColor'].request;

    expect(assign.safeParse({ noteIds, tag: 'work' }).success).toBe(true);
    expect(
      assign.safeParse({ noteIds: [...noteIds, noteIds[0]], tag: 'work' })
        .success,
    ).toBe(false);
    expect(
      assign.safeParse({ noteIds: [], tag: 'x'.repeat(513) }).success,
    ).toBe(false);
    expect(
      move.safeParse({ from: 'work/notes', newParent: null }).success,
    ).toBe(true);
    expect(
      move.safeParse({ from: 'work', newParent: null, extra: true }).success,
    ).toBe(false);
    expect(
      preview.safeParse({
        operation: { type: 'assign', noteIds, tag: 'work' },
      }).success,
    ).toBe(true);
    expect(
      preview.safeParse({
        operation: { type: 'delete', tag: 'work', extra: true },
      }).success,
    ).toBe(false);
    expect(setColor.safeParse({ key: 'work', color: '#AABBCC' }).success).toBe(
      true,
    );
    expect(setColor.safeParse({ key: 'work', color: 'red' }).success).toBe(
      false,
    );
  });

  it('falls back to the system theme for unknown preload arguments', () => {
    expect(
      resolveInitialThemeArguments(
        [
          '--chernovik-theme-preference=sepia',
          '--chernovik-initial-theme=sepia',
        ],
        'dark',
      ),
    ).toEqual({ initialTheme: 'dark', themePreference: 'system' });
  });
});
