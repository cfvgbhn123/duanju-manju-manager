import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const root = await mkdtemp(join(tmpdir(), 'yingce-bridge-test-'));
const endpointPath = join(root, 'automation.json');
const env = { ...process.env, YINGCE_TEST_DATA: root };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(resolve('node_modules/electron/dist/electron.exe'), ['.', '--automation-test'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
let exited = false;
const done = new Promise(resolve => child.once('exit', code => { exited = true; resolve(code); }));
try {
  let endpoint;
  for (let i = 0; i < 150; i++) {
    if (exited) throw new Error(`Electron exited: ${log}`);
    try { endpoint = JSON.parse(await readFile(endpointPath, 'utf8')); break; } catch { await delay(100); }
  }
  assert.ok(endpoint, `Bridge did not start: ${log}`);
  async function raw(method, args = [], token = endpoint.token, extra = {}) {
    return fetch(`http://127.0.0.1:${endpoint.port}/rpc`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...extra }, body: JSON.stringify({ id: 'test', method, args }), signal: AbortSignal.timeout(5000) });
  }
  async function call(method, args = []) { const response = await raw(method, args); const data = await response.json(); assert.equal(response.status, 200, JSON.stringify(data)); return data.result; }
  assert.equal((await call('system.status')).pid, child.pid);
  assert.equal((await raw('studio.load', [], 'bad')).status, 403);
  assert.equal((await raw('studio.load', [], endpoint.token, { Origin: 'http://untrusted.invalid' })).status, 403);
  assert.equal((await raw('constructor')).status, 400);
  assert.equal((await call('system.methods')).filter(m => !m.name.startsWith('test.')).length, 18);
  assert.deepEqual(await call('studio.load'), { projects: [], entries: [] });
  await call('studio.save-project', [{ name: '后台测试', description: '中文通信', format: '短剧' }]);
  let snapshot = await call('studio.load');
  const projectId = snapshot.projects[0].id;
  assert.equal(snapshot.projects[0].description, '中文通信');
  await call('studio.save-entry', [{ projectId, kind: 'story', name: '第一集', data: {} }]);
  const storyId = (await call('studio.load')).entries[0].id;
  await call('studio.save-entry', [{ projectId, kind: 'scene', name: '第一场', parentId: storyId, data: {} }]);
  const sceneId = (await call('studio.load')).entries.find(e => e.kind === 'scene').id;
  await call('studio.save-entry', [{ projectId, kind: 'shot', name: '镜头一', parentId: sceneId, data: { duration: '3' } }]);
  assert.equal((await raw('studio.save-entry', [{ projectId, kind: 'shot', name: '错误关联', parentId: storyId, data: {} }])).status, 400);
  const image = join(root, 'fixture.png');
  await writeFile(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSfoAAAAASUVORK5CYII=', 'base64'));
  assert.equal(await call('studio.import-assets', [projectId, [image]]), 1);
  const asset = (await call('studio.load')).entries.find(e => e.kind === 'asset');
  assert.ok((await call('studio.preview-asset', [asset.id])).startsWith('data:image/png;base64,'));
  await call('studio.save-entry', [{projectId, kind:'character', name:'主角', data:{assetId:asset.id, appearance:'短发'}}]);
  const characterId = (await call('studio.load')).entries.find(e => e.kind === 'character').id;
  const replacementId = await call('studio.set-character-image', [characterId, image]);
  snapshot = await call('studio.load');
  assert.equal(snapshot.entries.find(e => e.id === characterId).data.assetId, replacementId);
  assert.equal(snapshot.entries.find(e => e.id === characterId).data.appearance, '短发');
  assert.ok(snapshot.entries.some(e => e.id === asset.id));
  assert.ok((await call('studio.preview-asset', [replacementId])).startsWith('data:image/png;base64,'));
  await call('studio.save-entry', [{projectId, kind:'shot', name:'镜头二', parentId:sceneId, data:{order:'2', characterId}}]);
  await call('studio.save-entry', [{projectId, kind:'prompt', name:'两格模板', category:'分镜', content:'按顺序绘制 {{SHOT_1}} 和 {{SHOT_2}}。对白：{{ALL_DIALOGUES}}', data:{}}]);
  const promptId = (await call('studio.load')).entries.find(e => e.kind === 'prompt').id;
  const selection = {projectId, sceneId, promptId, worldIds:[], characterIds:[characterId], locationIds:[]};
  const draft = await call('studio.compose-generation', [selection]);
  assert.equal(draft.errors.length, 0);
  assert.equal(draft.references.length, 1);
  assert.ok(draft.prompt.includes('镜头二'));
  assert.ok(!draft.prompt.includes('{{SHOT_2}}'));
  const job = await call('studio.create-generation-job', [selection]);
  assert.equal(job.status, 'pending');
  assert.equal((await call('studio.read-generation-job', [job.id])).references.length, 1);
  assert.equal((await call('studio.list-generation-jobs', [projectId])).length, 1);
  await access(job.references[0].path);
  const completed = await call('studio.complete-generation-job', [job.id, image]);
  assert.equal(completed.status, 'completed');
  const comicPage = (await call('studio.load')).entries.find(e => e.id === completed.resultAssetId);
  assert.equal(comicPage.category, '漫画书');
  assert.equal(comicPage.data.pageNumber, '1');
  assert.equal(comicPage.data.bookTitle, '后台测试');
  assert.equal((await call('studio.complete-generation-job', [job.id, image])).resultAssetId, completed.resultAssetId);
  assert.equal((await call('studio.load')).entries.find(e => e.id === sceneId).data.generatedAssetId, completed.resultAssetId);
  assert.equal((await raw('studio.delete-generation-job', [job.id])).status, 400);
  const disposableJob = await call('studio.create-generation-job', [selection]);
  await call('studio.delete-generation-job', [disposableJob.id]);
  assert.equal((await call('studio.list-generation-jobs', [projectId])).length, 1);
  await assert.rejects(access(disposableJob.folder));
  await call('studio.delete-entry', [storyId]);
  assert.equal((await call('studio.load')).entries.filter(e => e.kind === 'scene').length, 0);
  await call('studio.delete-project', [projectId]);
  assert.deepEqual(await call('studio.load'), { projects: [], entries: [] });
  const events = await call('system.events');
  assert.ok(events.events.some(e => e.type === 'ready'));
  assert.ok(events.events.some(e => e.type === 'call.failed'));
  assert.equal((await call('system.events', [events.cursor])).events.length, 0);
  const client = resolve('plugins/yingce/scripts/client.mjs');
  const state = JSON.parse(execFileSync(process.execPath, [client, 'status', '--endpoint', endpointPath], { encoding: 'utf8', windowsHide: true }));
  assert.equal(state.pid, child.pid);
  await call('test.quit');
  const code = await Promise.race([done, delay(10000).then(() => { throw new Error(`Quit timed out: ${log}`); })]);
  assert.equal(code, 0);
  await assert.rejects(access(endpointPath));
  console.log('AUTOMATION_OK: real Electron, authentication, methods, CRUD, parent validation, asset import/preview, cascade, events, skill client, graceful cleanup');
} finally {
  if (!exited) { child.kill(); await done; }
}
