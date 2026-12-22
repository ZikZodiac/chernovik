import { useState } from 'react';
import { Plus, Search, Star } from 'lucide-react';

import { strings } from '../../shared/strings.js';
import {
  Button,
  Chip,
  Dialog,
  IconButton,
  Input,
  ListItem,
  Menu,
  Popover,
  Tooltip,
  useToast,
} from './kit/index.js';

export function ComponentCatalog() {
  const [input, setInput] = useState('');
  const [selectedChip, setSelectedChip] = useState(false);
  const [selectedListItem, setSelectedListItem] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );
  const { showToast } = useToast();

  const setCatalogTheme = (nextTheme: 'light' | 'dark'): void => {
    document.documentElement.dataset.theme = nextTheme;
    setTheme(nextTheme);
  };

  return (
    <main
      aria-label={strings.catalogTitle}
      className="component-catalog"
      data-testid="component-catalog"
    >
      <header className="catalog-header">
        <div>
          <h1>{strings.catalogTitle}</h1>
          <p>{strings.catalogDescription}</p>
        </div>
        <div className="catalog-actions">
          <Button
            onClick={() => setCatalogTheme('light')}
            variant={theme === 'light' ? 'primary' : 'secondary'}
          >
            {strings.catalogThemeLight}
          </Button>
          <Button
            onClick={() => setCatalogTheme('dark')}
            variant={theme === 'dark' ? 'primary' : 'secondary'}
          >
            {strings.catalogThemeDark}
          </Button>
          <a
            className="kit-button kit-button--secondary kit-button--md"
            href="/"
          >
            {strings.catalogBack}
          </a>
        </div>
      </header>

      <div className="catalog-grid">
        <section aria-labelledby="catalog-buttons">
          <h2 id="catalog-buttons">{strings.catalogButtons}</h2>
          <div className="catalog-component-row">
            <Button>{strings.catalogPrimaryAction}</Button>
            <Button size="sm" variant="secondary">
              {strings.catalogSmallAction}
            </Button>
            <Button variant="secondary">
              {strings.catalogSecondaryAction}
            </Button>
            <Button variant="ghost">{strings.catalogGhostAction}</Button>
            <Button variant="danger">{strings.catalogDangerAction}</Button>
            <Button loading>{strings.catalogLoadingAction}</Button>
            <Button disabled>{strings.catalogDisabledAction}</Button>
          </div>
        </section>

        <section aria-labelledby="catalog-icon-buttons">
          <h2 id="catalog-icon-buttons">{strings.catalogIconButtons}</h2>
          <div className="catalog-component-row">
            <Tooltip label={strings.catalogTooltipText}>
              <button
                className="kit-button kit-button--secondary"
                type="button"
              >
                {strings.catalogTooltipTrigger}
              </button>
            </Tooltip>
            <IconButton icon={Plus} label={strings.catalogIconAction} />
            <IconButton icon={Star} label={strings.catalogChipSelected} />
          </div>
        </section>

        <section aria-labelledby="catalog-inputs">
          <h2 id="catalog-inputs">{strings.catalogInputs}</h2>
          <div className="catalog-component-row catalog-inputs">
            <Input
              aria-label={strings.catalogInputLabel}
              icon={Search}
              onChange={(event) => setInput(event.currentTarget.value)}
              onClear={() => setInput('')}
              placeholder={strings.catalogInputPlaceholder}
              value={input}
            />
            <Input
              aria-label={strings.catalogInputLabel}
              errorMessage={strings.catalogInputError}
              icon={Search}
              placeholder={strings.catalogInputPlaceholder}
            />
          </div>
        </section>

        <section aria-labelledby="catalog-overlays">
          <h2 id="catalog-overlays">{strings.catalogOverlays}</h2>
          <div className="catalog-component-row">
            <Menu
              label={strings.catalogMenuLabel}
              items={[
                { id: 'open', label: strings.catalogMenuOpen },
                {
                  id: 'favorite',
                  label: strings.catalogMenuChecked,
                  checked: true,
                },
                { id: 'separator', separator: true },
                {
                  id: 'disabled',
                  label: strings.catalogMenuDisabled,
                  disabled: true,
                },
              ]}
              onSelect={() => showToast(strings.catalogNotification)}
            />
            <Popover
              label={strings.catalogPopoverLabel}
              triggerLabel={strings.catalogPopoverTrigger}
            >
              <p>{strings.catalogPopoverContent}</p>
            </Popover>
            <Dialog
              cancelLabel={strings.catalogCancel}
              confirmLabel={strings.catalogConfirm}
              description={strings.catalogDialogDescription}
              onConfirm={() => showToast(strings.catalogConfirmed)}
              title={strings.catalogDialogTitle}
              triggerLabel={strings.catalogDialogTrigger}
            />
          </div>
        </section>

        <section aria-labelledby="catalog-chips">
          <h2 id="catalog-chips">{strings.catalogChips}</h2>
          <div className="catalog-component-row">
            <Chip label={strings.catalogChip} />
            <Chip
              label={strings.catalogChipSelected}
              onSelectedChange={setSelectedChip}
              selected={selectedChip}
            />
            <Chip
              label={strings.catalogChip}
              onRemove={() =>
                showToast(strings.removeChip(strings.catalogChip))
              }
            />
          </div>
        </section>

        <section aria-labelledby="catalog-list-items">
          <h2 id="catalog-list-items">{strings.catalogListItems}</h2>
          <div
            aria-label={strings.catalogListItems}
            className="catalog-list"
            role="list"
          >
            <div role="listitem">
              <ListItem
                description={strings.catalogItemDescription}
                onSelect={() => setSelectedListItem(false)}
                secondaryText={strings.catalogItemSecondary}
                title={strings.catalogPinnedTitle}
              />
            </div>
            <div role="listitem">
              <ListItem
                description={strings.catalogItemDescription}
                onSelect={() => setSelectedListItem(true)}
                pinned
                secondaryText={strings.catalogItemSecondary}
                selected={selectedListItem}
                title={strings.catalogPinnedTitle}
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="catalog-feedback">
          <h2 id="catalog-feedback">{strings.catalogFeedback}</h2>
          <div className="catalog-component-row">
            <Button
              onClick={() => showToast(strings.catalogNotification)}
              variant="secondary"
            >
              {strings.catalogNotification}
            </Button>
            <Button
              onClick={() =>
                showToast(strings.catalogErrorNotification, 'alert')
              }
              variant="danger"
            >
              {strings.catalogErrorNotification}
            </Button>
          </div>
        </section>
      </div>
    </main>
  );
}
