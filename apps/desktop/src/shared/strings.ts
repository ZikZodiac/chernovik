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
  layoutUnavailable: 'Не удалось сохранить раскладку.',
  windowStateUnavailable: 'Состояние окна ещё не сохранено.',
  ipcUntrustedOrigin: 'Запрос отклонён из-за недоверенного источника.',
  ipcInvalidRequest: 'Запрос содержит неверные данные.',
  ipcInvalidResponse: 'Получен неверный ответ приложения.',
  ipcInternalError: 'Не удалось выполнить запрос.',
  databaseSchemaTooNew:
    'База данных создана более новой версией приложения и не была изменена.',
  storageUnavailable: 'Хранилище заметок временно недоступно.',
  storageError: 'Не удалось выполнить операцию с хранилищем заметок.',
  noteNotFound: 'Заметка не найдена.',
  noteNotTrashed: 'Окончательно удалить можно только заметку из корзины.',
  menuFile: 'Файл',
  menuEdit: 'Правка',
  menuView: 'Вид',
  menuWindow: 'Окно',
  menuHelp: 'Справка',
  menuNavigation: 'Навигация',
  menuNotesList: 'Список заметок',
  appShellLabel: 'Рабочее пространство заметок',
  navigationPanelLabel: 'Навигация',
  navigationPlaceholder: 'Разделы и теги появятся здесь.',
  navigationNotesGroup: 'Заметки',
  navigationAllNotes: 'Все заметки',
  navigationUntagged: 'Без тегов',
  navigationTasks: 'Задачи',
  navigationToday: 'Сегодня',
  navigationPinned: 'Закреплённые',
  navigationArchive: 'Архив',
  navigationTrash: 'Корзина',
  navigationTags: 'Теги',
  navigationEmptyTags: 'Теги появятся, когда вы добавите #тег в заметку',
  navigationRefreshError: 'Не удалось обновить навигацию.',
  navigationSaveError: 'Не удалось сохранить состояние навигации.',
  navigationToggleGroup: 'Свернуть или развернуть раздел «Заметки»',
  navigationExpandTag(key: string): string {
    return `Развернуть тег ${key}`;
  },
  navigationCollapseTag(key: string): string {
    return `Свернуть тег ${key}`;
  },
  navigationUpdated: 'Обновляется',
  navigationPlaceholderTitle: 'Заголовок выбранного пункта',
  navigationCount(count: number): string {
    return `${formatCount(count)} ${formatNoteNoun(count)}`;
  },
  navigationItemLabel(
    label: string,
    count: number | undefined,
    selected: boolean,
  ): string {
    const countLabel =
      count === undefined
        ? ''
        : `, ${formatCount(count)} ${formatNoteNoun(count)}`;
    return `${label}${countLabel}${selected ? ', выбрано' : ''}`;
  },
  notesListPlaceholderTitle: 'Выбранный пункт',
  notesListPanelLabel: 'Список заметок',
  notesListPlaceholder: 'Список заметок появится на следующем этапе.',
  editorPanelLabel: 'Редактор',
  editorPlaceholder: 'Выберите заметку или начните писать…',
  searchPlaceholder: 'Поиск по заметкам',
  searchLabel: 'Поиск',
  showNavigation: 'Показать панель навигации',
  hideNavigation: 'Скрыть панель навигации',
  showNotesList: 'Показать список заметок',
  hideNotesList: 'Скрыть список заметок',
  newNote: 'Новая заметка',
  settings: 'Настройки',
  nextStageNotice: 'Появится на следующем этапе',
  toggleNavigationSeparator: 'Изменить ширину панели навигации',
  toggleListSeparator: 'Изменить ширину списка заметок',
  editorTextLabel: 'Текст заметки',
  skipToContent: 'Перейти к содержимому',
  clearInput: 'Очистить поле',
  removeChip(label: string): string {
    return `Удалить ${label}`;
  },
  pinnedNote: 'Заметка закреплена',
  dismissNotification: 'Закрыть уведомление',
  notifications: 'Уведомления',
  catalogTitle: 'Каталог компонентов',
  openComponentCatalog: 'Каталог компонентов',
  catalogDescription:
    'Проверка компонентов интерфейса в светлой и тёмной темах.',
  catalogBack: 'К рабочему пространству',
  catalogThemeLight: 'Показать светлую тему',
  catalogThemeDark: 'Показать тёмную тему',
  catalogButtons: 'Кнопки',
  catalogIconButtons: 'Кнопки с иконкой',
  catalogInputs: 'Поля ввода',
  catalogOverlays: 'Подсказки и всплывающие окна',
  catalogChips: 'Метки',
  catalogListItems: 'Элементы списка',
  catalogFeedback: 'Уведомления',
  catalogPrimaryAction: 'Основное действие',
  catalogSmallAction: 'Маленькая кнопка',
  catalogSecondaryAction: 'Вторичное действие',
  catalogGhostAction: 'Прозрачное действие',
  catalogDangerAction: 'Опасное действие',
  catalogLoadingAction: 'Загрузка',
  catalogDisabledAction: 'Недоступно',
  catalogIconAction: 'Создать заметку',
  catalogInputLabel: 'Название заметки',
  catalogInputPlaceholder: 'Введите название',
  catalogInputError: 'Название не может быть пустым.',
  catalogTooltipTrigger: 'Наведите указатель или установите фокус',
  catalogTooltipText: 'Подсказка появляется с задержкой при наведении.',
  catalogMenuLabel: 'Действия',
  catalogMenuOpen: 'Открыть',
  catalogMenuChecked: 'Показывать в избранном',
  catalogMenuDisabled: 'Недоступное действие',
  catalogPopoverTrigger: 'Открыть сведения',
  catalogPopoverLabel: 'Сведения',
  catalogPopoverContent: 'Это всплывающая панель с дополнительной информацией.',
  catalogDialogTrigger: 'Показать подтверждение',
  catalogDialogTitle: 'Подтвердить действие?',
  catalogDialogDescription: 'Это демонстрационный диалог подтверждения.',
  catalogCancel: 'Отмена',
  catalogConfirm: 'Подтвердить',
  catalogChip: 'Работа',
  catalogChipSelected: 'Идеи',
  catalogPinnedTitle: 'План проекта',
  catalogItemDescription:
    'Короткое описание заметки отображается не более чем в двух строках.',
  catalogItemSecondary: 'Изменено сегодня',
  catalogNotification: 'Изменения сохранены.',
  catalogErrorNotification: 'Не удалось сохранить изменения.',
  catalogConfirmed: 'Действие подтверждено.',
  catalogSectionDescription: 'Состояния и варианты компонента.',
  cancel: 'Отмена',
  confirm: 'Подтвердить',
} as const;

function formatCount(count: number): string {
  return count > 99_999
    ? '99 999+'
    : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(
        count,
      );
}

function formatNoteNoun(count: number): string {
  const plural = new Intl.PluralRules('ru').select(count);
  if (plural === 'one') {
    return 'заметка';
  }
  if (plural === 'few') {
    return 'заметки';
  }
  return 'заметок';
}
