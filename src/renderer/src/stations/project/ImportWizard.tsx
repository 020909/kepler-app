import { useState, type JSX } from 'react';
import { formatById, IMPORT_FORMATS, importReady, importSummary, type ImportFormatId } from './import-formats';
import './project.css';

/**
 * The import wizard: one format, the fields it needs, what the result will be, one confirm.
 *
 * The panel that says what will happen is not a preview of the data — the wizard has not read it
 * yet — it is a statement of what Kepler will claim afterwards, in the same words the capability
 * report uses. The warning beside the confirm is the part most wizards leave out: what this import
 * will not establish.
 */
export function ImportWizard(props: {
  readonly onImport?: ((summary: { readonly format: string; readonly values: Readonly<Record<string, string>>; readonly sentence: string }) => void) | undefined;
}): JSX.Element {
  const [format, setFormat] = useState<ImportFormatId>('urdf');
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [imported, setImported] = useState<string | null>(null);
  const chosen = formatById(format);
  const readiness = importReady(chosen, values);

  return (
    <section className="import-wizard" data-import-wizard aria-label="Import">
      <div className="import-formats" role="group" aria-label="Format">
        {IMPORT_FORMATS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="import-format"
            data-import-format={entry.id}
            aria-pressed={entry.id === format}
            onClick={() => {
              setFormat(entry.id);
              setValues({});
              setImported(null);
            }}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div className="import-fields">
        {chosen.fields.map((field) => (
          <label className="import-field" key={field.key}>
            <span className="import-field-label">
              {field.label}
              {field.required ? null : <span className="import-optional"> optional</span>}
            </span>
            <input
              type="text"
              className="import-input"
              data-import-field={field.key}
              placeholder={field.placeholder}
              value={values[field.key] ?? ''}
              onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
            />
          </label>
        ))}
      </div>

      <div className="import-expected" data-import-expected>
        <p className="import-expected-label k-visually-hidden">What this will establish</p>
        <p className="import-expected-line clamp-1" title={`${chosen.expected} ${chosen.warning}`}>{chosen.expected}</p>
        <p className="import-warning k-visually-hidden" data-import-warning>{chosen.warning}</p>
      </div>

      <div className="import-confirm">
        <button
          type="button"
          className="import-confirm-button"
          data-import-confirm
          disabled={!readiness.ready}
          onClick={() => {
            const sentence = importSummary(chosen, values);
            setImported(sentence);
            props.onImport?.({ format, values, sentence });
          }}
        >
          Import
        </button>
        {readiness.ready ? null : <p className="import-missing" data-import-missing>Needs {readiness.missing.join(' and ')}.</p>}
      </div>

      {imported === null ? null : (
        <p className="import-done" data-import-done role="status">{imported}</p>
      )}
    </section>
  );
}
