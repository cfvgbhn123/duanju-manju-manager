import { defineStore } from 'pinia';
import { ref, computed, onScopeDispose } from 'vue';
import type { Entry, Project } from '../shared/types';
export const useStudio = defineStore('studio', () => {
  const projects = ref<Project[]>([]), entries = ref<Entry[]>([]), projectId = ref('');
  const loading = ref(false), error = ref('');
  const project = computed(() => projects.value.find(p => p.id === projectId.value));
  const projectEntries = computed(() => entries.value.filter(e => e.projectId === projectId.value));
  async function load() { const snapshot = await window.studio.load(); projects.value = snapshot.projects; entries.value = snapshot.entries; if (!projects.value.some(p => p.id === projectId.value)) projectId.value = projects.value[0]?.id ?? ''; }
  if (window.studio?.onChanged) onScopeDispose(window.studio.onChanged(() => { void load().catch(e => { error.value = String(e); }); }));
  async function run(action: () => Promise<unknown>) { if (loading.value) return false; loading.value = true; error.value = ''; try {await action(); await load(); return true;} catch(e) {error.value = e instanceof Error ? e.message : String(e); return false;} finally {loading.value = false;} }
  return {projects, entries, projectId, project, projectEntries, loading, error, load, run};
});
