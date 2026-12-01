/**
 * The proposal pipeline: parse, typecheck, lie checks, smoke, sealed A/B.
 *
 * A proposal is not accepted because it looks plausible. Each stage either passes or returns a
 * sentence, and the first failure stops the pipeline: running a sealed comparison on a patch that
 * does not parse is a waste of the sealed suite. The stages are injected so a test can prove the
 * order and the stop without a simulator.
 */
export type ProposalStage = 'parse' | 'typecheck' | 'lies' | 'smoke' | 'sealed';

export interface StageResult {
  readonly stage: ProposalStage;
  readonly ok: boolean;
  readonly sentence: string;
}

export const PROPOSAL_STAGES: readonly ProposalStage[] = ['parse', 'typecheck', 'lies', 'smoke', 'sealed'];

export interface ProposalPipelineInput {
  readonly run: (stage: ProposalStage) => Promise<StageResult> | StageResult;
}

export interface ProposalPipelineResult {
  readonly accepted: boolean;
  readonly stages: readonly StageResult[];
  readonly sentence: string;
}

export async function validateProposal(input: ProposalPipelineInput): Promise<ProposalPipelineResult> {
  const stages: StageResult[] = [];
  for (const stage of PROPOSAL_STAGES) {
    const result = await input.run(stage);
    stages.push(result);
    if (!result.ok) {
      return { accepted: false, stages, sentence: `${stage}: ${result.sentence}` };
    }
  }
  return { accepted: true, stages, sentence: `accepted after ${stages.length} stages` };
}
