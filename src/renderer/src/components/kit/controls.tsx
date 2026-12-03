import { useId, type JSX, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/**
 * The kit's controls: the things a person presses, types into, and reads a fact from.
 *
 * Every one is a plain element with a `k-` class and a token for each value; none of them carries a
 * colour, a radius or a duration of its own. `state` exists so the gallery can photograph a
 * pseudo-class — `hover`, `pressed`, `focus` — and the stylesheet declares the real pseudo-class and
 * the attribute in one rule, so the picture cannot be an imitation of the state it claims to be.
 */

/** The attribute that lets a specimen show a pseudo-class state, or nothing at all. */
function stateAttr(state: string | undefined): { readonly 'data-kit-state'?: string } {
  return state === undefined ? {} : { 'data-kit-state': state };
}

export interface ButtonProps {
  readonly children: ReactNode;
  readonly variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  readonly size?: 'sm' | 'md' | 'lg';
  readonly state?: string;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly type?: 'button' | 'submit';
  readonly onClick?: () => void;
}

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  state,
  disabled = false,
  busy = false,
  type = 'button',
  onClick,
}: ButtonProps): JSX.Element {
  return (
    <button
      type={type}
      className="k-btn"
      data-variant={variant}
      data-size={size}
      disabled={disabled}
      onClick={onClick}
      {...stateAttr(state)}
      {...(busy ? { 'aria-busy': true as const } : {})}
    >
      {busy ? <span className="k-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export interface IconButtonProps {
  /** The name of the control. An icon button without one is a button nobody can name. */
  readonly label: string;
  /** The glyph, named from the kit's set: a button cannot hold a character one lane typed. */
  readonly icon: IconName;
  readonly state?: string;
  readonly disabled?: boolean;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly onClick?: () => void;
}

export function IconButton({ label, icon, state, disabled = false, size = 'md', onClick }: IconButtonProps): JSX.Element {
  return (
    <button
      type="button"
      className="k-icon-btn"
      aria-label={label}
      title={label}
      data-size={size}
      disabled={disabled}
      onClick={onClick}
      {...stateAttr(state)}
    >
      <Icon name={icon} size={size === 'lg' ? 20 : 16} />
    </button>
  );
}

export type FieldType = 'text' | 'search' | 'email' | 'url' | 'password';

export interface TextFieldProps {
  readonly label: string;
  readonly value?: string;
  readonly placeholder?: string;
  readonly hint?: string;
  readonly error?: string;
  readonly disabled?: boolean;
  readonly state?: string;
  /** `path` for a folder or a file, `number` for a field that holds a count or a rate. */
  readonly mono?: 'path' | 'number';
  /**
   * The input's own type. Defaults to `text`, so every caller that says nothing keeps what it had —
   * and it exists because a search field that cannot say `search` is not a search field: the
   * browser's own clear button, its history and its mobile keyboard all read this attribute.
   */
  readonly type?: FieldType;
  /** A leading mark, drawn at the field's own 8 px padding: a magnifier on search, a folder on a path. */
  readonly icon?: IconName;
  readonly onChange?: (value: string) => void;
}

export function TextField({
  label,
  value,
  placeholder,
  hint,
  error,
  disabled = false,
  state,
  mono,
  type = 'text',
  icon,
  onChange,
}: TextFieldProps): JSX.Element {
  // A field's id comes from React rather than from its label: two fields with the same name on one
  // page is normal, and they are not the same field.
  const id = useId();
  const described = error !== undefined ? `${id}-error` : hint === undefined ? undefined : `${id}-hint`;
  return (
    <label className="k-field" htmlFor={id}>
      <span className="k-field-label">{label}</span>
      <span className="k-field-box">
        {icon === undefined ? null : (
          <span className="k-field-icon" aria-hidden="true">
            <Icon name={icon} />
          </span>
        )}
        <input
          id={id}
          className="k-input"
          type={type}
          value={value ?? ''}
          placeholder={placeholder ?? ''}
          disabled={disabled}
          onChange={(event) => onChange?.(event.target.value)}
          {...(mono === undefined ? {} : { 'data-mono': mono })}
          {...(icon === undefined ? {} : { 'data-lead': true as const })}
          {...(error === undefined ? {} : { 'aria-invalid': true as const })}
          {...(described === undefined ? {} : { 'aria-describedby': described })}
          {...stateAttr(state)}
        />
      </span>
      {error === undefined ? null : (
        <span className="k-field-error" id={`${id}-error`}>
          {error}
        </span>
      )}
      {hint === undefined || error !== undefined ? null : (
        <span className="k-field-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </label>
  );
}

export interface SelectFieldProps {
  readonly label: string;
  readonly options: readonly string[];
  readonly value?: string;
  readonly disabled?: boolean;
  readonly state?: string;
  readonly onChange?: (value: string) => void;
}

export function SelectField({ label, options, value, disabled = false, state, onChange }: SelectFieldProps): JSX.Element {
  const id = useId();
  return (
    <label className="k-field" htmlFor={id}>
      <span className="k-field-label">{label}</span>
      <select
        id={id}
        className="k-select"
        value={value ?? options[0] ?? ''}
        disabled={disabled}
        onChange={(event) => onChange?.(event.target.value)}
        {...stateAttr(state)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

export interface TabItem {
  readonly label: string;
  /** A state to photograph on this tab; `hover` and `focus` are the two a still frame cannot show. */
  readonly state?: string;
  readonly disabled?: boolean;
}

export interface TabsProps {
  readonly label: string;
  readonly items: readonly TabItem[];
  readonly selectedIndex?: number;
  readonly variant?: 'segmented' | 'strip';
  readonly disabled?: boolean;
  readonly state?: string;
  readonly onSelect?: (index: number) => void;
}

export function Tabs({ label, items, selectedIndex = 0, variant = 'segmented', disabled = false, state, onSelect }: TabsProps): JSX.Element {
  return (
    <div className="k-tabs" role="tablist" aria-label={label} data-variant={variant} {...stateAttr(state)}>
      {items.map((item, index) => (
        <button
          key={item.label}
          type="button"
          role="tab"
          className="k-tab"
          aria-selected={index === selectedIndex}
          disabled={disabled || item.disabled === true}
          onClick={() => onSelect?.(index)}
          {...stateAttr(item.state)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export interface BadgeProps {
  readonly children: ReactNode;
  readonly tone?: 'neutral' | 'info' | 'pass' | 'warn' | 'fail';
  readonly variant?: 'soft' | 'dot' | 'count';
  readonly state?: string;
}

export function Badge({ children, tone = 'neutral', variant = 'soft', state }: BadgeProps): JSX.Element {
  return (
    <span
      className="k-badge"
      data-tone={tone}
      data-variant={variant}
      {...(variant === 'count' ? { 'data-mono': 'number' as const } : {})}
      {...stateAttr(state)}
    >
      {variant === 'dot' ? <span className="k-badge-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export interface SkeletonProps {
  readonly shape?: 'text' | 'block' | 'circle';
  readonly lines?: number;
  readonly state?: string;
}

export function Skeleton({ shape = 'text', lines = 1, state }: SkeletonProps): JSX.Element {
  if (shape === 'circle') {
    return <span className="k-skeleton" data-shape="circle" aria-hidden="true" {...stateAttr(state)} />;
  }
  if (shape === 'block') {
    return <span className="k-skeleton" data-shape="block" aria-hidden="true" {...stateAttr(state)} />;
  }
  return (
    <span className="k-skeleton-lines" aria-hidden="true" data-shape={lines > 1 ? 'paragraph' : 'text'} {...stateAttr(state)}>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="k-skeleton" data-shape="text" data-last={index === lines - 1 ? 'true' : undefined} />
      ))}
    </span>
  );
}
