import type { AppInfo } from './ipc.js';

export const strings = {
  appTitle: 'Черновик',
  shellDescription: 'Локальное пространство для заметок',
  appVersionLabel: 'Версии приложения',
  formatAppVersion(info: AppInfo): string {
    return `Приложение ${info.version} · Electron ${info.electron} · Chromium ${info.chromium} · ${info.platform}`;
  },
  themeLabel: 'Тема',
  themeSystem: 'Системная',
  themeLight: 'Светлая',
  themeDark: 'Тёмная',
  appInfoLoading: 'Загрузка версии…',
  appInfoUnavailable: 'Не удалось получить сведения о приложении.',
  themeUnavailable: 'Не удалось сохранить тему.',
  windowStateUnavailable: 'Состояние окна ещё не сохранено.',
  ipcUntrustedOrigin: 'Запрос отклонён из-за недоверенного источника.',
  ipcInvalidRequest: 'Запрос содержит неверные данные.',
  ipcInvalidResponse: 'Получен неверный ответ приложения.',
  ipcInternalError: 'Не удалось выполнить запрос.',
  menuFile: 'Файл',
  menuEdit: 'Правка',
  menuView: 'Вид',
  menuWindow: 'Окно',
  menuHelp: 'Справка',
} as const;
