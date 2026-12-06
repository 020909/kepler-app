import { discoverAssets, type AssetLimits } from './assets.ts';
import { discoverManifests, type ManifestLimits } from './manifests.ts';
import type { WorkspaceScanView } from '../../shared/discovery.ts';
import type { WorkspaceReport } from '../../shared/workspace.ts';
import { checkInvariants } from '../../shared/invariants/index.ts';
import { overlaySettles, readPhysicalOverlay, type PhysicalOverlayRead } from '../overlay/index.ts';

/**
 * One workspace scan: stage 1 and stage 2 over the same root.
 *
 * The reports are merged rather than re-walked for the surface. Commands and the manifest half's
 * unknowns/diagnostics come from stage 1; robots, datasets, worlds, simulators and the asset half
 * come from stage 2. The bounds are added, because each walk spent its own file and time budget.
 */
export interface ScanOptions {
  /** Cancellation shared by both walks. */
  readonly signal?: AbortSignal;
  /** Bounds for the manifest walk. */
  readonly manifests?: ManifestLimits;
  /** Bounds for the asset walk. */
  readonly assets?: AssetLimits;
}

export async function scanWorkspace(root: string, options: ScanOptions = {}): Promise<WorkspaceScanView> {
  const shared = options.signal === undefined ? {} : { signal: options.signal };
  const [manifests, assets] = await Promise.all([
    discoverManifests({ root, ...shared, ...(options.manifests === undefined ? {} : { limits: options.manifests }) }),
    discoverAssets({ root, ...shared, ...(options.assets === undefined ? {} : { limits: options.assets }) }),
  ]);
  const unknowns = new Map<string, WorkspaceReport['unknowns'][number]>();
  const diagnostics = new Map<string, WorkspaceReport['diagnostics'][number]>();
  /**
   * B6: the physical overlay is an input. A fix that has been applied declares that its finding is
   * settled, so the same scan does not report it again; an overlay that cannot be read is reported
   * by name instead of being skipped.
   */
  let overlay: PhysicalOverlayRead;
  try {
    overlay = await readPhysicalOverlay(root);
  } catch (error) {
    overlay = {
      state: 'unreadable',
      file: '.kepler/overlay.v1.yaml',
      target: null,
      degreesJoints: [],
      meshScales: [],
      sentence: `The physical overlay .kepler/overlay.v1.yaml cannot be read (${error instanceof Error ? error.message : 'invalid file'}), so its fixes are not applied.`,
    };
  }
  for (const entry of [...manifests.unknowns, ...assets.report.unknowns]) unknowns.set(entry.id, entry);
  for (const entry of [...manifests.diagnostics, ...assets.report.diagnostics]) diagnostics.set(entry.id, entry);
  // The physical invariants are part of the same panel and the same Monaco markers: a discovered
  // embodiment is checked here, so a lie is a finding beside the file that declares it.
  for (const embodiment of assets.embodiments) {
    for (const finding of checkInvariants({ embodiment }).findings) {
      const at = finding.evidence === null ? 'unknown' : `${finding.evidence.file}:${finding.evidence.line}`;
      diagnostics.set(`invariant:${finding.code}:${at}:${finding.subject}`, {
        id: `invariant:${finding.code}:${at}:${finding.subject}`,
        status: 'found',
        evidence: finding.evidence === null ? [] : [{ file: finding.evidence.file, line: finding.evidence.line }],
        reason: finding.sentence,
        subject: finding.subject,
        code: finding.code,
        severity: finding.severity,
        message: finding.sentence,
        ...(finding.code === 'UNITS_SUSPECT_DEGREES'
          ? { physicalFix: { kind: 'joint-angle-unit' as const, joint: finding.subject, unit: 'deg' as const } }
          : finding.code === 'MESH_SCALE_OFF_BY_1000'
            ? (() => {
                const reference = assets.embodiments
                  .flatMap((candidate) => candidate.links.flatMap((link) => link.visuals.concat(link.collisions)
                    .filter((shape) => shape.provenance.file === finding.evidence?.file && (shape.name === finding.subject.split('/').at(-1) || shape.geometry.kind === 'mesh' && shape.geometry.file === finding.subject))
                    .filter((shape) => shape.geometry.kind === 'mesh')
                    .map((shape) => ({ link: link.name, mesh: shape.geometry.kind === 'mesh' ? shape.geometry.file : '' }))))[0];
                return reference === undefined ? {} : {
                  meshReference: reference,
                  physicalFix: { kind: 'mesh-scale' as const, ...reference, scale: [0.001, 0.001, 0.001] as const },
                };
              })()
            : {}),
      });
    }
  }
  if (overlay.state === 'unreadable') {
    diagnostics.set('overlay:unreadable', {
      id: 'overlay:unreadable',
      status: 'found',
      evidence: [],
      reason: overlay.sentence,
      code: 'OVERLAY_UNREADABLE',
      severity: 'warning',
      message: overlay.sentence,
      ...(overlay.file === null ? {} : { subject: overlay.file }),
    });
  }
  /** A finding the overlay has already fixed is settled; every other diagnostic is left untouched. */
  if (overlay.state === 'present') {
    for (const [id, entry] of diagnostics) {
      if (overlaySettles(entry, overlay)) diagnostics.delete(id);
    }
  }
  const skipped = [...new Set([...manifests.bounds.skipped, ...assets.report.bounds.skipped])];
  const report: WorkspaceReport = {
    ...assets.report,
    generatedAt: new Date().toISOString(),
    commands: manifests.commands,
    unknowns: [...unknowns.values()],
    diagnostics: [...diagnostics.values()],
    bounds: {
      filesScanned: manifests.bounds.filesScanned + assets.report.bounds.filesScanned,
      filesSkipped: manifests.bounds.filesSkipped + assets.report.bounds.filesSkipped,
      bytesRead: manifests.bounds.bytesRead + assets.report.bounds.bytesRead,
      seconds: Math.round((manifests.bounds.seconds + assets.report.bounds.seconds) * 100) / 100,
      skipped,
      cancelled: manifests.bounds.cancelled || assets.report.bounds.cancelled,
    },
  };
  return { report, embodiments: assets.embodiments };
}