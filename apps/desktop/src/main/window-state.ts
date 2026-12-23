import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeJsonAtomically } from './atomic-json.js';
import {
  windowStateSchema,
  type WindowBounds,
  type WindowState,
} from '../shared/ipc.js';
import { layoutLimits } from '../shared/layout.js';

export interface WindowDisplay {
  id: number;
  workArea: WindowBounds;
}

export const defaultWindowSize = layoutLimits.window.default;
export const minimumWindowSize = layoutLimits.window.minimum;

export function restoreWindowState(
  savedState: WindowState | null,
  displays: readonly WindowDisplay[],
  primaryDisplayId: number,
): WindowState {
  const primaryDisplay =
    displays.find((display) => display.id === primaryDisplayId) ?? displays[0];
  if (!primaryDisplay) {
    throw new Error('No available display to restore the application window.');
  }

  const savedDisplay = savedState
    ? displays.find((display) => display.id.toString() === savedState.displayId)
    : undefined;
  if (!savedState || !savedDisplay) {
    return createDefaultState(primaryDisplay);
  }

  const area = savedDisplay.workArea;
  const width = clamp(
    savedState.bounds.width,
    Math.min(minimumWindowSize.width, area.width),
    area.width,
  );
  const height = clamp(
    savedState.bounds.height,
    Math.min(minimumWindowSize.height, area.height),
    area.height,
  );

  return {
    bounds: {
      x: clamp(savedState.bounds.x, area.x, area.x + area.width - width),
      y: clamp(savedState.bounds.y, area.y, area.y + area.height - height),
      width,
      height,
    },
    isMaximized: savedState.isMaximized,
    displayId: savedDisplay.id.toString(),
  };
}

export class WindowStateStore {
  private readonly filePath: string;

  constructor(userDataPath: string) {
    this.filePath = join(userDataPath, 'window-state.json');
  }

  read(): WindowState | null {
    let value: string;
    try {
      value = readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) {
        return null;
      }
      throw error;
    }

    try {
      const parsed = JSON.parse(value) as unknown;
      const result = windowStateSchema.safeParse(parsed);
      return result.success ? result.data : null;
    } catch (error) {
      if (error instanceof SyntaxError) {
        return null;
      }
      throw error;
    }
  }

  write(state: WindowState): void {
    writeJsonAtomically(this.filePath, windowStateSchema.parse(state));
  }
}

function createDefaultState(display: WindowDisplay): WindowState {
  const width = Math.min(defaultWindowSize.width, display.workArea.width);
  const height = Math.min(defaultWindowSize.height, display.workArea.height);
  return {
    bounds: {
      x: Math.round(display.workArea.x + (display.workArea.width - width) / 2),
      y: Math.round(
        display.workArea.y + (display.workArea.height - height) / 2,
      ),
      width,
      height,
    },
    isMaximized: false,
    displayId: display.id.toString(),
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
