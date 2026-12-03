import { useId, type JSX, type ReactNode } from 'react';
import { Icon } from './icons';

/**
 * The kit's surfaces: the regions, the overlays, and the one line that says what just happened.
 *
 * A surface is a frame and never a shadow: depth is the surface ladder and a hairline, which is why
 * every one of these sets a background from the ladder and a border from `--hairline` and none of
 * them sets a drop shadow.
 */

function stateAttr(state: string | undefined): { readonly 'data-kit-state'?: string } {
  return state === undefined ? {} : { 'data-kit-state': state };
}

export interface PanelProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
  readonly footer?: ReactNode;
  readonly collapsed?: boolean;
  readonly busy?: boolean;
  readonly state?: string;
}

export function Panel({ title, children, actions, footer, collapsed = false, busy = false, state }: PanelProps): JSX.Element {
  return (
    <section className="k-panel" aria-label={title} data-collapsed={collapsed ? 'true' : undefined} {...stateAttr(state)}>
      <header className="k-panel-head">
        <h2 className="k-panel-title">{title}</h2>
        {busy ? <span className="k-panel-busy">Working…</span> : null}
        {actions === undefined ? null : <div className="k-panel-actions">{actions}</div>}
      </header>
      {collapsed ? null : <div className="k-panel-body">{children}</div>}
      {footer === undefined || collapsed ? null : <footer className="k-panel-foot">{footer}</footer>}
    </section>
  );
}

export interface DockProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly edge?: 'right' | 'bottom';
  readonly state?: string;
}

export function Dock({ title, children, edge = 'right', state }: DockProps): JSX.Element {
  return (
    <aside className="k-dock" data-edge={edge} aria-label={title} {...stateAttr(state)}>
      <header className="k-dock-head">
        <span className="k-dock-title">{title}</span>
        <span className="k-dock-grip" aria-hidden="true" />
      </header>
      <div className="k-dock-body">{children}</div>
    </aside>
  );
}

export interface ToolbarProps {
  readonly label: string;
  readonly children: ReactNode;
  readonly disabled?: boolean;
  readonly state?: string;
}

export function Toolbar({ label, children, disabled = false, state }: ToolbarProps): JSX.Element {
  return (
    <div className="k-toolbar" role="toolbar" aria-label={label} aria-disabled={disabled ? true : undefined} {...stateAttr(state)}>
      {children}
    </div>
  );
}

export function ToolbarSeparator(): JSX.Element {
  return <span className="k-toolbar-sep" role="separator" aria-orientation="vertical" />;
}

export interface MenuItem {
  readonly label: string;
  readonly hint?: string;
  readonly state?: string;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly tone?: 'default' | 'danger';
  readonly separatorBefore?: boolean;
}

export interface MenuProps {
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly state?: string;
  /**
   * The line above the first item: what the list is showing, not what one row does. `Status` at the
   * left and `4/5` at the right is the same sentence as "four of five are on", and it belongs in the
   * menu rather than in whoever opened it — a count drawn outside the panel is a count nobody reads
   * beside the thing it counts. It is not a menuitem: it takes no focus and cannot be chosen.
   */
  readonly header?: string;
  /** The count at the header's right. Mono, because it lines up under the numbers it counts. */
  readonly headerMeta?: string;
}

export function Menu({ label, items, state, header, headerMeta }: MenuProps): JSX.Element {
  return (
    <div className="k-menu" role="menu" aria-label={label} {...stateAttr(state)}>
      {header === undefined ? null : (
        <div className="k-menu-head">
          <span className="k-menu-head-label">{header}</span>
          {headerMeta === undefined ? null : (
            <span className="k-menu-head-meta" data-mono="number">
              {headerMeta}
            </span>
          )}
        </div>
      )}
      {items.map((item) => (
        <div key={item.label}>
          {item.separatorBefore === true ? <div className="k-menu-sep" role="separator" /> : null}
          <button
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            className="k-menu-item"
            data-tone={item.tone ?? 'default'}
            aria-disabled={item.disabled === true ? true : undefined}
            disabled={item.disabled === true}
            {...(item.checked === undefined ? {} : { 'aria-checked': item.checked })}
            {...stateAttr(item.state)}
          >
            <span className="k-menu-check" aria-hidden="true">
              {item.checked === true ? <Icon name="check" size={16} /> : null}
            </span>
            <span className="k-menu-label">{item.label}</span>
            {item.hint === undefined ? null : (
              <span className="k-menu-hint" data-mono="code">
                {item.hint}
              </span>
            )}
          </button>
        </div>
      ))}
    </div>
  );
}

export interface TooltipProps {
  readonly text: string;
  readonly children: ReactNode;
  readonly placement?: 'above' | 'below';
  readonly state?: string;
}

export function Tooltip({ text, children, placement = 'above', state }: TooltipProps): JSX.Element {
  return (
    <span className="k-tip-anchor">
      {children}
      <span className="k-tip" role="tooltip" data-placement={placement} {...stateAttr(state)}>
        {text}
      </span>
    </span>
  );
}

export interface DialogProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly actions: ReactNode;
  readonly tone?: 'default' | 'danger';
  readonly busy?: boolean;
  readonly state?: string;
}

export function Dialog({ title, children, actions, tone = 'default', busy = false, state }: DialogProps): JSX.Element {
  const titleId = useId();
  return (
    <div className="k-scrim" data-inline="true">
      <div
        className="k-dialog"
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        data-tone={tone}
        {...(busy ? { 'aria-busy': true as const } : {})}
        {...stateAttr(state)}
      >
        <header className="k-dialog-head">
          <h2 className="k-dialog-title" id={titleId}>
            {title}
          </h2>
        </header>
        <div className="k-dialog-body">{children}</div>
        <footer className="k-dialog-foot">{actions}</footer>
      </div>
    </div>
  );
}

export interface ToastProps {
  readonly title: string;
  readonly children?: ReactNode;
  readonly tone?: 'info' | 'pass' | 'warn' | 'fail';
  readonly action?: ReactNode;
  readonly dismissed?: boolean;
  readonly state?: string;
}

export function Toast({ title, children, tone = 'info', action, dismissed = false, state }: ToastProps): JSX.Element {
  return (
    <div
      className="k-toast"
      role="status"
      aria-live="polite"
      data-tone={tone}
      data-dismissed={dismissed ? 'true' : undefined}
      {...stateAttr(state)}
    >
      <span className="k-toast-dot" aria-hidden="true" />
      <div className="k-toast-text">
        <p className="k-toast-title">{title}</p>
        {children === undefined ? null : <p className="k-toast-body">{children}</p>}
      </div>
      {action === undefined ? null : <div className="k-toast-action">{action}</div>}
    </div>
  );
}
