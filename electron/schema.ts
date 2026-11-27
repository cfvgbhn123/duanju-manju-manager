import { sqliteTable, text, index } from 'drizzle-orm/sqlite-core';
import type { Kind } from '../shared/types';
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(), name: text('name').notNull(), format: text('format').notNull(), description: text('description').notNull(), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
});
export const entries = sqliteTable('entries', {
  id: text('id').primaryKey(), projectId: text('project_id').notNull().references(() => projects.id, {onDelete: 'cascade'}), kind: text('kind').$type<Kind>().notNull(), name: text('name').notNull(), category: text('category').notNull(), content: text('content').notNull(), parentId: text('parent_id'), data: text('data', {mode: 'json'}).$type<Record<string, string>>().notNull(), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [index('entries_project_kind').on(table.projectId, table.kind), index('entries_parent').on(table.parentId)]);
