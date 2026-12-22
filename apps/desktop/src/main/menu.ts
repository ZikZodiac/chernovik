import { app, Menu, type MenuItemConstructorOptions } from 'electron';

import { strings } from '../shared/strings.js';
import { sendLayoutTogglePanel } from './ipc-handlers.js';

export function installApplicationMenu(development: boolean): void {
  const viewMenu: MenuItemConstructorOptions[] = [
    { role: 'reload' },
    { role: 'forceReload' },
    { type: 'separator' },
    ...(development ? [{ role: 'toggleDevTools' as const }] : []),
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' },
    { type: 'separator' },
    {
      id: 'view-navigation',
      label: strings.menuNavigation,
      accelerator: 'CmdOrCtrl+B',
      click: () => sendLayoutTogglePanel('navigation'),
    },
    {
      id: 'view-list',
      label: strings.menuNotesList,
      accelerator: 'CmdOrCtrl+Alt+B',
      click: () => sendLayoutTogglePanel('list'),
    },
  ];

  const template: MenuItemConstructorOptions[] = [
    {
      label: strings.menuFile,
      submenu: [{ role: 'close' }, { type: 'separator' }, { role: 'quit' }],
    },
    {
      label: strings.menuEdit,
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    { label: strings.menuView, submenu: viewMenu },
    {
      label: strings.menuWindow,
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }],
    },
    {
      label: strings.menuHelp,
      submenu: [{ role: 'about' }],
    },
  ];

  if (process.platform === 'darwin') {
    template.unshift({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
