import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const child = spawn(process.execPath, [resolve('plugins/yingce/scripts/server.mjs')], { stdio: ['pipe', 'pipe', 'pipe'] });
const results = new Map();
let buffer = '';
child.stdout.on('data', data => {
  buffer += data.toString();
  for (let end; (end = buffer.indexOf('\n')) >= 0;) {
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    if (line) {
      const message = JSON.parse(line);
      results.get(message.id)?.(message);
    }
  }
});
function request(id, method, params) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP timeout: ${method}`)), 3000);
    results.set(id, value => { clearTimeout(timer); resolve(value); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}
try {
  const init = await request(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'yingce-local');
  const list = await request(2, 'tools/list');
  assert.deepEqual(list.result.tools.map(t => t.name), ['yingce_status', 'yingce_methods', 'yingce_call']);
  const invalid = await request(3, 'tools/call', { name: 'yingce_call', arguments: { method: 'constructor' } });
  assert.equal(invalid.result.isError, true);
  console.log('PLUGIN_OK: MCP initialization, tools, invalid method');
} finally {
  child.kill();
}
