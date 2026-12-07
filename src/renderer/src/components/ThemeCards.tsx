import { useRef, type JSX, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { useSettingValue, writeSettingValue } from '@renderer/state/appearance';
import { SettingsSection } from './ui/settings-layout';

type Theme = 'dark' | 'light' | 'system';

const THEMES: readonly { readonly id: Theme; readonly label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' },
];

/** A small drawing of the window in one theme, painted with that theme's real tokens. */
function Mini({ theme }: { readonly theme: 'dark' | 'light' }): JSX.Element {
  return (
    <span className="theme-mini" data-theme={theme}>
      <span className="theme-mini-side">
        <i style={{ width: '70%' }} />
        <i style={{ width: '55%' }} />
        <i style={{ width: '62%' }} />
      </span>
      <span className="theme-mini-main">
        <i />
        <b />
      </span>
    </span>
  );
}

/**
 * Appearance's first row: three cards, Dark the default, one press to switch. A radio group, so the
 * arrow keys move the choice the way they do in macOS's own Appearance pane.
 */
export function ThemeCards(): JSX.Element {
  const stored = useSettingValue('appearance.theme');
  const current: Theme = stored === 'light' || stored === 'system' ? stored : stored === 'dark' ? 'dark' : 'system';
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const choose = (theme: Theme): void => writeSettingValue('appearance.theme', theme);
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = THEMES.findIndex((one) => one.id === current);
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = THEMES[(index + step + THEMES.length) % THEMES.length]!;
    choose(next.id);
    refs.current[THEMES.indexOf(next)]?.focus();
  };
  return (
    <SettingsSection id="settings-theme" title="Theme">
      <div className="theme-cards p-4" role="radiogroup" aria-label="Theme" onKeyDown={onKey} data-theme-cards={current}>
        {THEMES.map((one, index) => (
          <button
            key={one.id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={current === one.id}
            tabIndex={current === one.id ? 0 : -1}
            className="theme-card"
            data-theme-card={one.id}
            onClick={() => choose(one.id)}
          >
            <span className="theme-card-preview">
              {one.id === 'system' ? (
                <span className="theme-mini-split">
                  <Mini theme="dark" />
                  <Mini theme="light" />
                </span>
              ) : (
                <Mini theme={one.id} />
              )}
            </span>
            <span className="theme-card-label">
              {one.label}
              {current === one.id ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : null}
            </span>
          </button>
        ))}
      </div>
    </SettingsSection>
  );
}
