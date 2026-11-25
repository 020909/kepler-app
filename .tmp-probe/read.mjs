import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { auditDataset } from '../src/main/audit/index.ts';
const root = '/tmp/kepler-ws-probe/dataset';
const index = await readDatasetIndex(root);
console.log('episodes', index.episodes.length, 'tasks', index.tasks, 'dataFiles', index.dataFiles);
const report = await auditDataset({ root });
console.log('audit episodes', report.episodes, 'of', report.totalEpisodes, 'complete', report.complete, 'frames', report.frames);
console.log('flags', report.flags.length, JSON.stringify(report.byKind));
console.log(report.flags.slice(0, 3).map((f) => `${f.kind} ep${f.episode} f${f.frame}: ${f.detail}`));
