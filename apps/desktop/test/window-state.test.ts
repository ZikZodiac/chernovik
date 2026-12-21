import { describe, expect, it } from 'vitest';

import { restoreWindowState } from '../src/main/window-state.js';
import type { WindowState } from '../src/shared/ipc.js';

const displays = [
  {
    id: 1,
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  },
  {
    id: 2,
    workArea: { x: 1920, y: 0, width: 1280, height: 800 },
  },
];

const state: WindowState = {
  bounds: { x: 2800, y: 700, width: 1200, height: 720 },
  isMaximized: true,
  displayId: '2',
};

describe('restoreWindowState', () => {
  it('clamps a saved window to the available work area', () => {
    expect(restoreWindowState(state, displays, 1)).toEqual({
      bounds: { x: 2000, y: 80, width: 1200, height: 720 },
      isMaximized: true,
      displayId: '2',
    });
  });

  it('resets to the primary display when the saved monitor is disconnected', () => {
    expect(restoreWindowState(state, [displays[0]!], 1)).toEqual({
      bounds: { x: 320, y: 140, width: 1280, height: 800 },
      isMaximized: false,
      displayId: '1',
    });
  });
});
