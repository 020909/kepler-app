import { useEffect, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { refusalSentence } from '../../../shared/refusal';
import type { Admission, RegistryEntry, RegistryListing } from '../../../shared/registry';

/**
 * The registry (spec 3.10): the policies this profile has admitted, each with the claim it
 * carries and the report that admitted it.
 *
 * The surface is a read plus one action. The read is the store's own listing, so a policy is on
 * screen because its bytes are in the profile rather than because a file named it. The action is
 * a folder picker and an admit press: the conformance suite runs in the main process over the
 * bytes a person chose, and the six lines it prints are shown here exactly as `kepler verify`
 * prints them, refusal included. There is deliberately no form: a bundle assembled from typed
 * fields would be a bundle this build invented, which is the one thing a registry must never do.
 */
export function RegistryDrawer(): JSX.Element | null {
  const open = useKeplerStore((state) => state.registryOpen);
  const close = useKeplerStore((state) => state.setRegistryOpen);

  const [listing, setListing] = useState<RegistryListing | null>(null);
  const [absence, setAbsence] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [admission, setAdmission] = useState<Admission | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    setExpanded(null);
    setPicked(null);
    setAdmission(null);
    setRefusal(null);

    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.registry !== 'function') {
      setAbsence('nothing was read: this build exposes no registry');
      return undefined;
    }
    let live = true;
    const read = (carryExpansion: string | null): void => {
      void bridge
        .registry()
        .then((next) => {
          if (!live) return;
          setListing(next);
          setAbsence(null);
          setExpanded(carryExpansion);
        })
        .catch((reason: unknown) => {
          if (live) setAbsence(`the registry could not be read: ${refusalSentence(reason)}`);
        });
    };
    read(null);
    return () => {
      live = false;
    };
  }, [open]);

  if (!open) return null;

  const entries = listing?.entries ?? [];
  const stale = entries.filter((entry) => entry.status === 'stale').length;
  const summary =
    entries.length === 0
      ? 'no policy has been admitted into this profile yet'
      : `${entries.length} ${entries.length === 1 ? 'policy' : 'policies'} admitted · ${
          stale === 0 ? 'every one verifies' : `${stale} stale`
        }`;

  const choose = async (): Promise<void> => {
    setRefusal(null);
    setAdmission(null);
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.openFolder !== 'function') {
      setRefusal('this build exposes no folder dialog, so no bundle can be chosen');
      return;
    }
    const folder = await bridge.openFolder().catch((reason: unknown) => {
      setRefusal(refusalSentence(reason));
      return null;
    });
    if (folder !== null) setPicked(folder);
  };

  const admit = async (): Promise<void> => {
    if (picked === null) return;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.admitBundle !== 'function') {
      setRefusal('this build exposes no admission channel, so the suite cannot be run');
      return;
    }
    setBusy(true);
    setRefusal(null);
    const answer = await bridge.admitBundle(picked).catch((reason: unknown) => {
      setRefusal(refusalSentence(reason));
      return null;
    });
    setBusy(false);
    if (answer === null) return;
    setAdmission(answer);
    if (answer.entry === null) return;
    const admitted = answer.entry;
    void bridge
      .registry()
      .then((next) => {
        setListing(next);
        setExpanded(admitted.address);
      })
      .catch(() => undefined);
  };

  return (
    <div className="reg-scrim" role="dialog" aria-modal="true" aria-label="The registry">
      <section className="reg" data-registry={entries.length === 0 ? 'empty' : 'listed'}>
        <div className="reg-head">
          <p className="reg-title">The registry</p>
          <p className="reg-count mono" data-registry-summary>
            {absence ?? summary}
          </p>
          <button type="button" className="reg-close" onClick={() => close(false)} aria-label="Close the registry">
            Esc
          </button>
        </div>

        <div className="reg-admit">
          <button type="button" className="reg-pick" data-registry-choose onClick={() => void choose()}>
            Choose a bundle…
          </button>
          {picked === null ? null : (
            <p className="reg-picked mono" data-registry-chosen>
              {picked}
            </p>
          )}
          {picked === null ? null : (
            <button
              type="button"
              className="reg-store"
              data-registry-admit
              disabled={busy}
              onClick={() => void admit()}
            >
              {busy ? 'running the suite' : 'Admit and run conformance'}
            </button>
          )}
        </div>

        {refusal === null ? null : (
          <p className="reg-absence mono" data-registry-refusal>
            {refusal}
          </p>
        )}

        {admission === null ? null : (
          <div className="reg-answer" data-registry-admitted={admission.admitted ? 'admitted' : 'refused'}>
            <p className="reg-answer-line mono">
              {admission.admitted && admission.entry !== null
                ? `${admission.reused ? 'already admitted' : 'admitted'} · ${admission.entry.address}`
                : `refused · ${admission.reason ?? 'the suite printed no reason'}`}
            </p>
            {admission.report === null ? null : <Report lines={admission.report} kind="admission" />}
          </div>
        )}

        {listing !== null && listing.unreadable.length > 0 ? (
          <p className="reg-absence mono" data-registry-unreadable>
            {`${listing.unreadable.length} folder${listing.unreadable.length === 1 ? '' : 's'} in the store did not read as ${
              listing.unreadable.length === 1 ? 'an entry' : 'entries'
            }: ${listing.unreadable.join(', ')}`}
          </p>
        ) : null}

        <ol className="reg-rows" aria-label="Admitted policies">
          {entries.map((entry) => (
            <li key={entry.address} data-registry-entry={entry.address} data-entry-status={entry.status}>
              <button
                type="button"
                className="reg-row"
                aria-expanded={expanded === entry.address}
                onClick={() => setExpanded(expanded === entry.address ? null : entry.address)}
              >
                <span className="reg-policy mono">{entry.policy === null ? 'no policy pin' : shortHex(entry.policy)}</span>
                <span className="reg-where mono">{shortHex(entry.address)}</span>
                <span className="reg-state mono">
                  {entry.status === 'verified' ? 'verified' : `stale since ${dayOf(entry.stale?.since ?? null)}`}
                </span>
                <span className="reg-checked mono">{`checked ${dayOf(entry.checkedAt)}`}</span>
                <span className="reg-machine mono">
                  {entry.rig === null ? 'rig absent' : entry.rig.hostname}
                </span>
              </button>
              {expanded !== entry.address ? null : <Opened entry={entry} />}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/** The bundle and the claim behind one policy, with the report underneath: the whole entry. */
function Opened({ entry }: { readonly entry: RegistryEntry }): JSX.Element {
  const [pin, setPin] = useState<{ readonly at: string | null; readonly reason: string | null }>({
    at: entry.pinnedAt,
    reason: null,
  });

  const recordKey = async (): Promise<void> => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.pinRegistryKey !== 'function') {
      setPin({ at: pin.at, reason: 'this build exposes no pin channel, so no key can be recorded' });
      return;
    }
    const answer = await bridge.pinRegistryKey(entry.address).catch((reason: unknown) => {
      setPin({ at: pin.at, reason: refusalSentence(reason) });
      return null;
    });
    if (answer === null) return;
    setPin({ at: answer.pinned?.pinnedAt ?? null, reason: answer.reason });
  };

  /**
   * The identity line, in the words this machine is entitled to: the entry's own sentence from the
   * store, or the pin this press just recorded. There is no third sentence and no stronger word.
   */
  const identity =
    entry.keyId === null
      ? entry.identity
      : pin.at === null
        ? entry.identity
        : `signed by ${entry.keyId} · pinned by you on ${pin.at.slice(0, 10)}`;

  return (
    <div className="reg-opened" data-registry-opened={entry.address}>
      <p
        className="reg-label mono"
        data-registry-identity={entry.keyId === null ? 'unsigned' : pin.at === null ? 'unverified' : 'pinned'}
      >
        {identity}
      </p>
      {entry.keyId === null || pin.at !== null ? null : (
        <button type="button" className="reg-pin-key mono" data-registry-pin-key onClick={() => void recordKey()}>
          pin this key
        </button>
      )}
      {pin.reason === null ? null : (
        <p className="reg-absence mono" data-registry-pin-refusal>
          {pin.reason}
        </p>
      )}
      <p className="reg-label mono">{`claim ${entry.claimId} · written ${dayOf(entry.writtenAt)}`}</p>
      <p className="reg-label mono" data-registry-interval>
        {entry.interval ?? 'no interval: this claim carries no number, so there is nothing to place on a ladder'}
      </p>
      <p className="reg-label mono">{`reference set ${entry.referenceSetRoot} · carried at ${entry.referenceSetFile}`}</p>
      {entry.rigAbsence === null ? null : (
        <p className="reg-absence mono" data-registry-rig-absence>
          {entry.rigAbsence}
        </p>
      )}
      {entry.stale === null ? null : (
        <p className="reg-absence mono" data-registry-stale>
          {`stale since ${dayOf(entry.stale.since)}: ${entry.stale.reason}`}
        </p>
      )}

      <p className="reg-label mono">{`bundle · ${entry.files.length} ${entry.files.length === 1 ? 'file' : 'files'}`}</p>
      <ol className="reg-files">
        {entry.files.map((file) => (
          <li
            key={file.path}
            className="reg-file mono"
            data-registry-file={file.path}
          >{`${file.path}  ${file.size} B  ${file.hash.slice(0, 8)}`}</li>
        ))}
      </ol>

      <p className="reg-label mono">
        {entry.pins.length === 0 ? 'pins · the claim names none' : `pins · ${entry.pins.length} of 7`}
      </p>
      <ol className="reg-pins">
        {entry.pins.map((pin) => (
          <li key={pin.name} className="reg-pin mono" data-registry-pin={pin.name}>
            <span className="reg-pin-name">{pin.name}</span>
            <span className="reg-pin-value">{pin.value}</span>
            <span className="reg-pin-why">{pin.why}</span>
          </li>
        ))}
      </ol>

      <p className="reg-label mono">{`conformance · ${entry.method}`}</p>
      <Report lines={entry.report} kind="entry" />
    </div>
  );
}

/** The six lines, in a monospace block, unaltered: this is the document `kepler verify` prints. */
function Report({ lines, kind }: { readonly lines: readonly string[]; readonly kind: 'entry' | 'admission' }): JSX.Element {
  return (
    <ol className="reg-report" data-registry-report={kind}>
      {lines.map((text, index) => (
        <li key={index} className="reg-line mono" data-registry-line={index + 1}>
          {text}
        </li>
      ))}
    </ol>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** `25 Nov 2026`, from the record's own instant in UTC: the same day on every runner. */
export function dayOf(instant: string | null): string {
  if (instant === null) return 'never recorded';
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return 'not a date this build can read';
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
}

/** Eight characters of a digest, so a row reads as an identity rather than as a wall of hex. */
export function shortHex(value: string): string {
  const bare = value.replace(/^blake3-/, '');
  return bare.length <= 8 ? bare : bare.slice(0, 8);
}
