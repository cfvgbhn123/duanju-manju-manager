import { call } from './bridge.mjs';

const tools = [
  { name: 'yingce_status', description: 'Check whether the local Yingce desktop app is running.', inputSchema: { type: 'object', properties: {} } },
  { name: 'yingce_methods', description: 'List the Yingce methods, argument names, and write effects.', inputSchema: { type: 'object', properties: {} } },
  { name: 'yingce_call', description: 'Call an available system.events or studio.* method in the local Yingce app.', inputSchema: { type: 'object', properties: { method: { type: 'string' }, args: { type: 'array' } }, required: ['method'] } }
];

function reply(value) {
  process.stdout.write(JSON.stringify(value) + '\n');
}

async function handle(message) {
  if (message.id === undefined) return;
  const base = { jsonrpc: '2.0', id: message.id };
  try {
    if (message.method === 'initialize') {
      reply({ ...base, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'yingce-local', version: '0.1.0' } } });
    } else if (message.method === 'ping') {
      reply({ ...base, result: {} });
    } else if (message.method === 'tools/list') {
      reply({ ...base, result: { tools } });
    } else if (message.method === 'tools/call') {
      const name = message.params?.name;
      const input = message.params?.arguments ?? {};
      const method = name === 'yingce_status' ? 'system.status' : name === 'yingce_methods' ? 'system.methods' : name === 'yingce_call' ? input.method : null;
      if (!method) throw new Error('未知的映册工具');
      const result = await call(method, name === 'yingce_call' ? (input.args ?? []) : []);
      reply({ ...base, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } });
    } else {
      reply({ ...base, error: { code: -32601, message: 'Method not found' } });
    }
  } catch (error) {
    reply({ ...base, result: { content: [{ type: 'text', text: error.message }], isError: true } });
  }
}

let buffer = '';
process.stdin.on('data', chunk => {
  buffer += chunk.toString();
  while (true) {
    const lineEnd = buffer.indexOf('\n');
    if (lineEnd < 0) return;
    const payload = buffer.slice(0, lineEnd).trim();
    buffer = buffer.slice(lineEnd + 1);
    if (!payload) continue;
    try { void handle(JSON.parse(payload)); }
    catch (error) { process.stderr.write(`${error.message}\n`); }
  }
});
