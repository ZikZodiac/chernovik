// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResizeSeparator } from '../src/renderer/ui/ResizeSeparator.js';
import { layoutLimits } from '../src/shared/layout.js';

afterEach(cleanup);

describe('ResizeSeparator', () => {
  it('exposes separator semantics and commits keyboard resizing on keyup', async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();

    function Harness() {
      const [width, setWidth] = useState(layoutLimits.navigation.default);
      return (
        <ResizeSeparator
          panel="navigation"
          value={width}
          label="Изменить ширину панели навигации"
          visible
          onResize={setWidth}
          onCommit={onCommit}
          onReset={() => setWidth(layoutLimits.navigation.default)}
          onResizeStart={vi.fn()}
          onResizeEnd={vi.fn()}
        />
      );
    }

    render(<Harness />);
    const separator = screen.getByRole('separator', {
      name: 'Изменить ширину панели навигации',
    });
    expect(separator.getAttribute('aria-orientation')).toBe('vertical');
    expect(separator.getAttribute('aria-valuenow')).toBe('236');
    expect(separator.getAttribute('aria-valuemin')).toBe('220');
    expect(separator.getAttribute('aria-valuemax')).toBe('250');

    await user.tab();
    expect(document.activeElement).toBe(separator);
    await user.keyboard('{ArrowLeft}');
    expect(onCommit).toHaveBeenLastCalledWith(228);
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(onCommit).toHaveBeenLastCalledWith(250);
    await user.keyboard('{Home}');
    expect(onCommit).toHaveBeenLastCalledWith(220);
    await user.keyboard('{End}');
    expect(onCommit).toHaveBeenLastCalledWith(250);
    expect(onCommit).toHaveBeenCalledTimes(4);
  });

  it('resets to the default width with Enter and a double click', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    const onResize = vi.fn();

    render(
      <ResizeSeparator
        panel="list"
        value={320}
        label="Изменить ширину списка заметок"
        visible
        onResize={onResize}
        onCommit={vi.fn()}
        onReset={onReset}
        onResizeStart={vi.fn()}
        onResizeEnd={vi.fn()}
      />,
    );
    const separator = screen.getByRole('separator', {
      name: 'Изменить ширину списка заметок',
    });

    await user.tab();
    expect(document.activeElement).toBe(separator);
    await user.keyboard('{Enter}');
    expect(onResize).toHaveBeenLastCalledWith(layoutLimits.list.default);
    expect(onReset).toHaveBeenCalledTimes(1);

    await user.dblClick(separator);
    expect(onResize).toHaveBeenLastCalledWith(layoutLimits.list.default);
    expect(onReset).toHaveBeenCalledTimes(2);
  });
});
