import type { AuditReport } from '../../../../shared/audit';

/**
 * A recorded audit for the demo's beat: the planted cluster the specification
 * names, a wrist camera that stalls across the grasp over episodes 74 to 91,
 * beside the checks that found single episodes.
 */
export const DEMO_AUDIT: AuditReport = {
  episodes: 1693,
  totalEpisodes: 1693,
  complete: true,
  frames: 96_501,
  elapsedMs: 8_400,
  flags: [
    ...Array.from({ length: 21 }, (_, at) => ({
      kind: 'stall' as const,
      episode: 74 + at,
      frame: 312 + at,
      detail: 'a camera presents no new frame for 12 frames across the grasp',
      evidence: { stallFrames: 12, camera: 'observation.images.image' },
    })),
    {
      kind: 'duplicate-initial-state' as const,
      episode: 62,
      frame: 0,
      detail: 'the initial state matches episode 41',
      evidence: { matchedWith: 41 },
    },
    {
      kind: 'skew' as const,
      episode: 88,
      frame: 204,
      detail: 'two cameras disagree by 41 ms',
      evidence: { skewMs: 41 },
    },
  ],
  byKind: {
    cadence: 0,
    skew: 1,
    'joint-range': 0,
    'joint-limit': 0,
    'duplicate-initial-state': 1,
    resolution: 0,
    stall: 21,
    'chunk-seam': 0,
    'action-lag': 0,
  },
};
