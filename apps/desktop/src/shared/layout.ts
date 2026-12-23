import { tokens } from '@chernovik/tokens/tokens';

export const layoutLimits = {
  navigation: { min: 200, default: 240, max: 360 },
  list: { min: 280, default: 340, max: 520 },
  editorMin: 400,
  window: {
    default: { width: 1280, height: 800 },
    minimum: { width: 960, height: 600 },
  },
  splitterWidth: tokens.space['space-2'],
  splitterLineWidth: tokens.stroke.hairline,
} as const;

export interface LayoutSettings {
  navigationWidth: number;
  listWidth: number;
  navigationVisible: boolean;
  listVisible: boolean;
}

export interface LayoutGeometry {
  navigationVisible: boolean;
  listVisible: boolean;
  navigationWidth: number;
  listWidth: number;
  navigationSplitterVisible: boolean;
  listSplitterVisible: boolean;
}

export const defaultLayout: LayoutSettings = {
  navigationWidth: layoutLimits.navigation.default,
  listWidth: layoutLimits.list.default,
  navigationVisible: true,
  listVisible: true,
};

export function clampPanelWidth(
  panel: 'navigation' | 'list',
  width: number,
): number {
  const limits = layoutLimits[panel];
  return Math.round(Math.min(Math.max(width, limits.min), limits.max));
}

export function clampLayoutSettings(layout: LayoutSettings): LayoutSettings {
  return {
    navigationWidth: clampPanelWidth('navigation', layout.navigationWidth),
    listWidth: clampPanelWidth('list', layout.listWidth),
    navigationVisible: layout.navigationVisible,
    listVisible: layout.listVisible,
  };
}

export function resizePanel(
  layout: LayoutSettings,
  panel: 'navigation' | 'list',
  width: number,
): LayoutSettings {
  const clampedWidth = clampPanelWidth(panel, width);
  return panel === 'navigation'
    ? { ...layout, navigationWidth: clampedWidth }
    : { ...layout, listWidth: clampedWidth };
}

export function resetPanelWidth(
  layout: LayoutSettings,
  panel: 'navigation' | 'list',
): LayoutSettings {
  return resizePanel(layout, panel, layoutLimits[panel].default);
}

export function getLayoutGeometry(
  layout: LayoutSettings,
  viewportWidth: number,
): LayoutGeometry {
  const width = Math.max(0, Math.floor(viewportWidth));
  let navigationVisible = layout.navigationVisible;
  const listVisible = layout.listVisible;

  if (
    navigationVisible &&
    width < minimumWidth(navigationVisible, listVisible)
  ) {
    navigationVisible = false;
  }

  const splitterCount = Number(navigationVisible) + Number(listVisible);
  const availablePanelWidth =
    width - layoutLimits.editorMin - splitterCount * layoutLimits.splitterWidth;

  let navigationWidth = navigationVisible
    ? clampPanelWidth('navigation', layout.navigationWidth)
    : 0;
  let listWidth = listVisible ? clampPanelWidth('list', layout.listWidth) : 0;

  if (navigationVisible && listVisible) {
    let shortage = Math.max(
      0,
      navigationWidth + listWidth - availablePanelWidth,
    );
    const navigationReduction = Math.min(
      shortage,
      navigationWidth - layoutLimits.navigation.min,
    );
    navigationWidth -= navigationReduction;
    shortage -= navigationReduction;

    const listReduction = Math.min(shortage, listWidth - layoutLimits.list.min);
    listWidth -= listReduction;
    shortage -= listReduction;

    if (shortage > 0) {
      navigationVisible = false;
      navigationWidth = 0;
      listWidth = fitWidth('list', layout.listWidth, width);
    }
  } else if (navigationVisible) {
    navigationWidth = fitWidth('navigation', layout.navigationWidth, width);
    if (navigationWidth === 0) {
      navigationVisible = false;
    }
  } else if (listVisible) {
    listWidth = fitWidth('list', layout.listWidth, width);
  }

  return {
    navigationVisible,
    listVisible,
    navigationWidth,
    listWidth,
    navigationSplitterVisible: navigationVisible,
    listSplitterVisible: listVisible,
  };
}

function minimumWidth(
  navigationVisible: boolean,
  listVisible: boolean,
): number {
  const panelMinimums =
    (navigationVisible ? layoutLimits.navigation.min : 0) +
    (listVisible ? layoutLimits.list.min : 0);
  const splitterCount = Number(navigationVisible) + Number(listVisible);
  return (
    panelMinimums +
    layoutLimits.editorMin +
    splitterCount * layoutLimits.splitterWidth
  );
}

function fitWidth(
  panel: 'navigation' | 'list',
  requested: number,
  width: number,
): number {
  const limits = layoutLimits[panel];
  const available = width - layoutLimits.editorMin - layoutLimits.splitterWidth;
  if (available < limits.min) {
    return 0;
  }
  return Math.min(clampPanelWidth(panel, requested), available);
}
