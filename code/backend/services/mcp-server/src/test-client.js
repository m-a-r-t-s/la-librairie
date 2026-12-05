// A tiny MCP client: starts the server, lists its tools and calls one (like MCP Inspector, in the terminal).
//   npm run test:mcp                                                   (search_books for "the hobbit")
//   node src/test-client.js list_my_shelves '{}'
//   node src/test-client.js get_shelf '{"shelfId":1}'
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const [toolName = 'search_books', argsJson = '{"q":"the hobbit","limit":3}'] = process.argv.slice(2);

const client = new Client({ name: 'test-client', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['src/server.js'] }));

const { tools } = await client.listTools();
console.log(`tools/list -> ${tools.length} tools`);
for (const t of tools) console.log(`  - ${t.name}(${Object.keys(t.inputSchema.properties || {}).join(', ')})`);

const args = JSON.parse(argsJson);
console.log(`\ntools/call -> ${toolName} ${JSON.stringify(args)}`);
const result = await client.callTool({ name: toolName, arguments: args });
console.log(result.isError ? 'isError: true' : 'result:');
console.log(result.content.map((c) => c.text).join('\n').slice(0, 1200));
await client.close();
