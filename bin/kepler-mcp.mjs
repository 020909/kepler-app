#!/usr/bin/env node
/**
 * Kepler as an MCP server, over stdio (K31, M8).
 *
 *   node --experimental-strip-types --disable-warning=ExperimentalWarning bin/kepler-mcp.mjs
 *
 * Add it to Claude Code with:
 *   claude mcp add kepler -- node --experimental-strip-types /path/to/kepler-app/bin/kepler-mcp.mjs
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { keplerMcpServer } from '../src/main/mcp-server/server.ts';

await keplerMcpServer().connect(new StdioServerTransport());
