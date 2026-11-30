#!/usr/bin/env node
/**
 * A sentence in, a scene and two hundred demonstrations out.
 *
 *   node --experimental-strip-types scripts/generate-demo.ts \
 *     --sentence "a table, a drawer and a red cup — pick up the red cup and put it in the drawer" \
 *     --episodes 200 --seed 41 --out <folder>
 *
 * What it does, in the order the plan does it:
 *
 * 1. The sentence resolves to a **plan** — intent in JSON, with every number nobody measured listed
 *    as an assumption beside the object it belongs to.
 * 2. Deterministic code compiles the plan to an **MJCF scene**, and the file is written beside the
 *    dataset so a person can open it. The compiler's fitability check runs before the build: a cup
 *    the jaw cannot hold is a warning with both numbers in it, not a scene that trains anyway. When
 *    `--mujoco <interpreter>` names a python with the pinned MuJoCo, the file is opened by MuJoCo
 *    itself and the bodies, geoms, actuators and the drawer's joint are printed — a scene this
 *    build's compiler wrote is not evidence until the simulator it targets has loaded it.
 * 3. The scripted controller generates the episodes, sampled over declared ranges, and the report
 *    prints the ranges and what the draw actually covered.
 * 4. The dataset is written in the format the record reads, **labelled as generated** in its own
 *    metadata, and then read back through the product's reader and the product's audit — the same
 *    functions the window calls, not a copy in the script.
 *
 * The exit code is the audit's verdict: flags mean the generator produced data its own gates
 * reject, and the rule is that the generator is wrong rather than the gates.
 */
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { auditDataset } from '../src/main/audit/index.ts';
import { generateDemonstrations, GENERATOR, rowsOf, VARIATION } from '../src/main/generate/index.ts';
import { hashBytes } from '../src/main/hashing/blake3.ts';
import { readDatasetIndex, verifyDataset } from '../src/main/lerobot/index.ts';
import { writeGeneratedDataset } from '../src/main/lerobot/write.ts';
import { planFromSentence, assumptionsLine, assumptionLine, stableJson } from '../src/shared/scene.ts';
import { compileScene } from '../src/shared/scene-compile.ts';
import { SO101_JOINTS, SO101_PROXIES } from '../src/renderer/src/stations/spatial/so101.ts';
import { DEMO_FPS, DEMO_FRAMES, CONTROLLER } from '../src/main/generate/index.ts';
import type { GeneratedProvenance } from '../src/shared/lerobot.ts';

interface Arguments {
  readonly sentence: string;
  readonly episodes: number;
  readonly seed: number;
  readonly out: string;
  /** A python that has the pinned MuJoCo, or null to skip the compile check. */
  readonly mujoco: string | null;
}

const DEFAULT_SENTENCE = 'a table, a drawer and a red cup. pick up the red cup and put it in the drawer.';

function parseArguments(argv: readonly string[]): Arguments {
  const value = (name: string, fallback: string): string => {
    const at = argv.indexOf(`--${name}`);
    return at === -1 ? fallback : (argv[at + 1] ?? fallback);
  };
  return {
    sentence: value('sentence', DEFAULT_SENTENCE),
    episodes: Number(value('episodes', '200')),
    seed: Number(value('seed', '41')),
    out: path.resolve(value('out', 'renders/generated-demo')),
    mujoco: argv.includes('--mujoco') ? value('mujoco', '') : null,
  };
}

const args = parseArguments(process.argv.slice(2));
const report: string[] = [];

function line(text: string): void {
  report.push(text);
  process.stdout.write(`${text}\n`);
}

function section(title: string): void {
  line('');
  line(title);
}

section('the sentence');
const reading = planFromSentence(args.sentence);
line(`  "${args.sentence}"`);
line(`  names ${reading.found.length === 0 ? 'nothing' : reading.found.join(', ')}`);
if (reading.refusal !== null) {
  line(`  refused: ${reading.refusal.sentence}`);
  process.exitCode = 1;
} else {
  const plan = reading.plan;
  if (plan === null) throw new Error('a reading with no refusal and no plan');
  for (const object of plan.objects) {
    line(`  ${object.id.padEnd(8)} ${object.prim.padEnd(5)} at ${object.at.map((value) => value.toFixed(3)).join(', ')}${object.joint === undefined || object.joint === null ? '' : ` · ${object.joint.type} ${object.joint.range[0]}..${object.joint.range[1]} m`}`);
  }
  if (plan.task === null) {
    line('  no task clause, so this is a scene and not a demonstration');
  } else {
    line(`  task: ${plan.task.instruction}`);
    line(`  success: the object's centroid inside ${plan.task.success.object}'s interior, read from its joint`);
  }

  const arm = { joints: SO101_JOINTS, proxies: SO101_PROXIES, base: plan.robot.base };
  const compiled = compileScene(plan, arm);
  const planJson = `${JSON.stringify(plan, null, 2)}\n`;

  section('what the scene assumes');
  for (const assumption of compiled.assumed) {
    line(`  ${assumptionLine(assumption).padEnd(34)} ${assumption.because}`);
  }
  line(`  ${assumptionsLine(compiled.assumed)}`);
  if (compiled.warnings.length > 0) {
    section('what the scene refuses to hide');
    for (const warning of compiled.warnings) line(`  warning: ${warning}`);
  } else {
    line('  fitability: every grasped object fits the jaw');
  }

  const planHash = `b3:${await hashBytes(Buffer.from(stableJson(plan), 'utf8'))}`;
  const mjcfHash = `b3:${await hashBytes(Buffer.from(compiled.xml, 'utf8'))}`;
  await mkdir(args.out, { recursive: true });
  await writeFile(path.join(args.out, 'scene.mjcf'), compiled.xml);
  await writeFile(path.join(args.out, 'scene.plan.json'), planJson);
  section('the scene');
  line(`  ${path.join(args.out, 'scene.mjcf')}`);
  line(`  ${compiled.xml.length} bytes · ${compiled.bodies.length} bodies · ${mjcfHash}`);
  line(`  plan ${planHash}`);

  if (args.mujoco !== null) {
    section('the simulator opens it');
    const probe = [
      'import json, sys, mujoco',
      'model = mujoco.MjModel.from_xml_path(sys.argv[1])',
      'data = mujoco.MjData(model)',
      'mujoco.mj_forward(model, data)',
      'names = [mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_JOINT, j) for j in range(model.njnt)]',
      'drawer = names.index("drawer_slide")',
      'print(json.dumps({',
      '  "version": mujoco.__version__,',
      '  "bodies": int(model.nbody),',
      '  "geoms": int(model.ngeom),',
      '  "actuators": int(model.nu),',
      '  "joints": [name for name in names if name is not None],',
      '  "drawerRange": [float(v) for v in model.jnt_range[drawer]],',
      '}))',
    ].join('\n');
    try {
      const run = await promisify(execFile)(args.mujoco, ['-c', probe, path.join(args.out, 'scene.mjcf')], {
        timeout: 300_000,
      });
      const parsed = JSON.parse(run.stdout.trim().split('\n').pop() ?? '{}') as {
        version: string;
        bodies: number;
        geoms: number;
        actuators: number;
        joints: string[];
        drawerRange: [number, number];
      };
      line(`  MuJoCo ${parsed.version} loaded it: ${parsed.bodies} bodies, ${parsed.geoms} geoms, ${parsed.actuators} actuators`);
      line(`  joints: ${parsed.joints.join(', ')}`);
      line(`  the drawer is a slide joint whose range is ${parsed.drawerRange[0]}..${parsed.drawerRange[1]} m`);
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      line(`  refused by MuJoCo: ${said.split('\n').slice(0, 4).join(' ')}`);
      process.exitCode = 1;
    }
  }

  section(`the episodes, seed ${args.seed}`);
  line(`  ${args.episodes} episodes · ${DEMO_FRAMES} frames at ${DEMO_FPS} Hz · controller ${CONTROLLER}`);
  line('  declared ranges:');
  for (const axis of [VARIATION.cupX, VARIATION.cupY, VARIATION.drawerOpen]) {
    line(`    ${axis.name.padEnd(16)} ${axis.low.toFixed(3)} .. ${axis.high.toFixed(3)} ${axis.unit}`);
  }
  for (const axis of VARIATION.start) {
    line(`    ${axis.name.padEnd(16)} ${axis.low.toFixed(2)} .. ${axis.high.toFixed(2)} ${axis.unit}`);
  }
  line(`    place offset       ±${(VARIATION.placeOffsetM * 1000).toFixed(0)} mm inside the container`);

  const generated = generateDemonstrations({ plan, episodes: args.episodes, seed: args.seed });
  line('');
  line('  covered:');
  for (const coverage of generated.coverage) {
    line(
      `    ${coverage.axis.name.padEnd(16)} ${coverage.observedLow.toFixed(3)} .. ${coverage.observedHigh.toFixed(3)} ${coverage.axis.unit} · ${coverage.strataHit} of ${coverage.strata} tenths hit`,
    );
  }
  line(`  reach: worst miss ${(generated.reach.worstPositionM * 1000).toFixed(1)} mm, ${(generated.reach.worstAxisRad * (180 / Math.PI)).toFixed(1)} degrees`);
  line(`  refused samples: ${generated.refused} (a draw outside the arm's reach is drawn again, never clamped)`);
  line(`  success: ${generated.success.succeeded} of ${generated.success.total} crossed the scene's predicate`);

  const provenance: GeneratedProvenance = {
    kind: 'generated',
    generator: GENERATOR,
    generatorVersion: 1,
    sampling: 'scripted-kinematic',
    controller: CONTROLLER,
    seed: args.seed,
    episodes: generated.episodes.length,
    state: `${DEMO_FPS} Hz joint state and action: the commanded pose, carried kinematically. No dynamics, no contact, no slip; observation.cup and observation.drawer carry the scene's ground truth.`,
    scene: {
      sentence: plan.sentence,
      planHash,
      mjcfHash,
      assumed: generated.assumed,
      warnings: generated.warnings,
    },
    variation: generated.coverage.map((coverage) => ({
      name: coverage.axis.name,
      unit: coverage.axis.unit === 'rad' ? 'rad' : 'm',
      low: coverage.axis.low,
      high: coverage.axis.high,
      observedLow: coverage.observedLow,
      observedHigh: coverage.observedHigh,
      strataHit: coverage.strataHit,
      strata: coverage.strata,
    })),
    success: generated.success,
    reach: generated.reach,
  };

  const root = path.join(args.out, 'dataset');
  section('the dataset');
  const written = await writeGeneratedDataset({
    root,
    robotType: 'so101',
    task: plan.task?.instruction ?? plan.sentence,
    fps: DEMO_FPS,
    jointNames: SO101_JOINTS.map((joint) => joint.name),
    episodes: generated.episodes.map(rowsOf),
    provenance,
  });
  line(`  ${written.root}`);
  line(`  ${written.bytes} bytes in ${written.files.length} files · labelled ${provenance.kind} · ${provenance.sampling} · ${provenance.controller}`);

  section('read back through the product');
  const index = await readDatasetIndex(root);
  line(`  ${index.episodes.length} episodes · ${index.info.totalFrames} frames · ${index.info.fps} fps · ${index.info.robotType}`);
  line(`  ${index.info.generated === null ? 'NOT LABELLED GENERATED' : `generated ${index.info.generated.sampling} · ${index.info.generated.controller} · seed ${index.info.generated.seed}`}`);
  const verified = await verifyDataset(root);
  line(`  verify: ${verified.checks.filter((check) => check.ok).length} of ${verified.checks.length} checks ok`);
  for (const check of verified.checks) {
    if (!check.ok) line(`    ${check.name}: expected ${check.expected}, read ${check.actual}`);
  }

  section('the repo’s own quality checks');
  const audit = await auditDataset({ root, budgetMs: 60_000 });
  const ran = (Object.entries(audit.byKind) as [string, number][]).filter(([, count]) => count > 0);
  line(`  read ${audit.episodes} of ${audit.totalEpisodes} episodes · ${audit.frames} frames in ${(audit.elapsedMs / 1000).toFixed(1)} s`);
  line(`  flags: ${audit.flags.length === 0 ? 'none' : `${audit.flags.length} across ${ran.map(([kind, count]) => `${kind} ${count}`).join(', ')}`}`);
  for (const flag of audit.flags.slice(0, 12)) {
    line(`    episode ${flag.episode ?? '-'} frame ${flag.frame ?? '-'} ${flag.kind}: ${flag.detail}`);
  }
  line('  not judged: resolution — this dataset has no camera frames, so there is nothing for that check to compare');

  section('the exit');
  const clean = audit.flags.length === 0 && verified.checks.every((check) => check.ok);
  line(clean ? '  the generated data passes the gates' : '  the generated data does not pass the gates: the generator is wrong, not the checks');
  process.exitCode = clean ? 0 : 1;
}
