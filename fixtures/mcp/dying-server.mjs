/**
 * A server that completes the handshake, lists a tool, and dies the moment that tool is called.
 *
 * This is the failure a process seam has and an in-process mock cannot: the peer is gone mid-call,
 * and the sentence has to say so rather than time out.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const server = new Server({ name: 'kepler-dying', version: '1.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [{ name: 'suicide', description: 'Exit the server.', inputSchema: { type: 'object', properties: {} } }],
}));
server.setRequestHandler(CallToolRequestSchema, async () => {
  process.exit(1);
});
await server.connect(new StdioServerTransport());
