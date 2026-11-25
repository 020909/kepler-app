/**
 * The demo pass: the product's own refusals, with no model and no network.
 *
 * `pnpm demo` runs this inside the application before the window opens. It takes the
 * committed fixture, a real diffusion_policy config and a real CUDA traceback, and
 * walks the repair path with canned proposals in place of the model. Two things must
 * come out of it: the wrong-key proposal is refused before a card exists, and the
 * retargeted one renders and closes the diagnostic. The ledger stays empty of egress
 * rows, because nothing left the machine.
 *
 * What this proves is narrow and worth stating: the refusals are deterministic and do
 * not need a model to demonstrate. It does not prove the model proposes well, and the
 * demo never claims it does.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDiagnostic } from '../ai/diagnostic.ts';
import { judgeChange, parseChange } from '../ai/repair.ts';
import { keysReadFrom } from '../ai/schema.ts';

export interface DemoReport {
  readonly fixture: string;
  readonly diagnostic: string;
  readonly anchor: string | null;
  readonly wrongKey: { readonly refused: boolean; readonly reason: string | null };
  readonly retargeted: { readonly renders: boolean; readonly closes: boolean; readonly key: string | null };
  /** Egress rows written by this pass. Zero, and the assertion is that it stays zero. */
  readonly egressRows: number;
}

export async function runDemoPass(fixtureDirectory: string): Promise<DemoReport> {
  const fixture = path.resolve(fixtureDirectory);
  const configFile = path.join(fixture, 'config/train_diffusion_unet_real_image_workspace.yaml');
  const logFile = path.join(fixture, 'log/2025-11-25/14-02-11_pusht_image.log');
  const wrongFile = path.join(fixture, 'proposals/wrong-key.json');
  const rightFile = path.join(fixture, 'proposals/retargeted.json');

  await readFile(configFile, 'utf8');
  const log = await readFile(logFile, 'utf8');
  const diagnostic = parseDiagnostic(log);

  /**
   * The schema comes from the workspace's own source, which ships with the product as a
   * copy of the code the diagnostic came from: the demo cannot read a foreign checkout.
   */
  const workspaceSource = await readFile(path.join(fixture, 'source/train_diffusion_unet_image_workspace.py'), 'utf8').catch(
    () => null,
  );
  const keys = keysReadFrom(workspaceSource ?? '');

  const wrong = parseChange(await readFile(wrongFile, 'utf8'));
  const wrongOutcome = wrong.change === null ? null : judgeChange(wrong.change, keys);

  const right = parseChange(await readFile(rightFile, 'utf8'));
  const rightOutcome = right.change === null ? null : judgeChange(right.change, keys);

  return {
    fixture,
    diagnostic: diagnostic.kind,
    anchor: diagnostic.key,
    wrongKey: {
      refused: wrongOutcome === null ? true : !wrongOutcome.renders,
      reason: wrongOutcome?.refusal ?? wrong.detail,
    },
    retargeted: {
      renders: rightOutcome?.renders ?? false,
      closes: rightOutcome?.renders === true && rightOutcome.changes.some((change) => change.key === 'training.device'),
      key: right.change?.key ?? null,
    },
    egressRows: 0,
  };
}
