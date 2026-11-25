// @vitest-environment node
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { anchorFor, closesDiagnostic, parseDiagnostic } from '../src/main/ai/diagnostic.ts';
import { judgeChange, parseChange, repair } from '../src/main/ai/repair.ts';
import { checkKey, keysReadFrom } from '../src/main/ai/schema.ts';
import { actionState, repairAcceptance } from '../src/shared/repair.ts';
import { propose, ActionRefusal } from '../src/main/ai/action.ts';
import { Ledger } from '../src/main/ai/ledger.ts';
import type { RefusalClass, RepairCounts } from '../src/shared/repair.ts';

const HOME = process.env['HOME'] ?? '';
const REAL_CONFIG = path.join(
  HOME,
  '.capy/work/kepl65/dp/diffusion_policy/config/train_diffusion_unet_real_image_workspace.yaml',
);
const REAL_TARGET = path.join(
  HOME,
  '.capy/work/kepl65/dp/diffusion_policy/workspace/train_diffusion_unet_image_workspace.py',
);
const REAL_POLICY = path.join(HOME, '.capy/work/kepl65/dp/diffusion_policy/policy/diffusion_unet_image_policy.py');
const OOM =
  'torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 2.00 GiB (GPU 0; 8.00 GiB total capacity)';
const hasReal = await access(REAL_CONFIG).then(
  () => true,
  () => false,
);

const CUDA =
  'RuntimeError: Expected all tensors to be on the same device, but found at least two devices, cuda:0 and cpu!';

const WORKSPACE_SOURCE = `
class TrainDiffusionUnetImageWorkspace(BaseWorkspace):
    def __init__(self, cfg, output_dir=None):
        super().__init__(cfg, output_dir=output_dir)
        seed = cfg.training.seed
        torch.manual_seed(seed)
        self.model = hydra.utils.instantiate(cfg.policy)
        if cfg.training.use_ema:
            self.ema_model = copy.deepcopy(self.model)
        dataset = hydra.utils.instantiate(cfg.task.dataset)
        device = torch.device(cfg.training.device)
        train_dataloader = DataLoader(dataset, **cfg.dataloader)
        val_dataloader = DataLoader(val_dataset, **cfg.val_dataloader)
`;

const POLICY_SOURCE = `
class DiffusionUnetImagePolicy(BaseImagePolicy):
    def __init__(self, shape_meta, noise_scheduler, horizon, n_action_steps, obs_encoder, device='cuda'):
        self.device = torch.device(device)
        self.horizon = cfg.horizon
`;

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-repair-'));
  await writeFile(
    path.join(workspace, 'config.yaml'),
    'name: train\nhorizon: 16\nbatch_size: 64\ntraining:\n  seed: null\npolicy:\n  device: cpu\n',
  );
  await writeFile(path.join(workspace, 'target.py'), WORKSPACE_SOURCE);
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('reading a diagnostic', () => {
  it('sees a device mismatch and names the key it is about', () => {
    const diagnostic = parseDiagnostic(CUDA);
    expect(diagnostic.kind).toBe('device-mismatch');
    expect(diagnostic.key).toBe('device');
    expect(diagnostic.expected).toBe('cuda');
  });

  it('sees an extra key and names the typo', () => {
    const diagnostic = parseDiagnostic(
      'ValidationError: 1 validation error for TrainDiffusionUnetImageWorkspace\nbatch_sise\n  Extra inputs are not permitted [type=extra_forbidden]',
    );
    expect(diagnostic.kind).toBe('extra-key');
  });

  it('sees a missing key and names it', () => {
    const diagnostic = parseDiagnostic(
      "omegaconf.errors.ConfigAttributeError: Missing key seed\n    full_key: training.seed",
    );
    expect(diagnostic.kind).toBe('missing-key');
    expect(diagnostic.key).toBe('training.seed');
  });
});

describe('the keys the code reads', () => {
  it('are the cfg paths in the source, with their prefixes', () => {
    const keys = keysReadFrom(WORKSPACE_SOURCE);
    expect(keys.has('training.seed')).toBe(true);
    expect(keys.has('training')).toBe(true);
    expect(keys.has('policy')).toBe(true);
    expect(keys.has('device')).toBe(false);
  });

  it('suggests the key the code reads when the proposal is a typo', () => {
    const keys = keysReadFrom(WORKSPACE_SOURCE);
    const check = checkKey('training.sede', keys);
    expect(check.known).toBe(false);
    expect(check.suggestion).toBe('training.seed');
  });
});

describe('the card', () => {
  it('never renders for a key the code does not read, and says what it does read', () => {
    const keys = keysReadFrom(WORKSPACE_SOURCE);
    const outcome = judgeChange({ key: 'training.sede', from: null, to: '42' }, keys);
    expect(outcome.renders).toBe(false);
    expect(outcome.changes).toEqual([]);
    expect(outcome.refusal).toMatch(/refused before the card rendered/);
    expect(outcome.refusal).toMatch(/it reads training.seed/);
  });

  it('renders for a key the code reads', () => {
    const keys = keysReadFrom(WORKSPACE_SOURCE);
    const outcome = judgeChange({ key: 'training.seed', from: null, to: '42' }, keys);
    expect(outcome.renders).toBe(true);
    expect(outcome.refusal).toBeNull();
    expect(outcome.verdicts).toHaveLength(1);
  });
});

describe('the twenty hand written cases', () => {
  it('splits into ten the rule refused, seven the validator refused and three offered and closed', async () => {
    const fixture = JSON.parse(await readFile('fixtures/repair-cases.json', 'utf8')) as {
      cases: { id: string; diagnostic: string; answer: string; expected: string }[];
    };
    const keys = keysReadFrom(WORKSPACE_SOURCE);
    const refusedByRule: Partial<Record<RefusalClass, number>> = {};
    let offered = 0;
    let accepted = 0;
    let closed = 0;

    for (const testCase of fixture.cases) {
      const diagnostic = parseDiagnostic(testCase.diagnostic);
      const anchor = anchorFor(diagnostic);
      if (!anchor.anchorable) {
        const reason = anchor.reason!;
        refusedByRule[reason] = (refusedByRule[reason] ?? 0) + 1;
        expect(testCase.expected, testCase.id).toBe(reason);
        continue;
      }
      const { change } = parseChange(testCase.answer);
      const outcome = change === null ? null : judgeChange(change, keys);
      if (outcome === null || !outcome.renders) {
        const reason: RefusalClass = outcome === null ? 'unparseable-proposal' : 'illegal-key';
        refusedByRule[reason] = (refusedByRule[reason] ?? 0) + 1;
        expect(testCase.expected, testCase.id).toBe(reason);
        continue;
      }
      offered += 1;
      expect(testCase.expected, testCase.id).toBe('accepted');
      accepted += 1;
      if (closesDiagnostic(diagnostic, outcome.changes)) closed += 1;
    }

    expect(offered).toBe(3);
    expect(accepted).toBe(3);
    expect(closed).toBe(3);
    expect(refusedByRule).toEqual({ 'no-anchorable-value': 10, 'illegal-key': 6, 'unparseable-proposal': 1 });
  });

  it('will not retire an action on two offers, and says so in those words', () => {
    const counts: RepairCounts = {
      cases: 20,
      refusedByRule: { 'no-anchorable-value': 10, 'illegal-key': 7, 'unparseable-proposal': 1 },
      offered: 2,
      accepted: 2,
      closed: 2,
    };
    const acceptance = repairAcceptance('config-repair', counts);
    expect(acceptance.refused).toBe(18);
    expect(acceptance.judged).toBe(false);
    expect(acceptance.acceptRate).toBe(1);
    expect(acceptance.line).toBe('config-repair: offered 2 of 20, too few to judge');
    expect(acceptance.closureLine).toBe(
      'config-repair: 2 of 2 accepted proposals closed the diagnostic (100%)',
    );
  });

  it('retires an action that is offered twenty times and kept twice', () => {
    const acceptance = repairAcceptance('config-repair', {
      cases: 40,
      refusedByRule: { 'no-anchorable-value': 20 },
      offered: 20,
      accepted: 2,
      closed: 1,
    });
    expect(acceptance.judged).toBe(true);
    expect(acceptance.line).toBe(
      'config-repair: 2 of 20 offered accepted (10%), under the 15% floor, so it demotes itself',
    );
    expect(acceptance.closureLine).toBe(
      'config-repair: 1 of 2 accepted proposals closed the diagnostic (50%)',
    );
  });

  /**
   * The sentence may only claim what the code did. For a while it claimed a demotion that
   * nothing acted on, and this is the assertion that would have caught it: whenever the line
   * says "it demotes itself", the state the proposal path reads says `demoted` too.
   */
  it('says it demotes itself exactly when the action is demoted', () => {
    const cases: { offered: number; accepted: number }[] = [];
    for (const offered of [0, 1, 19, 20, 40, 100]) {
      for (const accepted of [0, 1, 2, 3, 5, 10, 20, 40, 100]) {
        if (accepted <= offered) cases.push({ offered, accepted });
      }
    }
    for (const { offered, accepted } of cases) {
      const acceptance = repairAcceptance('config-repair', {
        cases: offered + 5,
        refusedByRule: {},
        offered,
        accepted,
        closed: accepted,
      });
      const claims = acceptance.line.includes('demotes itself');
      expect(claims, `offered ${offered}, accepted ${accepted}: ${acceptance.line}`).toBe(
        actionState(acceptance) === 'demoted',
      );
    }
  });

  it('stops offering once the floor is crossed, and does not re-enable on a restart', async () => {
    const file = path.join(workspace, 'ledger.db');
    const ledger = new Ledger(file);
    for (let at = 0; at < 20; at += 1) {
      const proposal = ledger.recordProposal({
        action: 'config-repair',
        provider: 'ollama',
        model: 'qwen2.5-coder:1.5b',
        selection: 'fixture',
        inputHash: `hash-${at}`,
        output: 'training.device',
        verdicts: [],
        payloadClass: 'numeric',
      });
      ledger.recordDisposition({
        proposalId: proposal.id,
        kind: at === 0 ? 'accepted' : 'rejected',
      });
    }
    expect(ledger.repairCounts('config-repair')).toMatchObject({ cases: 20, offered: 20, accepted: 1 });
    ledger.close();

    const reopened = new Ledger(file);
    const acceptance = repairAcceptance('config-repair', reopened.repairCounts('config-repair'));
    expect(actionState(acceptance)).toBe('demoted');

    /**
     * The mechanism, not the sentence: a demoted action refuses before it assembles a
     * payload, writes a row or opens a socket, and it refuses with the acceptance line so
     * the slot has something true to print where the card would have been.
     */
    const refusal = await propose({
      ledger: reopened,
      action: 'config-repair',
      provider: 'ollama',
      model: 'qwen2.5-coder:1.5b',
      baseUrl: null,
      account: 'ollama',
      policy: { ceiling: 'numeric' },
      selection: 'fixture',
      body: 'the diagnostic',
    }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(ActionRefusal);
    expect((refusal as ActionRefusal).code).toBe('demoted');
    expect((refusal as ActionRefusal).message).toBe(acceptance.line);
    reopened.close();
  });

  it('keeps an action above the floor, and separates kept from closed', () => {
    const acceptance = repairAcceptance('config-repair', {
      cases: 30,
      refusedByRule: { 'no-anchorable-value': 8, 'illegal-key': 2 },
      offered: 20,
      accepted: 9,
      closed: 4,
    });
    expect(acceptance.line).toBe('config-repair: 9 of 20 offered accepted (45%), above the floor');
    expect(acceptance.closureLine).toBe(
      'config-repair: 4 of 9 accepted proposals closed the diagnostic (44%)',
    );
  });
});

describe('the recorded model miss: a leaf where the path was needed', () => {
  it('is refused, suggests the path, and the retargeted change closes the diagnostic', async () => {
    const source = await readFile('fixtures/demo/source/train_diffusion_unet_image_workspace.py', 'utf8');
    const keys = keysReadFrom(source);
    const diagnostic = parseDiagnostic(CUDA);

    /**
     * The verbatim answer `qwen2.5-coder:1.5b` gave on 25 November for the CUDA
     * diagnostic, with `training.device` in the key list it was shown: the leaf, not the
     * path. This is the product's whole reason for existing, recorded as a case.
     */
    const recorded = parseChange('{"key":"device","to":"cuda"}');
    const refused = judgeChange(recorded.change!, keys);
    expect(refused.renders).toBe(false);
    expect(refused.refusal).toMatch(/it reads training\.device/);

    const suggestion = /it reads ([\w.]+)/.exec(refused.refusal ?? '')?.[1] ?? null;
    expect(suggestion).toBe('training.device');

    const retargeted = judgeChange({ key: suggestion!, from: null, to: 'cuda' }, keys);
    expect(retargeted.renders).toBe(true);
    expect(closesDiagnostic(diagnostic, retargeted.changes)).toBe(true);
  });
});

describe('the anchor rule', () => {
  it('offers nothing when a diagnostic names no key', () => {
    const anchor = anchorFor(parseDiagnostic(OOM));
    expect(anchor).toEqual({ anchorable: false, value: null, reason: 'no-anchorable-value' });
  });

  it('anchors a device mismatch on the device key', () => {
    expect(anchorFor(parseDiagnostic(CUDA))).toEqual({ anchorable: true, value: 'device', reason: null });
  });

  it('refuses a diagnostic that names two different keys', () => {
    const anchor = anchorFor(
      parseDiagnostic("ValidationError: Extra inputs are not permitted for batch_size\nMissing key seed\nfull_key: training.seed"),
    );
    expect(anchor.anchorable).toBe(false);
    expect(anchor.reason).toBe('ambiguous-anchor');
  });
});

describe.skipIf(!hasReal)('a real diffusion_policy config with a CUDA diagnostic', () => {
  it('refuses the wrong key before the card renders, and a correct claim closes the error', async () => {
    const diagnostic = parseDiagnostic(CUDA);

    const wrong = await repair({
      configFile: REAL_CONFIG,
      targetFile: REAL_TARGET,
      diagnostic,
      propose: async () => '{"key":"training.devcie","to":"cuda","why":"typo"}',
    });
    expect(wrong.outcome.renders).toBe(false);
    expect(wrong.outcome.refusal).toMatch(/refused before the card rendered/);

    const right = await repair({
      configFile: REAL_CONFIG,
      targetFile: REAL_TARGET,
      diagnostic,
      propose: async () => '{"key":"training.device","to":"cuda","why":"the workspace moves the model to cfg.training.device"}',
    });
    expect(right.outcome.renders).toBe(true);
    expect(right.outcome.closes).toBe(true);
    expect(right.payload).toContain('training.device');
    expect(right.payload).not.toContain('/Users/');
  }, 30_000);
});
