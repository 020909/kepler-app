/**
 * A catalogue tool for the abort suites: it exists so a run has something to call that is not a read.
 *
 * It is not in the application's catalogue — `tests/agent-operation.test.ts` proves the catalogue is
 * exactly what the registrars declared — and it is declared here so the two abort tests do not each
 * invent their own.
 */
import { tool, type AgentTool } from '../../src/main/operation/tools.ts';

export function goalTool(): AgentTool {
  return tool({
    name: 'harness-goal',
    description: 'A read that answers immediately, so an abort suite has a call it can complete.',
    channel: 'kepler:takes:table',
    surface: 'harness only',
    properties: {},
    call: async () => ({ ok: true }),
    unexpected: (detail) => `the read failed: ${detail}`,
  });
}
