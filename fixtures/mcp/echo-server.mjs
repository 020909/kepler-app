/**
 * A fixture MCP server over stdio: two tools and no network.
 *
 * It is a real server built on the same SDK the client uses, so the client is proved against the
 * protocol rather than against a mock of it. `echo` returns its argument; `boom` reports a tool
 * error the way a server does — in a result, not by dying.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const server = new Server({ name: 'kepler-fixture', version: '1.0.0' }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'echo',
      title: 'Echo',
      description: 'Return the text it was given.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
    {
      name: 'boom',
      title: 'Boom',
      description: 'Report a tool error.',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  if (name === 'echo') {
    return { content: [{ type: 'text', text: `echo: ${String(request.params.arguments?.text ?? '')}` }] };
  }
  if (name === 'boom') {
    return { content: [{ type: 'text', text: 'the fixture refused on purpose' }], isError: true };
  }
  return { content: [{ type: 'text', text: `no tool called ${name}` }], isError: true };
});

await server.connect(new StdioServerTransport());
