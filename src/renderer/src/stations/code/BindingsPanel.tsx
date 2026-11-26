import { useMemo, type JSX } from 'react';
import {
  fileNameOf,
  provenanceOf,
  type ComposedConfig,
  type ConfigEntry,
  type Provenance,
} from '../../../../shared/config';
import { isConfig, useWorkbench } from '@renderer/state/workbench';

/** One band of the panel. The order is the order a person reads a composed file in. */
export interface BindingGroup {
  readonly key: 'moved' | 'defaults' | 'interpolated' | 'file';
  readonly title: string;
  readonly entries: readonly ConfigEntry[];
}

/**
 * The panel's groups, as a pure function of the composition.
 *
 * Moved values come first because a flag is the thing a person is most likely to have just
 * typed. A value that came from a `defaults` entry is its own group, and that is the whole
 * argument of the panel: it is not the same claim as the file on screen.
 */
export function bindingGroups(composed: ComposedConfig): BindingGroup[] {
  const groupOf = (entry: ConfigEntry): BindingGroup['key'] => {
    if (entry.source === 'cli' || entry.source === 'env') return 'moved';
    if (entry.source === 'interpolation') return 'interpolated';
    return provenanceOf(entry, composed.file).kind === 'defaults' ? 'defaults' : 'file';
  };
  const groups: { key: BindingGroup['key']; title: string }[] = [
    { key: 'moved', title: 'moved after the file' },
    { key: 'defaults', title: 'from a defaults entry' },
    { key: 'interpolated', title: 'interpolated' },
    { key: 'file', title: 'from the file on screen' },
  ];
  return groups
    .map((group) => ({
      ...group,
      entries: composed.entries.filter((entry) => groupOf(entry) === group.key),
    }))
    .filter((group) => group.entries.length > 0);
}

/**
 * The chip a row prints. A value interpolated in another file names both the expression and
 * the place it was written, because an expression alone does not say which defaults entry
 * brought it into the composition.
 */
export function bindingSource(provenance: Provenance, composedFile: string): string {
  if (provenance.kind === 'interpolation' && provenance.file !== null && provenance.file !== composedFile) {
    return provenance.line === null
      ? `${provenance.label} · ${fileNameOf(provenance.file)}`
      : `${provenance.label} · ${fileNameOf(provenance.file)}:${provenance.line}`;
  }
  return provenance.label;
}

/** The value a row prints: the one the run would use, and the one it replaced when it moved. */
export function bindingValue(entry: ConfigEntry): string {
  if (entry.unresolvedReason !== null && entry.unresolvedReason !== undefined) {
    return entry.deferred === true ? 'evaluated at run time' : 'not resolved';
  }
  if (entry.source !== 'file' && entry.fileValue !== null && entry.fileValue !== entry.resolvedValue) {
    return `${entry.fileValue} → ${entry.resolvedValue ?? 'unset'}`;
  }
  return entry.resolvedValue ?? 'unset';
}

/**
 * The bindings panel: what the composed config would be, and which file each value came from.
 *
 * A row is a click. The line it opens is the line that wrote the value, which is not always
 * the line on screen; a Hydra defaults entry is the case the panel exists for. The overrides
 * line is the command line as the launcher would pass it, so a person can watch a value move
 * between the file and the run without leaving the tab.
 */
export function BindingsPanel(): JSX.Element {
  const composed = useWorkbench((state) => state.composed);
  const refusal = useWorkbench((state) => state.composeRefusal);
  const active = useWorkbench((state) => state.active);
  const overrides = useWorkbench((state) => state.overrides);
  const setOverrides = useWorkbench((state) => state.setOverrides);
  const openFile = useWorkbench((state) => state.openFile);
  const revealAt = useWorkbench((state) => state.revealAt);

  const groups = useMemo(() => (composed === null ? [] : bindingGroups(composed)), [composed]);

  const open = (file: string | null, line: number | null): void => {
    if (file === null) return;
    if (file !== active) {
      void openFile(file).then(() => revealAt(file, line));
      return;
    }
    revealAt(file, line);
  };

  return (
    <div className="wb-bindings">
      <div className="wb-bindings-head">
        <span className="wb-tree-title">Bindings</span>
        <span className="wb-tree-root mono" title={active ?? ''}>
          {active === null ? '' : fileNameOf(active)}
        </span>
      </div>

      <div className="wb-overrides-row">
        <input
          className="wb-overrides mono"
          aria-label="Command line overrides"
          data-overrides
          spellCheck={false}
          placeholder="--batch_size 32"
          value={overrides}
          onChange={(event) => setOverrides(event.target.value)}
        />
      </div>

      {composed?.defaults !== undefined && composed.defaults.length > 0 ? (
        <div className="wb-defaults" data-defaults>
          <p className="wb-defaults-title">defaults</p>
          <ul className="wb-defaults-list">
            {composed.defaults.map((entry, index) => (
              <li key={`${entry.key}-${index}`} className="wb-defaults-entry">
                <span className="mono">{entry.key}</span>
                {entry.file === null ? null : (
                  <button
                    type="button"
                    className="wb-defaults-file mono"
                    title={entry.file}
                    onClick={() => open(entry.file, null)}
                  >
                    {fileNameOf(entry.file)}
                  </button>
                )}
                {entry.reason === null ? null : <span className="wb-defaults-reason">{entry.reason}</span>}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="wb-bindings-list" data-bindings={composed?.entries.length ?? 0}>
        {refusal === null ? null : <p className="wb-refusal">{refusal}</p>}
        {composed === null && refusal === null ? (
          <p className="wb-note">
            {active === null
              ? 'No config is open.'
              : isConfig(active)
                ? 'Reading the file, and composing what the run would use.'
                : 'This tab is not a config, so there is nothing to compose. Open a YAML or JSON file.'}
          </p>
        ) : null}
        {composed !== null && composed.entries.length === 0 ? (
          <p className="wb-note">This file has no leaves to show.</p>
        ) : null}
        {groups.map((group) => (
          <section key={group.key} className="wb-group" data-binding-group={group.key}>
            <p className="wb-group-title">
              {group.title} · {group.entries.length}
            </p>
            {group.entries.map((entry) => {
              const provenance = provenanceOf(entry, composed?.file ?? active ?? '');
              const target =
                composed?.targets.find((candidate) => candidate.path === entry.path) ?? null;
              const chip =
                target === null
                  ? bindingSource(provenance, composed?.file ?? active ?? '')
                  : target.file === null
                    ? 'unresolved'
                    : target.line === null
                      ? fileNameOf(target.file)
                      : `${fileNameOf(target.file)}:${target.line}`;
              return (
                <button
                  key={entry.path}
                  type="button"
                  className="wb-binding"
                  data-binding={entry.path}
                  data-source={provenance.kind}
                  data-line={provenance.line ?? ''}
                  data-unresolved={entry.unresolvedReason ?? ''}
                  data-target={target === null ? '' : target.file === null ? 'unresolved' : 'resolved'}
                  title={
                    target?.reason ??
                    entry.unresolvedReason ??
                    `${provenance.file ?? ''}:${provenance.line ?? ''}`
                  }
                  onClick={() => open(provenance.file, provenance.line)}
                >
                  <span className="wb-binding-path mono">{entry.path}</span>
                  <span className="wb-binding-value mono">{bindingValue(entry)}</span>
                  <span className="wb-binding-source">
                    {entry.unresolvedReason !== null && entry.unresolvedReason !== undefined && target === null
                      ? entry.deferred === true
                        ? 'run time'
                        : 'unresolved'
                      : chip}
                  </span>
                </button>
              );
            })}
          </section>
        ))}
        {composed?.deferred !== undefined && composed.deferred.length > 0 ? (
          <p className="wb-note">
            {composed.deferred.length === 1 ? '1 value is a Hydra resolver' : `${composed.deferred.length} values are Hydra resolvers`},
            evaluated when the config loads rather than here.
          </p>
        ) : null}
        {composed?.targets.some((target) => target.file === null) === true ? (
          <p className="wb-unresolved">
            {composed.targets.filter((target) => target.file === null).length === 1
              ? '1 _target_ resolves to no file'
              : `${composed.targets.filter((target) => target.file === null).length} _target_ values resolve to no file`}
            : {composed.targets.filter((target) => target.file === null).map((target) => target.symbol).join(', ')}
          </p>
        ) : null}
        {composed?.unresolved !== undefined && composed.unresolved.length > 0 ? (
          <p className="wb-unresolved">
            {composed.unresolved.length === 1 ? '1 value does not resolve' : `${composed.unresolved.length} values do not resolve`}:{' '}
            {composed.unresolved.join(', ')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
