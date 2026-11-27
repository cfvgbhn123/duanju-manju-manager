import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { writeFileSync, renameSync, rmSync } from 'node:fs';

export type Method = { args: string[]; effect: string; call: (...args: any[]) => unknown };

/** Local authenticated bridge; dispatches the same business functions as IPC. */
export async function startAutomation(file: string, methods: Record<string, Method>) {
  const token = randomBytes(32).toString('hex');
  const events: { seq: number; type: string; at: string; method?: string }[] = [];
  let seq = 0;
  const emit = (type: string, method?: string) => {
    events.push({ seq: ++seq, type, at: new Date().toISOString(), ...(method ? { method } : {}) });
    if (events.length > 256) events.shift();
  };
  const server = createServer(async (req, res) => {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(value));
    };
    const auth = Buffer.from(req.headers.authorization ?? '');
    const expected = Buffer.from(`Bearer ${token}`);
    if (req.headers.origin || auth.length !== expected.length || !timingSafeEqual(auth, expected)) { send(403, { error: 'Unauthorized' }); return; }
    if (req.method !== 'POST' || req.url !== '/rpc' || req.headers['content-type'] !== 'application/json') { send(400, { error: 'Use JSON POST /rpc' }); return; }
    let id: unknown = null;
    try {
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) { send(413, { error: 'Request too large' }); return; }
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      id = typeof input.id === 'string' ? input.id : null;
      const args = input.args ?? [];
      if (!Array.isArray(args)) throw new Error('args must be an array');
      let result: unknown;
      if (input.method === 'system.status') result = { app: 'com.yingce.studio', protocol: 1, pid: process.pid, ready: true };
      else if (input.method === 'system.methods') result = Object.entries(methods).map(([name, m]) => ({ name, args: m.args, effect: m.effect }));
      else if (input.method === 'system.events') {
        const after = args[0] ?? 0;
        if (!Number.isInteger(after) || after < 0) throw new Error('Invalid event cursor');
        result = { cursor: seq, dropped: events.length > 0 && after < events[0].seq - 1, events: events.filter(e => e.seq > after) };
      } else {
        if (typeof input.method !== 'string' || !Object.hasOwn(methods, input.method)) throw new Error('Unknown method');
        const method = methods[input.method];
        if (args.length !== method.args.length) throw new Error(`Expected ${method.args.length} arguments`);
        try { result = await method.call(...args); emit('call.completed', input.method); }
        catch (error) { emit('call.failed', input.method); throw error; }
      }
      send(200, { id, result: result ?? null });
    } catch (error) { send(400, { id, error: error instanceof Error ? error.message : String(error) }); }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing bridge address');
  try {
    writeFileSync(file + '.tmp', JSON.stringify({ app: 'com.yingce.studio', protocol: 1, pid: process.pid, port: address.port, token }), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  } catch (error) { server.close(); throw error; }
  emit('ready');
  return { emit, close: () => { server.close(); server.closeAllConnections(); rmSync(file, { force: true }); } };
}
