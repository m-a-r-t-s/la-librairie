// The La LibrAIrie MCP server: our REST operations as MCP tools, for any AI app (MCP Inspector,
// VS Code, an agent). It is a thin layer: every tool call becomes one REST call through the
// gateway, with a JWT, so authentication and validation stay where they already are.
//
// Run:   npm start            (stdio; started by an MCP client, not by hand)
// Test:  npm run test:mcp     or   npm run mcp:list   (MCP Inspector)
//
// Note: over stdio, stdout carries the protocol. Never use console.log here; use console.error.

import { McpServer, fromJsonSchema } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { tools } from './tools.js';

try { process.loadEnvFile(); } catch { /* no .env file: use the defaults */ }

serveStdio(() => {
  const server = new McpServer({ name: 'la-librairie', version: '1.0.0' });

  for (const tool of tools) {
    const { name, description, parameters } = tool.definition;
    server.registerTool(name, { description, inputSchema: fromJsonSchema(parameters) }, async (args) => {
      const text = await tool.run(args ?? {});
      console.error(`[mcp] ${name} ${JSON.stringify(args ?? {})} -> ${text.startsWith('Error') ? text.slice(0, 80) : 'ok'}`);
      return { content: [{ type: 'text', text }], isError: text.startsWith('Error') };
    });
  }

  return server;
});
