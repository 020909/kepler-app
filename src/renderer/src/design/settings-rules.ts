/**
 * What a setting is allowed to be, and what the product says when it is not.
 *
 * Every message here is a sentence a person can act on: it names the shape that was expected and
 * what to do about it, never "invalid input". The messages are the same ones the sheet prints under
 * the row, so a support answer and a screenshot always agree about wording.
 *
 * Two other decisions live here because they are the same kind of thing — a rule with a sentence:
 * whether a call may leave the machine at all, and what the editor is configured with once the
 * settings have been read.
 */
import type { SettingValue } from './settings-store.ts';
import { frameBudgetOf } from './frame-budget.ts';

export interface Validation {
  readonly ok: boolean;
  /** The sentence to print under the row. Empty when the value is fine. */
  readonly message: string;
}

const OK: Validation = { ok: true, message: '' };
const fail = (message: string): Validation => ({ ok: false, message });

/** The rows whose value has a shape, and the shape. A key not listed accepts anything. */
export function validateSetting(key: string, value: SettingValue, context: { readonly readOnly?: boolean } = {}): Validation {
  if (value === null) return OK;
  switch (key) {
    case 'models.endpoint': {
      const text = String(value).trim();
      if (text === '') return OK;
      if (!/^https?:\/\/[^\s]+$/.test(text)) return fail('The endpoint must start with http:// or https:// and name a host.');
      return OK;
    }
    case 'models.timeoutMs': {
      const seconds = Number(value);
      if (!Number.isFinite(seconds)) return fail('A timeout is a number of seconds.');
      if (seconds < 1 || seconds > 600) return fail('A timeout is between 1 and 600 seconds.');
      return OK;
    }
    case 'models.budgetUsd': {
      const dollars = Number(value);
      if (!Number.isFinite(dollars)) return fail('A budget is a number of dollars.');
      if (dollars < 0) return fail('A budget cannot be negative.');
      return OK;
    }
    case 'storage.root': {
      const text = String(value).trim();
      if (text === '') return OK;
      if (!text.startsWith('/') && !text.startsWith('~')) return fail('A cache root is an absolute path, or one starting with ~.');
      if (context.readOnly === true) return fail('That folder is read-only, so a cache cannot be written there. Choose a folder you can write to.');
      return OK;
    }
    case 'storage.capGb': {
      const gb = Number(value);
      if (!Number.isFinite(gb) || gb < 1) return fail('A cache cap is at least 1 GB.');
      return OK;
    }
    case 'simulation.python': {
      const text = String(value).trim();
      if (text === '') return OK;
      if (!text.includes('/')) return fail('Point this at the interpreter itself, for example a path to python3, not the command name.');
      return OK;
    }
    case 'simulation.stepRate': {
      const hz = Number(value);
      if (!Number.isFinite(hz) || hz < 30 || hz > 2000) return fail('A step rate is between 30 and 2000 steps per second.');
      return OK;
    }
    case 'compute.quotaHours': {
      const hours = Number(value);
      if (!Number.isFinite(hours) || hours < 0) return fail('Weekly hours are a number, 0 or more.');
      return OK;
    }
    case 'robots.envelope': {
      const text = String(value).trim();
      if (text === '') return OK;
      if (!text.endsWith('.json')) return fail('A safety envelope is a JSON file. Choose the .json this project ships.');
      return OK;
    }
    case 'robots.watchdogMs': {
      const ms = Number(value);
      if (!Number.isFinite(ms) || ms < 10 || ms > 500) return fail('A watchdog is between 10 and 500 milliseconds.');
      return OK;
    }
    case 'robots.target': {
      const text = String(value);
      if (text !== 'mock' && text !== 'none') return fail('This beta can only point at the mock target.');
      return OK;
    }
    case 'updates.channel': {
      const text = String(value);
      if (text !== 'manual' && text !== 'stable') return fail('A beta updates manually or from the signed stable channel.');
      return OK;
    }
    default:
      return OK;
  }
}

/** Every failing row in a state, so a save can refuse once and name all of them. */
export function validationFailures(
  values: Readonly<Record<string, SettingValue>>,
  context: { readonly readOnly?: boolean } = {},
): readonly { readonly key: string; readonly message: string }[] {
  const failures: { key: string; message: string }[] = [];
  for (const [key, value] of Object.entries(values)) {
    const result = validateSetting(key, value, context);
    if (!result.ok) failures.push({ key, message: result.message });
  }
  return failures;
}

/**
 * Whether a request may leave this machine.
 *
 * Two toggles and two facts decide it, and the order matters: a project that forbids cloud calls
 * forbids them whatever the user preference says, and a call with a secret and no redaction is
 * refused even when cloud calls are allowed. The sentence names which of the two stopped it, so a
 * person can fix the one they meant to change.
 */
export interface EgressInputs {
  /** The user's `privacy.cloud` preference. */
  readonly allowCloud: boolean;
  /** The project's own `privacy.cloud`. A project can say no; it cannot say yes for the user. */
  readonly projectAllows: boolean;
  /** Whether `privacy.redact` is on. */
  readonly redact: boolean;
  /** Whether the payload contains a key, a token or a path that identifies a person. */
  readonly payloadHasSecret: boolean;
}

export interface EgressDecision {
  readonly allowed: boolean;
  readonly sentence: string;
}

export function egressOf(input: EgressInputs): EgressDecision {
  if (!input.allowCloud) return { allowed: false, sentence: 'Cloud calls are off in your settings, so this request stayed on this machine.' };
  if (!input.projectAllows) return { allowed: false, sentence: 'This project does not allow cloud calls, so this request stayed on this machine.' };
  if (input.payloadHasSecret && !input.redact) return { allowed: false, sentence: 'The request carries a key or a path and redaction is off. Turn redaction on, or remove it from the request.' };
  return { allowed: true, sentence: 'This request may leave the machine; its payload was redacted first.' };
}

/** The editor options the settings produce, in the shape Monaco takes. */
export interface EditorOptions {
  readonly tabSize: number;
  readonly wordWrap: 'on' | 'off';
  readonly minimap: { readonly enabled: boolean };
  readonly fontLigatures: boolean;
}

export function editorOptionsOf(values: Readonly<Record<string, SettingValue>>): EditorOptions {
  const size = Number(values['editor.tabSize'] ?? 2);
  return {
    tabSize: Number.isFinite(size) && size >= 1 && size <= 8 ? Math.round(size) : 2,
    wordWrap: values['editor.wordWrap'] === true ? 'on' : 'off',
    minimap: { enabled: values['editor.minimap'] === true },
    fontLigatures: false,
  };
}

/**
 * The CSS variables the appearance settings set. The stylesheet reads them; nothing here draws.
 *
 * The theme is not one of them. It is an attribute rather than a variable because the generated
 * stylesheet has to hold two whole palettes, and a variable can only override one of them at a
 * time; see `themeOf` and `applyAppearance`.
 */
export function appearanceVariables(values: Readonly<Record<string, SettingValue>>): Readonly<Record<string, string>> {
  const density = values['appearance.density'] === 'compact' ? '30px' : '32px';
  const size = Number(values['appearance.fontSize'] ?? 14);
  const font = Number.isFinite(size) && size >= 12 && size <= 18 ? Math.round(size) : 14;
  return {
    '--row-height': density,
    '--type-body': `${font}px`,
    '--appearance-motion': values['appearance.motion'] === true ? 'reduced' : 'full',
  };
}

/**
 * Writes the appearance settings onto the document, which is where a value stops being a value.
 *
 * Two halves, both read from the stylesheet: the variables the tokens emit, and the `data-frame-cap`
 * attribute the emitted frame block keys off. The attribute is the 30 fps resource mode's switch —
 * setting it rounds every motion duration onto the 30 fps grid — and the number comes from the same
 * `frameBudgetOf` the renderer's paint gate reads, so a stylesheet and a loop cannot disagree about
 * which rate is in force.
 */
export function applyAppearance(target: HTMLElement, values: Readonly<Record<string, SettingValue>>): void {
  for (const [name, value] of Object.entries(appearanceVariables(values))) target.style.setProperty(name, value);
  target.setAttribute('data-frame-cap', String(frameBudgetOf(values).fps));
  const theme = themeOf(values);
  if (theme === 'system') target.removeAttribute('data-theme');
  else target.setAttribute('data-theme', theme);
}

/** The theme the appearance setting pins, or `system` to let the operating system choose. */
export function themeOf(values: Readonly<Record<string, SettingValue>>): 'system' | 'dark' | 'light' {
  const value = values['appearance.theme'];
  return value === 'dark' || value === 'light' ? value : 'system';
}
