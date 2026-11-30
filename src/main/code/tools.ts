/**
 * The code surface, as tools the agent can call.
 *
 * These are the five verbs the agent already needed and could not reach: read a file, list files,
 * search them, propose an edit, run a command. They live here rather than in the operation surface's
 * catalogue because they belong to the code host — it owns the reader, the diff, the writer, the
 * sandbox profile and the approval rules — and a tool that re-implemented any of that would be a
 * second door into the same room.
 *
 * Nothing about the safety model is relaxed by being callable from a model. A write is still a
 * proposal: `propose_edit` answers with a diff and writes nothing, and only the person's accept
 * applies it. A command still goes through the runner's sandbox profile and the approval rule that
 * already governs it, so a model asking to run something is asking the same question a person typing
 * it would ask. What changes is that the model can now *ask*, instead of a person having to know
 * which of two panes a request belonged in.
 */
import type { CodeHost } from './host.ts';
import { AGENT_GLOB, AGENT_GREP, AGENT_PROPOSE, AGENT_READ, AGENT_RUN } from './register.ts';
import { ToolRefusal, numberArg, stringArg, tool, type AgentTool } from '../operation/tools.ts';

/** The sentence every one of these gives when there is no folder to work in. */
const NO_ROOT = 'this run was opened with no folder, and every code tool works inside one; open a folder and ask again';

function rootOf(context: { readonly root: string | null }): string {
  if (context.root === null || context.root.trim() === '') throw new ToolRefusal(NO_ROOT);
  return context.root;
}

/** A boolean argument, or the default when it was not given. */
function flagArg(args: Readonly<Record<string, unknown>>, name: string, fallback: boolean): boolean {
  const value = args[name];
  return typeof value === 'boolean' ? value : fallback;
}

export function codeTools(host: CodeHost): readonly AgentTool[] {
  return [
    tool({
      name: 'read_file',
      toolClass: 'code',
      description: 'Read a file in the open folder as numbered lines. Use offset and limit for a long file.',
      channel: AGENT_READ,
      surface: 'the code pane',
      properties: {
        file: { type: 'string', description: 'Project relative path, for example src/renderer/src/kinematics.ts' },
        offset: { type: 'number', description: 'First line, 1 based. Omit to read from the top.' },
        limit: { type: 'number', description: 'How many lines. Omit to read to the end or to the byte cap.' },
      },
      required: ['file'],
      call: async (args, context) => {
        const file = stringArg(args, 'file');
        if (file === '') throw new ToolRefusal('read_file needs `file`, the project relative path to read');
        const offset = numberArg(args, 'offset');
        const limit = numberArg(args, 'limit');
        const answer = await host.session(rootOf(context)).read({
          file,
          ...(offset === null ? {} : { offset }),
          ...(limit === null ? {} : { limit }),
        });
        /** A refusal is an answer here: the model is told why, in the reader's own words. */
        return answer;
      },
      unexpected: (detail) => `read_file failed: ${detail}`,
    }),

    tool({
      name: 'list_files',
      toolClass: 'code',
      description: 'List files in the open folder whose project relative path matches a glob with *, ? and **.',
      channel: AGENT_GLOB,
      surface: 'the code pane',
      properties: {
        pattern: { type: 'string', description: 'A glob against project relative paths, for example src/**/*.ts' },
        limit: { type: 'number', description: 'How many paths to return. Defaults to the reader’s own cap.' },
      },
      required: ['pattern'],
      call: async (args, context) => {
        const pattern = stringArg(args, 'pattern');
        if (pattern === '') throw new ToolRefusal('list_files needs `pattern`, a glob such as src/**/*.ts');
        const limit = numberArg(args, 'limit');
        return host.session(rootOf(context)).glob({ pattern, ...(limit === null ? {} : { limit }) });
      },
      unexpected: (detail) => `list_files failed: ${detail}`,
    }),

    tool({
      name: 'search_code',
      toolClass: 'code',
      description: 'Search the open folder with a JavaScript regular expression, returning the file, the line number and the line.',
      channel: AGENT_GREP,
      surface: 'the code pane',
      properties: {
        pattern: { type: 'string', description: 'A JavaScript regular expression, not a shell word' },
        filePattern: { type: 'string', description: 'Optional glob the file path must match, for example src/**/*.ts' },
        ignoreCase: { type: 'boolean', description: 'Match case-insensitively when true' },
        limit: { type: 'number', description: 'How many hits to return' },
      },
      required: ['pattern'],
      call: async (args, context) => {
        const pattern = stringArg(args, 'pattern');
        if (pattern === '') throw new ToolRefusal('search_code needs `pattern`, a JavaScript regular expression');
        const filePattern = stringArg(args, 'filePattern');
        const limit = numberArg(args, 'limit');
        return host.session(rootOf(context)).grep({
          pattern,
          ...(filePattern === '' ? {} : { filePattern }),
          ignoreCase: flagArg(args, 'ignoreCase', false),
          ...(limit === null ? {} : { limit }),
        });
      },
      unexpected: (detail) => `search_code failed: ${detail}`,
    }),

    tool({
      name: 'propose_edit',
      toolClass: 'code',
      description:
        'Propose a change to a file as a diff. Nothing is written: the person reviewing the pane accepts, edits or rejects it.',
      channel: AGENT_PROPOSE,
      surface: 'the code pane',
      properties: {
        file: { type: 'string', description: 'Project relative path of the file to change' },
        content: { type: 'string', description: 'The whole file as it should read after the change. Exclusive with patch.' },
        patch: { type: 'string', description: 'A unified diff against the file as it reads now. Exclusive with content.' },
        delete: { type: 'boolean', description: 'True to propose deleting the file. Only with neither content nor patch.' },
      },
      required: ['file'],
      call: async (args, context) => {
        const file = stringArg(args, 'file');
        if (file === '') throw new ToolRefusal('propose_edit needs `file`, the project relative path to change');
        const content = typeof args['content'] === 'string' ? args['content'] : undefined;
        const patch = typeof args['patch'] === 'string' ? args['patch'] : undefined;
        const deleteFile = flagArg(args, 'delete', false);
        if (content === undefined && patch === undefined && !deleteFile) {
          throw new ToolRefusal('propose_edit needs one of `content` (the whole file), `patch` (a unified diff) or `delete`');
        }
        return host.propose(rootOf(context), {
          file,
          ...(content === undefined ? {} : { content }),
          ...(patch === undefined ? {} : { patch }),
          ...(deleteFile ? { delete: true } : {}),
        });
      },
      unexpected: (detail) => `propose_edit failed: ${detail}`,
    }),

    tool({
      name: 'run_command',
      toolClass: 'code',
      description:
        'Ask to run a command in the open folder. It runs under the sandbox profile and the approval rules; a rule the person set may answer it, otherwise they are asked.',
      channel: AGENT_RUN,
      surface: 'the code pane',
      properties: {
        command: { type: 'string', description: 'The command line, run in a shell in the open folder' },
        timeoutMs: { type: 'number', description: 'Milliseconds before the tree is killed. Defaults to two minutes.' },
        network: { type: 'boolean', description: 'True when the command needs to open a socket; denied otherwise' },
      },
      required: ['command'],
      call: async (args, context) => {
        const command = stringArg(args, 'command');
        if (command === '') throw new ToolRefusal('run_command needs `command`, the command line to run');
        const timeoutMs = numberArg(args, 'timeoutMs');
        return host.run(rootOf(context), {
          command,
          ...(timeoutMs === null ? {} : { timeoutMs }),
          network: flagArg(args, 'network', false),
        });
      },
      unexpected: (detail) => `run_command failed: ${detail}`,
    }),
  ];
}
