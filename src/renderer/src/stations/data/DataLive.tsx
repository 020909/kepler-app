import { useEffect, useState, type JSX } from 'react';
import type { DatasetState } from '@renderer/state/episodes';
import { dataSourceOf } from '@renderer/components/data-source';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { chooseFolder } from '@renderer/state/open-folder';
import type { DatasetDiff } from '../../../../main/data/diff.ts';
import type { DatasetQuality } from '../../../../main/data/quality.ts';
import type { SurgeryPlan } from '../../../../main/data/surgery.ts';
import { SurgeryPreview } from './SurgeryPreview';
import { InspectDoor } from '@renderer/components/InspectDoor';
import { useKeplerStore } from '@renderer/state/store';
import { DataStation, type DataAction } from './DataStation';
import type { DatasetInfo } from '../../../../shared/lerobot.ts';
import { SO101_EMBODIMENT } from '../../../../shared/embodiment/so101.ts';
import type { DataFinding, DataSource } from './data';

/**
 * The declared travel of the six SO-101 joints, when the dataset names that robot.
 *
 * Only an exact `so101`/`so-101` robot type with a six-value state vector is mapped: a dataset that
 * names another arm is not guessed at, because a wrong joint order would turn a healthy channel
 * into a flag. The audit itself still says when it has no limits to check against.
 */
function declaredLimits(info: DatasetInfo): { lower: number[]; upper: number[]; names: string[] } | null {
  if (info.robotType.toLowerCase().replace(/[^a-z0-9]/g, '') !== 'so101') return null;
  if (info.features['observation.state']?.shape[0] !== SO101_EMBODIMENT.actionSpace.channels.length) return null;
  const channels = SO101_EMBODIMENT.actionSpace.channels;
  if (channels.some((channel) => channel.bounds === null)) return null;
  return {
    lower: channels.map((channel) => channel.bounds!.low),
    upper: channels.map((channel) => channel.bounds!.high),
    names: channels.map((channel) => channel.name),
  };
}

/**
 * The Data station over the open dataset, with the two things a pure view cannot do (K31, M2):
 * read the audit and the quality ranking from the main process, and carry out Exclude and Save
 * slice. Before K31 the audit list was always empty and both actions did nothing; now an exclusion is
 * a ledger row and a slice is a file, and each answers with the sentence that says where it went.
 */
export function DataStationLive(props: { readonly dataset: DatasetState; readonly onRoute: (action: DataAction) => void }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const base = dataSourceOf(props.dataset);
  const root = base.status === 'ready' ? base.root : null;
  /** Beta: the frame audit reads LeRobot v3; other formats are judged by the quality ranking alone. */
  const audited = props.dataset.status === 'ready' && /^v3/.test(props.dataset.index.info.codebaseVersion);
  const [findings, setFindings] = useState<readonly DataFinding[]>([]);
  /** True once the frame audit answered; an empty list before that is not a clean bill of health. */
  const [auditDone, setAuditDone] = useState(false);
  const [quality, setQuality] = useState<DatasetQuality | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [diff, setDiff] = useState<DatasetDiff | null>(null);
  /** A1: the Surgery plan is a preview; this state only ever holds a plan that wrote nothing. */
  const [surgery, setSurgery] = useState<SurgeryPlan | null>(null);
  /** B5: the episode the Inspect dialog is open on, or null when it is closed. */
  const [inspecting, setInspecting] = useState<number | null>(null);

  useEffect(() => {
    setFindings([]);
    setAuditDone(false);
    setQuality(null);
    setNotice(null);
    // The station owns the scan while it runs; the store owns the last report so the pinned flags
    // KPI and the Audit station read the same scan rather than a previous folder's copy.
    useKeplerStore.getState().setAudit(null, null);
    if (root === null) return;
    let cancelled = false;
    if (audited && typeof bridge?.audit === 'function') {
      const limits = props.dataset.status === 'ready' ? declaredLimits(props.dataset.index.info) : null;
      void bridge
        .audit({ root, budgetMs: 10_000, ...(limits === null ? {} : { jointLimits: limits, jointNames: limits.names }) })
        .then((report) => {
          if (cancelled) return;
          setFindings(
            report.flags.map((flag) => ({ code: flag.kind, severity: 'warning' as const, episode: flag.episode, frame: flag.frame, reason: flag.detail })),
          );
          setAuditDone(true);
          useKeplerStore.getState().setAudit(report, 'live');
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setAuditDone(true);
          setNotice(`The frame audit did not finish: ${refusalSentence(error)}`);
        });
    }
    if (typeof bridge?.dataQuality === 'function') {
      void bridge
        .dataQuality({ root })
        .then((answer) => !cancelled && setQuality(answer))
        .catch((error: unknown) => !cancelled && setNotice(refusalSentence(error)));
    }
    return () => {
      cancelled = true;
    };
  }, [bridge, root]);

  const source: DataSource = base.status === 'ready' ? { ...base, findings } : base;

  const act = async (action: DataAction): Promise<void> => {
    if (action.kind === 'surgery-preview' && root !== null && typeof bridge?.dataSurgeryPreview === 'function') {
      try {
        setSurgery(await bridge.dataSurgeryPreview({ root, episodes: action.episodes ?? [] }));
      } catch (error) {
        setNotice(refusalSentence(error));
      }
      return;
    }
    if (root === null || (action.kind !== 'save-slice' && action.kind !== 'exclude' && action.kind !== 'new-version')) {
      props.onRoute(action);
      return;
    }
    try {
      if (action.kind === 'save-slice' && typeof bridge?.dataSaveSlice === 'function') {
        setNotice((await bridge.dataSaveSlice({ root, episodes: action.episodes ?? [] })).sentence);
      } else if (action.kind === 'new-version' && typeof bridge?.dataNewVersion === 'function') {
        const answer = await bridge.dataNewVersion({ root, episodes: action.episodes ?? [] });
        setNotice(answer.written ? answer.sentence : `${answer.sentence} ${answer.command}`);
      } else if (action.kind === 'exclude' && action.episode !== undefined && typeof bridge?.dataExclude === 'function') {
        setNotice((await bridge.dataExclude({ root, episode: action.episode, flag: action.flag ?? null })).sentence);
      }
    } catch (error) {
      setNotice(refusalSentence(error));
    }
  };

  const compare = async (): Promise<void> => {
    if (root === null || typeof bridge?.dataDiff !== 'function') return;
    const other = await chooseFolder();
    if (other === null) return;
    try {
      setDiff(await bridge.dataDiff({ left: root, right: other }));
    } catch (error) {
      setNotice(refusalSentence(error));
    }
  };

  const footer = (
    <>
      {surgery === null ? null : <SurgeryPreview plan={surgery} onClose={() => setSurgery(null)} />}
      {diff === null ? null : (
        <section className="data-diff" data-data-diff="" aria-label="Dataset diff">
          <p className="data-heading" title={diff.sentence}>{`Compared with ${diff.right.root.split('/').pop() ?? diff.right.root}: ${diff.line}`}</p>
          <ul className="data-diff-rows">
            {diff.shifts.filter((shift) => shift.flagged).slice(0, 8).map((shift) => (
              <li key={shift.feature} title={`${shift.feature}: mean ${shift.leftMean.toFixed(3)} → ${shift.rightMean.toFixed(3)}`}>
                <span>{shift.feature}</span>
                <span className="data-row-unit">{`${shift.d >= 0 ? '+' : '−'}${Math.abs(shift.d).toFixed(2)} sd`}</span>
              </li>
            ))}
          </ul>
          <p className="data-none">{`Quality flags: ${diff.left.flagged} of ${diff.left.episodes} here, ${diff.right.flagged} of ${diff.right.episodes} there`}</p>
        </section>
      )}
    </>
  );

  return (
    <>
      <DataStation
        source={source}
        quality={quality}
        notice={notice}
        footer={footer}
        audited={audited && auditDone}
        onInspect={(episode: number) => setInspecting(episode)}
        onAction={(action) => void act(action)}
        onCompare={root === null ? undefined : () => void compare()}
      />
      {inspecting === null || root === null ? null : <InspectDoor key={`${root}:${String(inspecting)}`} root={root} episode={inspecting} onClose={() => setInspecting(null)} />}
    </>
  );
}
