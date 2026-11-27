import initSqlJs from 'sql.js';
import { drizzle } from 'drizzle-orm/sql-js';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { projects, entries } from './schema';
import { kinds, type Entry, type Project } from '../shared/types';

export async function openDatabase(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  const SQL = await initSqlJs();
  let raw = new SQL.Database(existsSync(file) ? readFileSync(file) : undefined);
  raw.run('PRAGMA foreign_keys = ON');
  raw.run(`CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, format TEXT NOT NULL, description TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, kind TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, content TEXT NOT NULL, parent_id TEXT REFERENCES entries(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS entries_project_kind ON entries(project_id, kind);
    CREATE INDEX IF NOT EXISTS entries_parent ON entries(parent_id);
    PRAGMA user_version = 1;`);
  let db = drizzle(raw);
  function snapshot() { const bytes = raw.export(); raw.run('PRAGMA foreign_keys = ON'); return bytes; }
  function persist() { const temp = file + '.tmp'; writeFileSync(temp, snapshot()); renameSync(temp, file); }
  function mutate(action: () => void) {
    // Keep memory and disk consistent even if the atomic file replacement fails.
    const before = snapshot();
    try { db.transaction(action); persist(); }
    catch (error) { raw.close(); raw = new SQL.Database(before); raw.run('PRAGMA foreign_keys = ON'); db = drizzle(raw); throw error; }
  }
  const text = (value: unknown, limit = 100000) => { if (typeof value !== 'string' || value.length > limit) throw new Error('字段格式不正确或内容过长'); return value; };
  const title = (value: unknown) => { const name = text(value, 200).trim(); if (!name) throw new Error('请填写名称'); return name; };
  const getEntry = (id: string) => db.select().from(entries).where(eq(entries.id, id)).get();
  const api = {
    load: () => ({projects: db.select().from(projects).all(), entries: db.select().from(entries).all()}),
    getEntry,
    saveProject(input: Partial<Project>) {
      const now = new Date().toISOString();
      const old = input.id ? db.select().from(projects).where(eq(projects.id, text(input.id, 100))).get() : undefined;
      if (input.id && !old) throw new Error('项目不存在');
      const row: Project = {id: old?.id ?? randomUUID(), name: title(input.name), format: text(input.format ?? '短剧', 100), description: text(input.description ?? ''), createdAt: old?.createdAt ?? now, updatedAt: now};
      mutate(() => db.insert(projects).values(row).onConflictDoUpdate({target: projects.id, set: row}).run());
    },
    deleteProject(id: string) { mutate(() => db.delete(projects).where(eq(projects.id, text(id, 100))).run()); },
    saveEntry(input: Partial<Entry>, internal = false) {
      const old = input.id ? getEntry(text(input.id, 100)) : undefined;
      if (input.id && !old) throw new Error('条目不存在');
      if (!input.kind || !kinds.includes(input.kind)) throw new Error('未知条目类型');
      const projectId = text(input.projectId, 100);
      if (!db.select().from(projects).where(eq(projects.id, projectId)).get()) throw new Error('项目不存在');
      if (old && (old.projectId !== projectId || old.kind !== input.kind)) throw new Error('不能更改条目的项目或类型');
      if (input.kind === 'asset' && !old && !internal) throw new Error('请通过素材导入创建文件');
      const parentId = input.parentId || null;
      const parentKind = input.kind === 'scene' ? 'story' : input.kind === 'shot' ? 'scene' : null;
      if (parentKind) { const parent = parentId ? getEntry(parentId) : null; if (!parent || parent.projectId !== projectId || parent.kind !== parentKind) throw new Error('请选择当前项目中正确的上级剧情或场'); }
      else if (parentId) throw new Error('此类型不支持上级条目');
      const data: Record<string, string> = {};
      if (!input.data || typeof input.data !== 'object' || Array.isArray(input.data)) throw new Error('条目扩展数据无效');
      for (const [key, value] of Object.entries(input.data)) { if (key.length > 100) throw new Error('字段名过长'); data[key] = text(value); }
      if (input.kind === 'asset' && !internal) { for (const key of ['fileName','originalName','mime','size']) data[key] = old!.data[key]; }
      for (const [key, kind] of [['characterId', 'character'], ['locationId', 'location'], ['assetId', 'asset']] as const) {
        if (data[key]) { const linked = getEntry(data[key]); if (!linked || linked.kind !== kind || linked.projectId !== projectId) throw new Error('关联条目不属于当前项目'); }
      }
      const now = new Date().toISOString();
      const row: Entry = {id: old?.id ?? randomUUID(), projectId, kind: input.kind, name: title(input.name), category: text(input.category ?? '', 200), content: text(input.content ?? ''), parentId, data, createdAt: old?.createdAt ?? now, updatedAt: now};
      mutate(() => db.insert(entries).values(row).onConflictDoUpdate({target: entries.id, set: row}).run());
      return row.id;
    },
    deleteEntry(id: string) {
      text(id, 100);
      mutate(() => {
        db.delete(entries).where(eq(entries.id, id)).run();
        const remaining = db.select().from(entries).all();
        const ids = new Set(remaining.map(e => e.id));
        for (const row of remaining) { let changed = false; for (const key of ['characterId','locationId','assetId']) if (row.data[key] && !ids.has(row.data[key])) {row.data[key] = ''; changed = true;} if (changed) db.update(entries).set({data: row.data}).where(eq(entries.id, row.id)).run(); }
      });
    },
    close: () => raw.close(),
  };
  persist();
  return api;
}
