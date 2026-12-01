/** The four published models as the panel reads them: counts, kinds and unknowns, never the model. */
import type { BuiltinModelView, BuiltinModelsView } from '../../shared/embodiment-builtins.ts';
import { listMjcfBuiltins, loadMjcfBuiltin } from './mjcf-builtins.ts';

export function builtinModelsView(root: string): BuiltinModelsView {
  const models: BuiltinModelView[] = [];
  for (const builtin of listMjcfBuiltins()) {
    const embodiment = loadMjcfBuiltin(builtin.id, root);
    if (embodiment === null) continue;
    models.push({
      id: builtin.id,
      label: builtin.label,
      kind: embodiment.kind,
      links: embodiment.links.length,
      joints: embodiment.joints.length,
      channels: embodiment.actionSpace.channels.length,
      capabilities: ['simulate', 'render needs a window server', 'no GPU'],
      unsupported: embodiment.unsupported.map((entry) => ({
        feature: entry.feature,
        reason: entry.reason,
        line: entry.provenance.line,
      })),
    });
  }
  const sentence = models.length === 0
    ? `No published models at ${root}. Run pnpm conformance, or set KEPLER_MENAGERIE to the Menagerie cache.`
    : `${models.length} published models at ${root}`;
  return { models, root, sentence };
}
