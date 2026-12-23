import { describe, expect, it } from 'vitest';

import {
  clampLayoutSettings,
  defaultLayout,
  getLayoutGeometry,
  layoutLimits,
  resetPanelWidth,
  resizePanel,
} from '../src/shared/layout.js';

describe('layout geometry', () => {
  it('uses the wider navigation and list ranges with an independent hit area', () => {
    expect(layoutLimits.navigation).toEqual({
      min: 200,
      default: 240,
      max: 360,
    });
    expect(layoutLimits.list).toEqual({ min: 280, default: 340, max: 520 });
    expect(layoutLimits.splitterWidth).toBe(8);
    expect(layoutLimits.splitterLineWidth).toBe(1);
  });

  it('clamps widths and resets each panel to its default', () => {
    const clamped = clampLayoutSettings({
      ...defaultLayout,
      navigationWidth: 1,
      listWidth: 999,
    });

    expect(clamped).toMatchObject({
      navigationWidth: layoutLimits.navigation.min,
      listWidth: layoutLimits.list.max,
    });
    expect(
      resetPanelWidth(
        resizePanel(clamped, 'navigation', layoutLimits.navigation.max),
        'navigation',
      ).navigationWidth,
    ).toBe(layoutLimits.navigation.default);
    expect(
      resetPanelWidth(
        resizePanel(clamped, 'list', layoutLimits.list.min),
        'list',
      ).listWidth,
    ).toBe(layoutLimits.list.default);
    expect(
      clampLayoutSettings({
        ...defaultLayout,
        navigationWidth: 180,
        listWidth: 600,
      }),
    ).toMatchObject({ navigationWidth: 200, listWidth: 520 });
  });

  it('reduces both visible panels to minimums before hiding navigation', () => {
    const minimumWidth =
      layoutLimits.navigation.min +
      layoutLimits.list.min +
      layoutLimits.editorMin +
      2 * layoutLimits.splitterWidth;
    const minimumGeometry = getLayoutGeometry(defaultLayout, minimumWidth);
    expect(minimumGeometry).toMatchObject({
      navigationVisible: true,
      listVisible: true,
      navigationWidth: layoutLimits.navigation.min,
      listWidth: layoutLimits.list.min,
    });
    expect(
      minimumWidth -
        minimumGeometry.navigationWidth -
        minimumGeometry.listWidth -
        2 * layoutLimits.splitterWidth,
    ).toBe(layoutLimits.editorMin);

    const narrowGeometry = getLayoutGeometry(defaultLayout, minimumWidth - 1);
    expect(narrowGeometry).toMatchObject({
      navigationVisible: false,
      listVisible: true,
      navigationWidth: 0,
      listWidth: defaultLayout.listWidth,
    });
  });

  it('preserves each panel visibility independently', () => {
    expect(
      getLayoutGeometry({ ...defaultLayout, navigationVisible: false }, 960),
    ).toMatchObject({ navigationVisible: false, listVisible: true });
    expect(
      getLayoutGeometry({ ...defaultLayout, listVisible: false }, 960),
    ).toMatchObject({ navigationVisible: true, listVisible: false });
    expect(
      getLayoutGeometry(
        { ...defaultLayout, navigationVisible: false, listVisible: false },
        960,
      ),
    ).toMatchObject({
      navigationVisible: false,
      listVisible: false,
      navigationWidth: 0,
      listWidth: 0,
    });
  });
});
