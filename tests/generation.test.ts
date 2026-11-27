import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeGeneration } from '../shared/generation';
import type { Entry, Snapshot } from '../shared/types';

const entry = (id: string, kind: Entry['kind'], extra: Partial<Entry> = {}): Entry => ({id, projectId:'p', kind, name:id, category:'', content:'', parentId:null, data:{}, createdAt:'2026-01-01', updatedAt:'2026-01-01', ...extra});
const snapshot: Snapshot = {projects:[{id:'p', name:'示例', format:'漫画', description:'', createdAt:'', updatedAt:''}], entries:[
  entry('world', 'world', {content:'异能有代价'}),
  entry('story', 'story', {content:'故事主线'}),
  entry('scene', 'scene', {parentId:'story', content:'雨夜相遇', data:{characterId:'hero'}}),
  entry('hero', 'character', {content:'成年主角', data:{assetId:'ref'}}),
  entry('ref', 'asset', {name:'人物参考', data:{mime:'image/png', fileName:'ref.png'}}),
  entry('b', 'shot', {parentId:'scene', content:'第二镜', data:{order:'2', dialogue:'走吧'}}),
  entry('a', 'shot', {parentId:'scene', content:'第一镜', data:{order:'1', characterId:'hero'}}),
  entry('template', 'prompt', {content:'先画 {{SHOT_1}}，再画 {{SHOT_2}}。台词：{{ALL_DIALOGUES}}'})
]};

test('整合资料按分镜顺序展开模板并收集人物参考图', () => {
  const result = composeGeneration(snapshot, {projectId:'p', sceneId:'scene', promptId:'template', worldIds:['world'], characterIds:[], locationIds:[]});
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.shotIds, ['a','b']);
  assert.equal(result.references[0].id, 'ref');
  assert.ok(result.prompt.includes('异能有代价'));
  assert.ok(result.prompt.includes('成年主角'));
  assert.ok(result.prompt.indexOf('第一镜') < result.prompt.indexOf('第二镜'));
  assert.ok(result.prompt.includes('走吧'));
  assert.ok(!result.prompt.includes('{{SHOT_1}}'));
});

test('模板要求的分镜数不足时阻止提交', () => {
  const changed: Snapshot = {...snapshot, entries:snapshot.entries.map(item => item.id === 'template' ? {...item, content:'{{SHOT_3}}'} : item)};
  const result = composeGeneration(changed, {projectId:'p', sceneId:'scene', promptId:'template', worldIds:[], characterIds:[], locationIds:[]});
  assert.ok(result.errors.some(error => error.includes('更多分镜')));
});
