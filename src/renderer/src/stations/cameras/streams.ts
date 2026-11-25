import type { DatasetIndex, Episode } from '../../../../shared/lerobot';
import type { WallStream } from './CameraWall';

/**
 * Where a camera's pixels come from.
 *
 * A LeRobot v3 recording keeps one file per camera per chunk, with every episode
 * of that chunk concatenated inside it, and the episode metadata says where each
 * episode starts. So a tile's source is a path and an offset inside it, which is
 * the whole reason the wall can seek by camera rather than by file.
 */

/** `videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4` filled in. */
export function videoFileFor(
  template: string,
  key: string,
  chunkIndex: number,
  fileIndex: number,
): string {
  return template
    .replace('{video_key}', key)
    .replace('{chunk_index:03d}', String(chunkIndex).padStart(3, '0'))
    .replace('{file_index:03d}', String(fileIndex).padStart(3, '0'));
}

/**
 * A folder on disk to a URL a video element can load. The reader hands over an
 * absolute path; a relative one cannot be resolved in the renderer, which is why
 * it is anchored at the file system root rather than guessed at under a home
 * directory the renderer does not know.
 */
export function fileUrl(root: string, relative: string): string {
  const base = root.startsWith('/') ? root : `/${root}`;
  return `file://${base.replace(/\/$/, '')}/${relative}`;
}

/** The streams of one episode, in the order the dataset lists its cameras. */
export function streamsForEpisode(
  index: DatasetIndex,
  episode: Episode,
  options: { url?: (root: string, relative: string) => string } = {},
): WallStream[] {
  const template = index.info.videoPath;
  if (template === null) {
    return [];
  }
  const url = options.url ?? fileUrl;
  const streams: WallStream[] = [];
  for (const key of index.info.videoKeys) {
    const span = episode.videos[key];
    if (!span) {
      continue;
    }
    const relative = videoFileFor(template, key, span.chunkIndex, span.fileIndex);
    const feature = index.info.features[key];
    const shape = feature?.shape ?? [];
    streams.push({
      id: `${episode.index}:${key}`,
      name: key.replace('observation.images.', ''),
      src: url(index.root, relative),
      fromSeconds: span.fromTimestamp,
      fps: index.info.fps,
      width: typeof shape[0] === 'number' ? shape[0] : 0,
      height: typeof shape[1] === 'number' ? shape[1] : 0,
    });
  }
  return streams;
}

/**
 * Streams named by the capture harness, which has files but no dataset folder:
 * `#wall=name:path:fps:width:height,name:path:fps:width:height`. The size is
 * optional but matters: the governor prices a tile at the pixels it decodes, so
 * a harness that leaves it out gets a report of zero megapixels a second and a
 * budget line that means nothing. Nothing in the application reads this.
 */
export function capturedStreams(hash: string): WallStream[] | null {
  const spec = new URLSearchParams(hash.replace(/^#/, '')).get('wall');
  if (!spec) {
    return null;
  }
  return spec.split(',').filter(Boolean).map((entry, at) => {
    const [name = `cam ${at + 1}`, path = '', fps = '10', width = '', height = ''] =
      entry.split(':');
    return {
      id: `capture-${at}`,
      name,
      src: path.startsWith('file://') ? path : `file://${path}`,
      fromSeconds: 0,
      fps: Number(fps) || 10,
      width: Number(width) || 0,
      height: Number(height) || 0,
    };
  });
}
