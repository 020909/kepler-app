/**
 * The agent's proposal of a physical fix, bound to the finding it answers.
 *
 * An agent that says "the joint limit is wrong" has told a person nothing they can check. This tool
 * takes the finding and the corrected text and answers with the proposal the code surface already
 * writes — one code path, `propose`, never a second writer — plus the physical diff beside it. What
 * comes back is a diff and a table of links, joints and inertia, not a paragraph about them.
 *
 * The finding is part of the answer rather than a log line: a proposal nobody can trace back to the
 * lie it was supposed to fix is a change with no question behind it.
 */
import { tool, ToolRefusal, stringArg, type AgentTool } from '../operation/tools.ts';
import { physicalDiff, type PhysicalDiff } from './physical-diff.ts';
import type { CodeProposeRequest, CodeProposeResult } from '../../shared/code.ts';

export const PROPOSE_PHYSICAL_FIX = 'kepler:code:propose-physical';
export const PHYSICAL_FIX_SURFACE = 'the proposal slot and the lie list';

/**
 * The writer this tool proposes through, as the call context can reach it.
 *
 * The registry that builds the tool list is built before any project is open, so a writer bound to
 * one root cannot be handed to it. What can be handed over is the host that owns a session per root,
 * which is the same `host.session(root)` the code surface's own tools use — so the tool asks the
 * context for its folder and gets the session that folder already has.
 */
export interface CodeWriter {
  session(root: string): { propose(request: CodeProposeRequest): Promise<CodeProposeResult> };
}

/** The sentence a proposal against no folder gets, the same one every code tool gives. */
const NO_ROOT = 'this run was opened with no folder, and a physical fix is proposed inside one; open a folder and ask again';

/** The finding a proposal answers, by its own words and the line it was read from. */
export interface PhysicalFinding {
  readonly code: string;
  readonly sentence: string;
  readonly file: string | null;
  readonly line: number | null;
}

export interface PhysicalFixAnswer {
  readonly finding: PhysicalFinding;
  /** The request the code surface was asked to write, echoed so the answer is checkable. */
  readonly requested: CodeProposeRequest;
  /** What the code surface made of it: a proposal with its diff, or the sentence it refused with. */
  readonly proposal: CodeProposeResult;
  /** The physical side, or null when the file is not a model and has none. */
  readonly physical: PhysicalDiff | null;
  readonly sentence: string;
}

export interface PhysicalFixInput {
  readonly file: string;
  /** The whole file as it should read. */
  readonly content: string;
  /** The bytes on disk now, so a physical diff can be computed without reading the project. */
  readonly before: string;
  readonly finding: PhysicalFinding;
}

/**
 * Propose one physical fix through the surface's own writer.
 *
 * The proposal is written even when the physical diff cannot be computed: a text file's fix has no
 * physical side, and refusing it for that would make the tool useless outside a model file. What the
 * answer never does is claim a physical change it did not compute.
 */
export async function proposePhysicalFix(
  input: PhysicalFixInput,
  propose: (request: CodeProposeRequest) => Promise<CodeProposeResult>,
): Promise<PhysicalFixAnswer> {
  const request: CodeProposeRequest = { file: input.file, content: input.content };
  const physical = physicalDiff({ file: input.file, before: input.before, after: input.content });
  const proposal = await propose(request);
  const physicalSide = physical.ok ? physical.diff : null;
  const sentence =
    proposal.ok === true
      ? physicalSide === null
        ? `proposed ${input.file}: ${proposal.proposal.additions} added and ${proposal.proposal.deletions} removed line(s), with no physical side`
        : `${proposal.proposal.additions} added and ${proposal.proposal.deletions} removed line(s); ${physicalSide.sentence}`
      : `the surface refused the proposal: ${proposal.sentence}`;
  return { finding: input.finding, requested: request, proposal, physical: physicalSide, sentence };
}

/** The tool, declared once, with the channel the same proposal is written from. */
export function physicalProposalTools(writer: CodeWriter): readonly AgentTool[] {
  return [
    tool({
      name: 'proposePhysicalFix',
      description:
        'Propose a physical fix for a finding: the corrected text of a file the finding names. Answers with the proposal the code surface wrote (its diff and line counts) and the physical diff — links, joints, inertia and frames — so the change can be reviewed as a body and not only as text. A person still accepts it.',
      channel: PROPOSE_PHYSICAL_FIX,
      surface: PHYSICAL_FIX_SURFACE,
      properties: {
        file: { type: 'string', description: 'project-relative path of the file to change' },
        content: { type: 'string', description: 'the whole file as it should read after the fix' },
        before: { type: 'string', description: 'the file as it reads now, so the physical diff is computed against the real bytes' },
        finding: { type: 'string', description: 'the sentence of the finding this proposal answers' },
      },
      required: ['file', 'content', 'before', 'finding'],
      call: async (args, context) => {
        /**
         * The folder comes from the run, not from the factory.
         *
         * Refused here rather than inside the host: a session lookup against an empty root fails with
         * a message about a folder nobody opened, in front of a person, which is the failure this
         * sentence prevents.
         */
        const root = context.root;
        if (root === null || root.trim() === '') throw new ToolRefusal(NO_ROOT);
        const file = stringArg(args, 'file');
        return proposePhysicalFix(
          {
            file,
            content: stringArg(args, 'content'),
            before: stringArg(args, 'before'),
            finding: { code: 'agent-proposal', sentence: stringArg(args, 'finding'), file, line: null },
          },
          (request) => writer.session(root).propose(request),
        );
      },
      unexpected: (detail) => `cannot propose this fix (${detail}). A proposal needs the file's path, its text after the fix and the text it has now`,
    }),
  ];
}
