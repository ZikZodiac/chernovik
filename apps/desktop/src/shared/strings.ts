import type { NavigationView } from './ipc.js';

const noteListTasksEmptyPrefix = 'Нет открытых задач. Добавьте в заметку ';
const noteListTasksEmptySyntax = '- [ ]';

export const strings = {
  appTitle: 'Черновик',
  shellDescription: 'Локальное пространство для заметок',
  themeLabel: 'Тема',
  themeSystem: 'Системная',
  themeLight: 'Светлая',
  themeDark: 'Тёмная',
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
  tagInvalidName: 'Имя тега не соответствует допустимому формату.',
  tagCycle: 'Нельзя переместить тег внутрь самого себя или его потомка.',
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
  navigationTagActions(key: string): string {
    return `Действия с тегом ${key}`;
  },
  tagRename: 'Переименовать…',
  tagMove: 'Переместить в…',
  tagColor: 'Цвет',
  tagDelete: 'Удалить…',
  tagPalette: {
    red: 'Красный',
    orange: 'Оранжевый',
    yellow: 'Жёлтый',
    green: 'Зелёный',
    blue: 'Синий',
    purple: 'Фиолетовый',
    pink: 'Розовый',
    teal: 'Бирюзовый',
  },
  tagNoColor: 'Без цвета',
  tagNameLabel: 'Имя тега',
  tagParentLabel: 'Новый родитель',
  tagParentPath(path: string): string {
    return path ? `Родитель: ${path}` : 'Тег будет находиться в корне.';
  },
  tagRoot: 'Корень',
  tagMoveDescription(name: string): string {
    return `Выберите новое расположение для «${name}».`;
  },
  tagDeleteTitle: 'Удалить тег?',
  tagDeleteDescription(
    name: string,
    notes: number,
    descendants: number,
  ): string {
    return `Тег «${name}» будет убран из текста ${formatCount(notes)} ${formatNoteNoun(notes)} (вместе с ${formatCount(descendants)} ${formatTagNoun(descendants)}). Сами заметки не удаляются.`;
  },
  tagMergeTitle: 'Объединить теги?',
  tagMergeDescription(name: string, count: number): string {
    return `Тег «${name}» уже существует. Заметки будут объединены. Затронуто ${formatCount(count)} ${formatNoteNoun(count)}.`;
  },
  tagMerge: 'Объединить',
  tagAssignTitle: 'Добавить тег…',
  tagAssign: 'Добавить тег',
  tagExistingList: 'Существующие теги',
  tagOperationApplying: 'Применяем изменения…',
  tagPreviewError: 'Не удалось подготовить операцию с тегом.',
  tagOperationError: 'Не удалось выполнить операцию с тегом.',
  tagFlushError: 'Не удалось сохранить заметку. Операция с тегом не выполнена.',
  tagAlreadyAssigned: 'Тег уже есть в заметке',
  tagAssignSkipped: 'Не удалось добавить тег в эту заметку',
  tagRenamed(count: number): string {
    return `Тег переименован. Затронуто ${formatCount(count)} ${formatNoteNoun(count)}.`;
  },
  tagMoved(count: number): string {
    return `Тег перемещён. Затронуто ${formatCount(count)} ${formatNoteNoun(count)}.`;
  },
  tagDeleted(count: number): string {
    return `Тег удалён. Затронуто ${formatCount(count)} ${formatNoteNoun(count)}.`;
  },
  tagAssigned(count: number): string {
    return `Тег добавлен. Затронуто ${formatCount(count)} ${formatNoteNoun(count)}.`;
  },
  tagColorChanged: 'Цвет тега изменён.',
  navigationUpdated: 'Обновляется',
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
  notesListPanelLabel: 'Список заметок',
  noteListSort: 'Сортировка',
  noteListSortUpdated: 'Изменение',
  noteListSortCreated: 'Создание',
  noteListSortTitle: 'Название',
  noteListUntitled: 'Без названия',
  noteTitlePlaceholder: 'Название заметки',
  noteListLoading: 'Загрузка заметок…',
  noteTitleMetadataUpdating: 'Обновляем названия заметок…',
  noteTitleMetadataError:
    'Не удалось обновить названия заметок. Перезапустите приложение, чтобы повторить.',
  noteListRetry: 'Повторить',
  noteListError: 'Не удалось загрузить список заметок.',
  noteListPending: 'Список ещё уточняется',
  noteTags: 'Теги заметки',
  noteListEmpty(view: NavigationView): string {
    if (typeof view !== 'string') {
      return 'В этом теге нет заметок';
    }
    switch (view) {
      case 'all':
        return 'Здесь пока нет заметок';
      case 'untagged':
        return 'Все заметки уже с тегами';
      case 'tasks':
        return `${noteListTasksEmptyPrefix}${noteListTasksEmptySyntax}`;
      case 'today':
        return 'Сегодня заметок не было';
      case 'pinned':
        return 'Закреплённых заметок нет';
      case 'archive':
        return 'Архив пуст';
      case 'trash':
        return 'Корзина пуста';
    }
  },
  noteListTasksEmptyPrefix,
  noteListTasksEmptySyntax,
  noteListDateYesterday: 'Вчера',
  noteListActions(title: string): string {
    return `Действия с заметкой ${title}`;
  },
  notePin: 'Закрепить',
  noteUnpin: 'Открепить',
  noteFavorite: 'В избранное',
  noteUnfavorite: 'Убрать из избранного',
  noteArchive: 'В архив',
  noteUnarchive: 'Вернуть из архива',
  noteTrash: 'В корзину',
  noteRestore: 'Восстановить',
  noteDeleteForever: 'Удалить навсегда',
  noteDeleteForeverTitle: 'Удалить заметку навсегда?',
  noteDeleteForeverDescription: 'Это действие необратимо.',
  noteMovedToTrash: 'Заметка в корзине',
  noteRestored: 'Заметка восстановлена',
  noteDeletedForever: 'Заметка удалена навсегда',
  noteActionError: 'Не удалось выполнить действие с заметкой.',
  undo: 'Отменить',
  listViewLoadError: 'Не удалось загрузить сортировку списка.',
  listViewSaveError: 'Не удалось сохранить сортировку списка.',
  emptyExcerpt: 'Нет фрагмента',
  noteListShortcutHint: 'Откройте меню действий сочетанием Shift+F10.',
  newNoteShortcutHint(isMac: boolean): string {
    return `Создать заметку · ${isMac ? 'Cmd' : 'Ctrl'}+N`;
  },
  searchLoading: 'Поиск…',
  searchError: 'Не удалось выполнить поиск',
  searchLibraryPlaceholder: 'Поиск по всей библиотеке',
  searchInPlaceholder(label: string): string {
    return `Поиск в «${label}»`;
  },
  searchCount(count: number): string {
    return `Найдено: ${count}`;
  },
  searchLimitReached: 'Показаны первые 200 результатов — уточните запрос',
  searchNoResults(query: string): string {
    const characters = Array.from(query);
    const shortened =
      characters.length > 80 ? `${characters.slice(0, 80).join('')}…` : query;
    return `Ничего не найдено по запросу «${shortened}»`;
  },
  searchNoResultsHint: 'Искать по всей библиотеке — Ctrl+Shift+F',
  editorPanelLabel: 'Редактор',
  editorPlaceholder: 'Выберите заметку или начните писать…',
  editorEmptyState: 'Выберите заметку или создайте новую',
  noteSaveErrorShort: 'Ошибка сохранения',
  noteSaveErrorLabel(count: number, requiresAction: boolean): string {
    const action = requiresAction ? ', требуется действие' : '';
    return `Ошибка сохранения. Несохранённых обновлений: ${count}${action}`;
  },
  noteSaveErrorTooltip(requiresAction: boolean): string {
    const action = requiresAction ? ' Требуется действие.' : '';
    return `Изменения хранятся в памяти и будут сохранены, как только это получится. Не закрывайте приложение.${action}`;
  },
  noteSaveRetry: 'Повторить',
  noteSaved: 'Сохранено',
  noteSaving: 'Сохранение…',
  noteSwitchUnsavedTitle: 'Не сохранённые изменения будут потеряны. Перейти?',
  noteSwitchUnsavedDescription:
    'Изменения хранятся только в памяти. Если перейти к другой заметке, они будут потеряны.',
  noteSwitchStay: 'Остаться',
  noteSwitchDiscard: 'Перейти без сохранения',
  closeSaveFailedTitle: 'Не удалось сохранить изменения в заметке',
  closeSaveFailedDescription:
    'Изменения хранятся только в памяти. Если закрыть приложение сейчас, они будут потеряны.',
  closeStay: 'Остаться',
  closeWithoutSaving: 'Закрыть без сохранения',
  closeBusyTitle: 'Приложение сохраняет изменения дольше обычного',
  closeBusyDescription:
    'Можно подождать ещё или закрыть приложение без сохранения.',
  closeWait: 'Подождать',
  rendererCrashedTitle: 'Окно приложения аварийно завершилось',
  rendererCrashedDescription:
    'Сохранённые в базе данные не изменены. Перезагрузите окно или выйдите из приложения.',
  rendererUnresponsiveTitle: 'Окно приложения не отвечает',
  rendererUnresponsiveDescription: 'Можно подождать или выйти из приложения.',
  rendererReload: 'Перезагрузить окно',
  rendererExit: 'Выйти',
  noteCreateError: 'Не удалось создать заметку.',
  noteOpenError: 'Не удалось открыть заметку.',
  editorLoading: 'Загрузка заметки…',
  noteInTrash: 'Заметка в корзине',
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
  closeSearch: 'Закрыть поиск',
  removeChip(label: string): string {
    return `Удалить ${label}`;
  },
  pinnedNote: 'Заметка закреплена',
  dismissNotification: 'Закрыть уведомление',
  notifications: 'Уведомления',
  catalogTitle: 'Каталог компонентов',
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

function formatTagNoun(count: number): string {
  const plural = new Intl.PluralRules('ru').select(count);
  if (plural === 'one') {
    return 'вложенный тег';
  }
  if (plural === 'few') {
    return 'вложенных тега';
  }
  return 'вложенных тегов';
}
