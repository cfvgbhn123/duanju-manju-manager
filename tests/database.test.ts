import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../electron/database';

test('SQLite round-trip, project isolation, hierarchy, relationships and validation', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-studio-test-'));
  const file = join(root, 'studio.sqlite');
  let db = await openDatabase(file);
  try {
    db.saveProject({name:'雾城来信',format:'短剧',description:'测试项目'});
    db.saveProject({name:'另一个项目'});
    const [project, other] = db.load().projects;
    const create = (kind: any, name: string, parentId: string | null = null, data = {}) => {db.saveEntry({projectId:project.id,kind,name,parentId,data}); return db.load().entries.find(e => e.name === name)!;};
    const character = create('character','林音');
    const location = create('location','车站');
    const story = create('story','第一集');
    const scene = create('scene','雨夜重逢',story.id,{characterId:character.id,locationId:location.id});
    const shot = create('shot','镜头一',scene.id,{characterId:character.id});
    create('world','力量体系'); create('prompt','人物模板');
    assert.equal(db.load().entries.length,7);
    assert.throws(() => db.saveEntry({projectId:other.id,kind:'shot',name:'非法跨项目',parentId:scene.id,data:{}}), /上级/);
    assert.throws(() => create('scene','没有上级'), /上级/);
    assert.throws(() => create('shot','上级类型错误',story.id), /上级/);
    assert.throws(() => create('character','   '), /名称/);
    assert.throws(() => create('invalid','错误类型'), /类型/);
    assert.throws(() => db.saveEntry({...shot,projectId:other.id}), /不能更改/);
    assert.throws(() => create('asset','伪造文件'), /导入/);
    assert.throws(() => create('prompt','失效关联',null,{characterId:'missing'}), /关联/);
    db.saveEntry({...character,content:'新的人物设定'});
    db.close(); db = await openDatabase(file);
    assert.equal(db.getEntry(character.id)?.content,'新的人物设定');
    assert.equal(readFileSync(file).subarray(0,15).toString(),'SQLite format 3');
    db.deleteEntry(character.id);
    assert.equal(db.getEntry(scene.id)?.data.characterId,'');
    assert.equal(db.getEntry(shot.id)?.data.characterId,'');
    db.deleteEntry(story.id);
    assert.equal(db.getEntry(scene.id),undefined);
    assert.equal(db.getEntry(shot.id),undefined);
    db.deleteProject(project.id);
    assert.equal(db.load().entries.length,0);
    assert.equal(db.load().projects[0].id,other.id);
  } finally {db.close(); rmSync(root,{recursive:true,force:true});}
});

test('A disk write failure does not leave a false success in memory', async () => {
  const root = mkdtempSync(join(tmpdir(),'ai-studio-failure-'));
  const file = join(root,'studio.sqlite');
  const db = await openDatabase(file);
  try {
    db.saveProject({name:'已保存项目'});
    mkdirSync(file+'.tmp');
    assert.throws(() => db.saveProject({name:'不应保存'}));
    assert.equal(db.load().projects.length,1);
    assert.equal(db.load().projects[0].name,'已保存项目');
  } finally {db.close(); rmSync(root,{recursive:true,force:true});}
});
