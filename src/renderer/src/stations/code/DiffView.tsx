import { useEffect, useState, type JSX } from 'react';
import type { GitDiff, GitFileDiff } from '../../../../shared/git';
import './diff.css';

/**
 * The working tree's diff (CAPY-UI-REQUESTS 2).
 *
 * Layout after T3 Code's diff panel (MIT): one collapsible card per file with its path and
 * `+N −M`, unified lines under it with both line numbers in a quiet gutter, and Cursor's
 * low-alpha green and red behind added and removed lines. Split is a toggle over the same hunks.
 */
export function DiffView({ root }: { readonly root: string | null }): JSX.Element | null {
  const [diff, setDiff] = useState<GitDiff | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [split, setSplit] = useState(false);
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;

  useEffect(() => {
    if (root === null || typeof bridge?.gitDiff !== 'function') {
      setDiff(null);
      return;
    }
    let live = true;
    void bridge
      .gitDiff({ root })
      .then((answer) => {
        if (!live) return;
        if (answer.ok) {
          setDiff(answer.value);
          setRefusal(null);
        } else {
          setDiff(null);
          setRefusal(answer.refusal.sentence);
        }
      })
      .catch(() => { if (live) setDiff(null); });
    return () => { live = false; };
  }, [bridge, root]);

  if (diff === null && refusal === null) return null;

  return (
    <section className="diff" aria-label="Working tree changes" data-diff={diff?.empty === false ? 'changes' : 'clean'}>
      <header className="diff-head">
        <p className="diff-title">Changes</p>
        {diff === null ? null : (
          <p className="diff-total">
            <span className="diff-add">{`+${diff.additions}`}</span>
            <span className="diff-del">{`−${diff.deletions}`}</span>
          </p>
        )}
        <div className="diff-mode" role="group" aria-label="Diff layout">
          <button type="button" className="diff-mode-button" aria-pressed={!split} onClick={() => setSplit(false)}>
            Unified
          </button>
          <button type="button" className="diff-mode-button" aria-pressed={split} onClick={() => setSplit(true)}>
            Split
          </button>
        </div>
      </header>
      {refusal === null ? null : <p className="diff-empty clamp-1" title={refusal}>{refusal}</p>}
      {diff === null ? null : diff.empty ? (
        <p className="diff-empty">No changes</p>
      ) : (
        diff.files.slice(0, 40).map((file) => <DiffFile key={file.path} file={file} split={split} />)
      )}
    </section>
  );
}

function DiffFile({ file, split }: { readonly file: GitFileDiff; readonly split: boolean }): JSX.Element {
  const name = file.path.split('/').pop() ?? file.path;
  const folder = file.path.slice(0, file.path.length - name.length);
  return (
    <details className="diff-file" open={file.hunks.length > 0 && file.additions + file.deletions < 400}>
      <summary className="diff-file-head" title={file.from === null ? file.path : `${file.from} → ${file.path}`}>
        <span className="diff-file-path">
          <span className="diff-file-folder">{folder}</span>
          {name}
        </span>
        <span className="diff-file-status" data-status={file.status}>{file.status}</span>
        <span className="diff-add">{`+${file.additions}`}</span>
        <span className="diff-del">{`−${file.deletions}`}</span>
      </summary>
      {file.binary ? (
        <p className="diff-empty">Binary file</p>
      ) : (
        file.hunks.map((hunk) => (
          <div className="diff-hunk" key={hunk.header}>
            <p className="diff-hunk-head mono-code">{hunk.header}</p>
            {split ? (
              <SplitHunk lines={hunk.lines} />
            ) : (
              hunk.lines.map((line, index) => (
                <div className="diff-line" data-kind={line.kind} key={index}>
                  <span className="diff-gutter mono">{line.oldLine ?? ''}</span>
                  <span className="diff-gutter mono">{line.newLine ?? ''}</span>
                  <span className="diff-marker mono" aria-hidden="true">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span>
                  <code className="diff-text mono-code">{line.text}</code>
                </div>
              ))
            )}
          </div>
        ))
      )}
    </details>
  );
}

type Line = GitFileDiff['hunks'][number]['lines'][number];

/** Pairs each run of removed lines with the run of added lines after it; context sits on both sides. */
function SplitHunk({ lines }: { readonly lines: readonly Line[] }): JSX.Element {
  const rows: { left: Line | null; right: Line | null }[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.kind === 'context') {
      rows.push({ left: line, right: line });
      index++;
      continue;
    }
    const removed: Line[] = [];
    const added: Line[] = [];
    while (index < lines.length && lines[index]!.kind === 'removed') removed.push(lines[index++]!);
    while (index < lines.length && lines[index]!.kind === 'added') added.push(lines[index++]!);
    for (let row = 0; row < Math.max(removed.length, added.length); row++) {
      rows.push({ left: removed[row] ?? null, right: added[row] ?? null });
    }
  }
  return (
    <div className="diff-split">
      {rows.map((row, at) => (
        <div className="diff-split-row" key={at}>
          <div className="diff-line" data-kind={row.left === null ? 'blank' : row.left.kind}>
            <span className="diff-gutter mono">{row.left?.oldLine ?? ''}</span>
            <code className="diff-text mono-code">{row.left?.text ?? ''}</code>
          </div>
          <div className="diff-line" data-kind={row.right === null ? 'blank' : row.right.kind}>
            <span className="diff-gutter mono">{row.right?.newLine ?? ''}</span>
            <code className="diff-text mono-code">{row.right?.text ?? ''}</code>
          </div>
        </div>
      ))}
    </div>
  );
}
