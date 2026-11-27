<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useStudio } from './store';
import { catalog, categoryLabel } from './catalog';
import { kinds, type Entry, type Kind, type Project } from '../shared/types';
import { composeGeneration } from '../shared/generation';
import type { GenerationJob } from '../shared/types';
const store = useStudio();
const section = ref<Kind | 'projects' | 'generation' | 'tasks' | 'comic'>('projects'), query = ref(''), filter = ref('全部');
const modal = ref<'project' | 'entry' | null>(null), pendingDelete = ref<{id:string; project:boolean; name:string} | null>(null);
const comicImportOpen = ref(false);
const comicForm = reactive({pageNumber: 1, pageType: 'main' as 'main' | 'extra', name: '', sceneId: ''});
const cgImportOpen = ref(false);
const cgForm = reactive({name: '', description: ''});
const cgPreviews = ref<Record<string, string>>({});
const pendingJobDelete = ref<GenerationJob | null>(null);
const selectedId = ref(''), preview = ref<string | null>(null), notice = ref('');
const form = reactive({id:'', name:'', format:'短剧', description:'', category:'', content:'', parentId:'', data:{} as Record<string,string>});
const meta = computed(() => section.value === 'projects' || section.value === 'generation' || section.value === 'tasks' || section.value === 'comic' ? null : catalog[section.value]);
const generationSceneId = ref(''), generationPromptId = ref(''), generationWorldIds = ref<string[]>([]), generationCharacterIds = ref<string[]>([]), generationLocationIds = ref<string[]>([]);
const generationJobs = ref<GenerationJob[]>([]);
let stopJobUpdates: (() => void) | null = null;
const pendingJobs = computed(() => generationJobs.value.filter(job => job.status === 'pending'));
const completedJobs = computed(() => generationJobs.value.filter(job => job.status === 'completed'));
const generationScenes = computed(() => store.projectEntries.filter(e => e.kind === 'scene'));
const generationPrompts = computed(() => store.projectEntries.filter(e => e.kind === 'prompt'));
const generationDraft = computed(() => composeGeneration({projects: store.projects, entries: store.entries}, {projectId: store.projectId, sceneId: generationSceneId.value, promptId: generationPromptId.value || undefined, worldIds: generationWorldIds.value, characterIds: generationCharacterIds.value, locationIds: generationLocationIds.value}));
const visible = computed(() => store.projectEntries.filter(e => e.kind === section.value && (filter.value === '全部' || e.category === filter.value) && `${e.name} ${e.content}`.toLowerCase().includes(query.value.toLowerCase())).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)));
const sortComicPages = (a: Entry, b: Entry) => (Number(a.data.pageNumber) || 0) - (Number(b.data.pageNumber) || 0) || Number(a.data.pageType === 'extra') - Number(b.data.pageType === 'extra') || (Number(a.data.extraIndex) || 0) - (Number(b.data.extraIndex) || 0) || a.createdAt.localeCompare(b.createdAt);
const comicPages = computed(() => store.projectEntries.filter(e => e.kind === 'asset' && e.category === '漫画书').sort(sortComicPages));
const comicStories = computed(() => store.projectEntries.filter(e => e.kind === 'story' && (e.category === '故事线' || e.category === '漫画分册')).sort((a,b) => Number(a.category === '漫画分册') - Number(b.category === '漫画分册') || a.name.localeCompare(b.name, 'zh-CN')));
const comicStoryId = ref('all');
const storyForPage = (page: Entry) => {
  if (page.data.storyId && comicStories.value.some(story => story.id === page.data.storyId)) return page.data.storyId;
  const scene = store.projectEntries.find(e => e.kind === 'scene' && (e.id === page.data.sceneId || e.data.generatedAssetId === page.id || (Number(e.data.pageNumber) === Number(page.data.pageNumber) && !!e.data.pageNumber)));
  return scene?.parentId || '';
};
const comicVolumes = computed(() => comicStories.value.map(story => {
  const scenes = store.projectEntries.filter(e => e.kind === 'scene' && e.parentId === story.id && Number(e.data.pageNumber) > 0);
  const pages = comicPages.value.filter(page => storyForPage(page) === story.id);
  const planned = [...new Set(scenes.map(scene => Number(scene.data.pageNumber)))].sort((a,b) => a-b);
  const finished = [...new Set(pages.filter(page => page.data.pageType !== 'extra').map(page => Number(page.data.pageNumber)))];
  return {story, pages, planned, finished, extras: pages.length - pages.filter(page => page.data.pageType !== 'extra').length};
}));
const unboundComicPages = computed(() => comicPages.value.filter(page => !comicStories.value.some(story => story.id === storyForPage(page))));
const readingComicPages = computed(() => comicStoryId.value === 'all' ? comicPages.value : comicStoryId.value === 'unbound' ? unboundComicPages.value : comicPages.value.filter(page => storyForPage(page) === comicStoryId.value));
const mainComicCount = computed(() => comicPages.value.filter(page => page.data.pageType !== 'extra').length);
const extraComicCount = computed(() => comicPages.value.length - mainComicCount.value);
const discardedPages = computed(() => store.projectEntries.filter(e => e.kind === 'asset' && e.category === '废图' && e.data.bookTitle).sort(sortComicPages));
const cgImages = computed(() => store.projectEntries.filter(e => e.kind === 'asset' && e.category === 'CG馆').sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
const comicView = ref<'pages' | 'cg' | 'discarded'>('pages');
const displayedComicPages = computed(() => comicView.value === 'pages' ? readingComicPages.value : comicView.value === 'cg' ? cgImages.value : discardedPages.value);
const expandedComicPages = ref<number[]>([]);
const comicGroups = computed(() => {
  const groups = new Map<number, {pageNumber: number; main: Entry | null; extras: Entry[]}>();
  for (const page of readingComicPages.value) {
    const pageNumber = Number(page.data.pageNumber) || 0;
    if (!groups.has(pageNumber)) groups.set(pageNumber, {pageNumber, main: null, extras: []});
    const group = groups.get(pageNumber)!;
    if (page.data.pageType === 'extra') group.extras.push(page);
    else group.main = page;
  }
  return [...groups.values()].sort((a, b) => a.pageNumber - b.pageNumber);
});
const suggestedComicPageNumber = computed(() => {let number = 1; while (comicPages.value.some(page => page.data.pageType !== 'extra' && Number(page.data.pageNumber) === number)) number++; return number;});
const comicPageLabel = (page: Entry) => `第 ${page.data.volumePageNumber || page.data.pageNumber} 页${page.data.pageType === 'extra' ? ` · 番外 ${page.data.extraIndex || ''}` : ''}`;
const selected = computed(() => store.projectEntries.find(e => e.id === selectedId.value));
const parents = computed(() => store.projectEntries.filter(e => e.kind === (section.value === 'shot' ? 'scene' : 'story')));
const count = (kind: Kind) => store.projectEntries.filter(e => e.kind === kind).length;
const links = (kind: Kind) => store.projectEntries.filter(e => e.kind === kind);
const nameOf = (id: string | null) => store.projectEntries.find(e => e.id === id)?.name ?? '未关联';
watch([section, () => store.projectId], () => {query.value = ''; filter.value = '全部'; selectedId.value = section.value === 'comic' ? comicPages.value[0]?.id ?? '' : ''; notice.value = '';});
watch([section, () => store.projectId], () => {expandedComicPages.value = [];});
watch(() => store.projectId, () => {comicStoryId.value = 'all';});
watch([comicView, displayedComicPages], () => {if (section.value === 'comic' && !displayedComicPages.value.some(page => page.id === selectedId.value)) selectedId.value = displayedComicPages.value[0]?.id ?? '';});
watch(selectedId, id => {const page = displayedComicPages.value.find(item => item.id === id); const pageNumber = Number(page?.data.pageNumber); if (page?.data.pageType === 'extra' && !expandedComicPages.value.includes(pageNumber)) expandedComicPages.value = [...expandedComicPages.value, pageNumber];});
watch([cgImages, () => store.projectId], async () => {
  const projectId = store.projectId;
  cgPreviews.value = {};
  const previews = await Promise.all(cgImages.value.map(async image => {
    try {return [image.id, await window.studio.previewAsset(image.id)] as const;} catch {return [image.id, null] as const;}
  }));
  if (projectId === store.projectId) cgPreviews.value = Object.fromEntries(previews.filter((item): item is readonly [string, string] => !!item[1]));
}, {immediate: true});
watch(() => store.projectId, () => {
  generationSceneId.value = generationScenes.value[0]?.id ?? '';
  generationPromptId.value = generationPrompts.value.find(e => e.category === '分镜')?.id ?? '';
  generationWorldIds.value = store.projectEntries.filter(e => e.kind === 'world').map(e => e.id);
  generationCharacterIds.value = store.projectEntries.filter(e => e.kind === 'character').map(e => e.id);
  generationLocationIds.value = [];
}, {immediate: true});
watch(generationScenes, scenes => {if (!scenes.some(scene => scene.id === generationSceneId.value)) generationSceneId.value = scenes[0]?.id ?? '';});
watch(generationPrompts, prompts => {if (generationPromptId.value && !prompts.some(prompt => prompt.id === generationPromptId.value)) generationPromptId.value = '';});
async function refreshGenerationJobs() {const projectId = store.projectId; if (!projectId) {generationJobs.value = []; return;} try {const jobs = await window.studio.listGenerationJobs(projectId); if (store.projectId === projectId) generationJobs.value = jobs;} catch (error) {store.error = String(error);}}
watch(() => store.projectId, () => {void refreshGenerationJobs();}, {immediate:true});
watch(section, value => {if (value === 'tasks') void refreshGenerationJobs();});
watch(selected, async entry => {preview.value = null; const imageId = entry?.kind === 'asset' ? entry.id : entry?.kind === 'character' ? entry.data.assetId : ''; if (imageId) {try {const result = await window.studio.previewAsset(imageId); if (selectedId.value === entry?.id && (entry?.kind !== 'character' || selected.value?.data.assetId === imageId)) preview.value = result;} catch(e) {store.error = String(e);}}});
function editProject(project?: Project) {Object.assign(form, {id:project?.id ?? '',name:project?.name ?? '',format:project?.format ?? '短剧',description:project?.description ?? ''}); modal.value = 'project';}
function editEntry(entry?: Entry) {
  if (!store.project || !meta.value) return;
  if ((section.value === 'scene' || section.value === 'shot') && !parents.value.length) {notice.value = section.value === 'scene' ? '请先在「剧情」中创建一个故事或集。' : '请先在「场 Scene」中创建一场戏。'; return;}
  Object.assign(form, {id:entry?.id ?? '', name:entry?.name ?? '', category:entry?.category ?? meta.value.categories[0], content:entry?.content ?? '',parentId:entry?.parentId ?? parents.value[0]?.id ?? '',data:{...entry?.data}});
  modal.value = 'entry';
}
async function save() {
  if (!form.name.trim()) return;
  const mode = modal.value;
  const payload = mode === 'project' ? {id:form.id || undefined,name:form.name,format:form.format,description:form.description} : {id:form.id || undefined,projectId:store.projectId,kind:section.value as Kind,name:form.name,category:form.category,content:form.content,parentId:section.value === 'scene' || section.value === 'shot' ? form.parentId : null,data:{...form.data}};
  const ok = await store.run(() => mode === 'project' ? window.studio.saveProject(payload) : window.studio.saveEntry(payload));
  if (ok) {modal.value = null; notice.value = '已保存到本地';}
}
async function remove() {
  const item = pendingDelete.value; if (!item) return;
  if (await store.run(() => item.project ? window.studio.deleteProject(item.id) : window.studio.deleteEntry(item.id))) {pendingDelete.value = null; selectedId.value = '';}
}
async function importAssets() {let imported = 0; if (await store.run(async () => {imported = await window.studio.importAssets(store.projectId);})) notice.value = imported ? `已导入 ${imported} 个素材` : ''; else {try {await store.load();} catch { /* retain the original error */ }}}
async function changeCharacterImage(id: string) {let assetId: string | null = null; if (await store.run(async () => {assetId = await window.studio.chooseCharacterImage(id);}) && assetId) notice.value = '角色图已更新';}
async function copyPrompt(value: string) {try {await navigator.clipboard.writeText(value); notice.value = '提示词已复制';} catch {store.error = '复制失败，请选中文字后手动复制';}}
async function revealAsset(id: string) {try {await window.studio.revealAsset(id);} catch(e) {store.error = String(e);}}
async function moveComicPage(page: Entry, destination: '漫画书' | '废图') {
  const scene = store.projectEntries.find(e => e.id === page.data.sceneId && e.kind === 'scene');
  if (destination === '漫画书' && page.data.pageType !== 'extra' && comicPages.value.some(item => item.id !== page.id && item.data.pageType !== 'extra' && item.data.pageNumber === page.data.pageNumber)) {store.error = `第 ${page.data.pageNumber} 页已有成品`; return;}
  if (await store.run(async () => {
    await window.studio.saveEntry({...page, category: destination, data: {...page.data, rejectReason: destination === '废图' ? (page.data.rejectReason || '待重做') : ''}});
    if (scene && page.data.pageType !== 'extra' && (destination === '废图' ? scene.data.generatedAssetId === page.id : !scene.data.generatedAssetId)) {
      await window.studio.saveEntry({...scene, data: {...scene.data, generatedAssetId: destination === '废图' ? '' : page.id}});
    }
  })) notice.value = destination === '废图' ? '已移入废图，原场景可重新生成' : '已恢复到漫画书';
}
function openComicImport() {
  Object.assign(comicForm, {pageNumber: suggestedComicPageNumber.value, pageType: 'main', name: '', sceneId: ''});
  comicImportOpen.value = true;
}
function selectComicPageType() {
  comicForm.name = '';
  if (comicForm.pageType === 'main') {comicForm.pageNumber = suggestedComicPageNumber.value; comicForm.sceneId = ''; return;}
  const current = comicPages.value.find(page => page.id === selectedId.value);
  if (current) comicForm.pageNumber = Number(current.data.pageNumber) || comicForm.pageNumber;
  comicForm.sceneId = current?.data.sceneId || generationScenes.value.find(scene => scene.data.generatedAssetId === current?.id || Number(scene.data.pageNumber) === comicForm.pageNumber)?.id || '';
}
function toggleComicPageGroup(pageNumber: number, mainId: string) {
  if (expandedComicPages.value.includes(pageNumber)) {
    expandedComicPages.value = expandedComicPages.value.filter(value => value !== pageNumber);
    const current = displayedComicPages.value.find(page => page.id === selectedId.value);
    if (current?.data.pageType === 'extra' && Number(current.data.pageNumber) === pageNumber) selectedId.value = mainId;
  } else expandedComicPages.value = [...expandedComicPages.value, pageNumber];
}
function selectComicScene() {
  const pageNumber = Number(generationScenes.value.find(scene => scene.id === comicForm.sceneId)?.data.pageNumber);
  if (Number.isSafeInteger(pageNumber) && pageNumber > 0) {
    comicForm.pageNumber = pageNumber;
    if (comicPages.value.some(page => page.data.pageType !== 'extra' && Number(page.data.pageNumber) === pageNumber)) comicForm.pageType = 'extra';
  }
}
async function saveManualComicPage() {
  let assetId: string | null = null;
  const ok = await store.run(async () => {assetId = await window.studio.chooseComicPage({projectId: store.projectId, pageNumber: Number(comicForm.pageNumber), pageType: comicForm.pageType, name: comicForm.name, sceneId: comicForm.sceneId || undefined});});
  if (ok && assetId) {comicImportOpen.value = false; comicView.value = 'pages'; selectedId.value = assetId; notice.value = comicForm.pageType === 'extra' ? `第 ${comicForm.pageNumber} 页番外已加入漫画书` : `第 ${comicForm.pageNumber} 页已加入漫画书`;}
}
function openCgImport() {Object.assign(cgForm, {name: '', description: ''}); cgImportOpen.value = true;}
async function saveCgImage() {
  let assetId: string | null = null;
  const ok = await store.run(async () => {assetId = await window.studio.chooseCgImage({projectId: store.projectId, name: cgForm.name, description: cgForm.description});});
  if (ok && assetId) {cgImportOpen.value = false; comicView.value = 'cg'; selectedId.value = assetId; notice.value = '已收入 CG 馆';}
}
async function removeCgImage(image: Entry) {
  if (await store.run(() => window.studio.saveEntry({...image, category: 'image'}))) notice.value = '已移回素材库';
}
async function createGenerationJob() {
  const input = {projectId: store.projectId, sceneId: generationSceneId.value, promptId: generationPromptId.value || undefined, worldIds: [...generationWorldIds.value], characterIds: [...generationCharacterIds.value], locationIds: [...generationLocationIds.value]};
  if (await store.run(async () => {await window.studio.createGenerationJob(input);})) {
    await refreshGenerationJobs();
    section.value = 'tasks';
    await nextTick();
    notice.value = '已加入待办任务。准备制作时，让映册处理这项任务即可。';
  }
}
async function deleteGenerationJob() {const job = pendingJobDelete.value; if (!job) return; if (await store.run(() => window.studio.deleteGenerationJob(job.id))) {pendingJobDelete.value = null; await refreshGenerationJobs(); notice.value = '待办任务已删除';}}
async function copyHandoff(job: GenerationJob) {try {await window.studio.copyGenerationHandoff(job.id); notice.value = '任务说明已复制';} catch {store.error = '复制失败';}}
async function openGenerationFolder(id: string) {try {await window.studio.openGenerationFolder(id);} catch(error) {store.error = String(error);}}
function openProject(id: string) {store.projectId = id; section.value = 'world';}
onMounted(() => {stopJobUpdates = window.studio?.onChanged(() => {if (section.value === 'tasks') void refreshGenerationJobs();}) ?? null; void store.run(async () => {if (!window.studio) throw new Error('请通过 yarn start 或 yarn dev 启动桌面应用。');});});
onUnmounted(() => stopJobUpdates?.());
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand"><span class="brand-icon">映</span><div><strong>映册</strong><small>AI 创作工作台</small></div><span class="beta">BETA</span></div>
      <button class="nav-item project-nav" :class="{active:section==='projects'}" @click="section='projects'"><span>▦</span> 项目管理 <b>{{ store.projects.length }}</b></button>
      <div class="project-picker"><label for="project-select">当前项目</label><select id="project-select" v-model="store.projectId" :disabled="!store.projects.length"><option v-if="!store.projects.length" value="">尚未创建项目</option><option v-for="project in store.projects" :key="project.id" :value="project.id">{{ project.name }}</option></select></div>
      <div class="nav-label">设定与资源</div>
      <nav><template v-for="kind in kinds" :key="kind"><div v-if="kind==='story'" class="nav-label production-label">故事与制作</div><button class="nav-item" :class="{active:section===kind}" @click="section=kind"><span>{{ catalog[kind].icon }}</span>{{ catalog[kind].label }}<b>{{ count(kind) }}</b></button></template></nav>
      <button class="nav-item comic-nav" :class="{active:section==='comic'}" @click="section='comic'"><span>▣</span>漫画书 <b>{{ comicPages.length }}</b></button>
      <button class="nav-item generation-nav" :class="{active:section==='generation'}" @click="section='generation'"><span>✦</span>整合到待办 <b>→</b></button>
      <button class="nav-item tasks-nav" :class="{active:section==='tasks'}" @click="section='tasks'"><span>☑</span>待办任务 <b>{{ pendingJobs.length }}</b></button>
      <div class="sidebar-footer"><span class="status-dot"></span><div>本地创作空间<small>SQLite 持久保存 · v0.1.1</small></div></div>
    </aside>
    <main>
      <header class="topbar"><div><span class="breadcrumb">工作空间</span><span class="slash">/</span>{{ section==='projects' ? '项目管理' : store.project?.name ?? '未选择项目' }}<template v-if="meta"><span class="slash">/</span>{{ meta.label }}</template><template v-else-if="section==='generation'"><span class="slash">/</span>整合到待办</template><template v-else-if="section==='tasks'"><span class="slash">/</span>待办任务</template><template v-else-if="section==='comic'"><span class="slash">/</span>漫画书</template></div><span class="local-pill"><span class="status-dot"></span>{{ store.loading ? '处理中…' : '本地模式' }}</span></header>
      <div class="page">
        <div v-if="store.error" class="alert" role="alert">{{ store.error }}<button @click="store.error=''">关闭</button></div>
        <div v-if="notice" class="notice" role="status">{{ notice }}<button @click="notice=''">×</button></div>
        <template v-if="section==='projects'">
          <div class="heading"><div><div class="eyebrow">YOUR CREATIVE WORKSPACE</div><h1>每个好故事，从这里开始<span>。</span></h1><p>管理你的短剧与漫画，让设定、人物和灵感各就其位。</p></div><button class="primary" @click="editProject()">＋ 新建项目</button></div>
          <div class="overview"><div><span>创作项目</span><strong>{{ store.projects.length.toString().padStart(2,'0') }}</strong></div><div><span>设定与人物</span><strong>{{ store.entries.filter(e => ['world','character','location'].includes(e.kind)).length.toString().padStart(2,'0') }}</strong></div><div><span>素材资源</span><strong>{{ store.entries.filter(e=>e.kind==='asset').length.toString().padStart(2,'0') }}</strong></div><div><span>故事镜头</span><strong>{{ store.entries.filter(e=>e.kind==='shot').length.toString().padStart(2,'0') }}</strong></div></div>
          <div class="section-title"><h2>我的项目 <span>{{ store.projects.length }}</span></h2><span>保存在这台电脑上</span></div>
          <div class="project-grid"><article v-for="(project,index) in store.projects" :key="project.id" class="project-card"><button class="project-cover" :class="'tone-'+index%3" @click="openProject(project.id)"><span class="cover-tag">{{ project.format }}</span><div class="cover-art">{{ project.name.slice(0,1) }}</div><span class="cover-caption">STORY IN THE MAKING</span></button><div class="project-info"><button class="project-name" @click="openProject(project.id)">{{ project.name }}</button><p>{{ project.description || '还没有简介，写下这个故事的第一束灵感。' }}</p><div class="project-bottom"><span>{{ store.entries.filter(e=>e.projectId===project.id).length }} 个条目</span><div><button class="text-btn" @click="editProject(project)">编辑</button><button class="text-btn muted" @click="pendingDelete={id:project.id,project:true,name:project.name}">删除</button></div></div></div></article><button class="new-project-card" @click="editProject()"><span>＋</span><strong>开启一个新故事</strong><small>短剧 · 漫画 · 灵感企划</small></button></div>
          <div class="workflow"><span class="workflow-icon">✧</span><div><strong>从设定，到画面。</strong><p>世界书 → 人物与场景 → 剧情 → 场 → 镜头 → 关联素材</p></div><span class="workflow-note">让创作井然有序</span></div>
        </template>
        <template v-else-if="section==='comic'">
          <div class="heading"><div><div class="eyebrow">{{ store.project?.name || 'COMIC BOOK' }}</div><h1>漫画书<span>。</span></h1><p>按故事线装订成册，正文与番外依剧情节点翻阅。</p></div><div v-if="store.project" class="comic-heading-actions"><span class="comic-count">{{ mainComicCount }} 页 · {{ extraComicCount }} 番外 · {{ cgImages.length }} CG</span><button v-if="comicView==='cg'" class="primary" :disabled="store.loading" @click="openCgImport">＋ 收录 CG</button><button v-else class="primary" :disabled="store.loading" @click="openComicImport">＋ 手动录入单页</button></div></div>
          <div v-if="!store.project" class="empty-state"><h2>请先创建或选择故事项目</h2></div>
          <template v-else>
            <div class="comic-tabs"><button :class="{selected:comicView==='pages'}" @click="comicView='pages'">成品 <span>{{ comicPages.length }}</span></button><button :class="{selected:comicView==='cg'}" @click="comicView='cg'">CG 馆 <span>{{ cgImages.length }}</span></button><button :class="{selected:comicView==='discarded'}" @click="comicView='discarded'">废图 <span>{{ discardedPages.length }}</span></button></div>
            <div v-if="comicView==='pages'" class="comic-volumes" aria-label="按故事线选择漫画册">
              <button :class="{selected:comicStoryId==='all'}" @click="comicStoryId='all'">全册 <small>{{ comicPages.length }} 张</small></button>
              <button v-for="volume in comicVolumes" :key="volume.story.id" :class="{selected:comicStoryId===volume.story.id}" @click="comicStoryId=volume.story.id"><strong>{{ volume.story.name }}</strong><small>{{ volume.story.category==='漫画分册' ? `${volume.pages.length} 张草稿` : `${volume.finished.length}/${volume.planned.length || '待规划'} 正文 · ${volume.extras} 番外` }}</small></button>
              <button v-if="unboundComicPages.length" :class="{selected:comicStoryId==='unbound'}" @click="comicStoryId='unbound'">待归册 <small>{{ unboundComicPages.length }} 张</small></button>
            </div>
            <section v-if="comicView==='pages' && comicStoryId!=='all' && comicStoryId!=='unbound'" class="comic-volume-note">
              <template v-for="volume in comicVolumes" :key="volume.story.id"><template v-if="volume.story.id===comicStoryId"><h2>{{ volume.story.name }}</h2><p>{{ volume.story.content }}</p><small v-if="volume.story.category==='漫画分册'">画库草稿归档 · {{ volume.pages.length }} 张，按生成时间和剧情节点排列</small><small v-else-if="volume.planned.length">已规划 {{ volume.planned.length }} 页，成图 {{ volume.finished.length }} 页；待制作：{{ volume.planned.filter(number => !volume.finished.includes(number)).join('、') || '无' }}</small><small v-else>这一故事线尚未规划漫画页。</small></template></template>
            </section>
            <div v-if="!displayedComicPages.length" class="empty-state"><span>▣</span><h2>{{ comicView === 'pages' ? comicStoryId==='all' ? '这本漫画书还没有页面' : '这一分册还没有页面' : comicView === 'cg' ? 'CG 馆还没有作品' : '还没有废图' }}</h2><p>{{ comicView === 'pages' ? '完成整合生成后，成图会收录到这里。' : comicView === 'cg' ? '点击「收录 CG」，加入精品单图。' : '移入废图的页面会保留在这里，方便复查或恢复。' }}</p></div>
            <div v-else-if="comicView==='cg'" class="cg-layout">
              <div class="cg-grid"><button v-for="image in cgImages" :key="image.id" class="cg-card" :class="{chosen:selectedId===image.id}" @click="selectedId=image.id"><img v-if="cgPreviews[image.id]" :src="cgPreviews[image.id]" :alt="image.name"/><span v-else class="cg-card-placeholder">图片较大 · 点击查看文件</span><strong>{{ image.name }}</strong><small>{{ image.content || '精品单图' }}</small></button></div>
              <article v-if="selected && selected.category==='CG馆'" class="comic-reader cg-reader"><div class="comic-reader-heading"><strong>{{ selected.name }}</strong><span>CG 馆</span></div><img v-if="preview" :src="preview" :alt="selected.name"/><p v-else class="muted">图片超过预览大小限制时，可在文件夹中查看。</p><p v-if="selected.content">{{ selected.content }}</p><div class="comic-reader-actions"><button class="secondary" @click="revealAsset(selected.id)">在文件夹中查看</button><button class="secondary" :disabled="store.loading" @click="removeCgImage(selected)">移回素材库</button></div></article>
            </div>
            <div v-else class="comic-layout">
              <div class="comic-page-list">
                <template v-if="comicView === 'discarded'"><button v-for="page in discardedPages" :key="page.id" class="comic-page-link" :class="{chosen:selectedId===page.id}" @click="selectedId=page.id"><strong>{{ comicPageLabel(page) }}</strong><span>{{ page.name }}</span></button></template>
                <div v-for="group in comicView === 'pages' ? comicGroups : []" :key="group.pageNumber" class="comic-page-group">
                  <div class="comic-page-row">
                    <button v-if="group.main" class="comic-page-link" :class="{chosen:selectedId===group.main.id}" @click="selectedId=group.main.id"><strong>{{ comicPageLabel(group.main) }}</strong><span>{{ group.main.name }}</span></button>
                    <div v-else class="comic-page-placeholder">第 {{ group.pageNumber }} 页 · 尚无正文</div>
                    <button v-if="group.main && group.extras.length" class="comic-expand" :aria-expanded="expandedComicPages.includes(group.pageNumber)" :aria-label="`${expandedComicPages.includes(group.pageNumber) ? '收起' : '展开'}第 ${group.pageNumber} 页的 ${group.extras.length} 张番外`" @click="toggleComicPageGroup(group.pageNumber, group.main.id)"><span aria-hidden="true">{{ expandedComicPages.includes(group.pageNumber) ? '⌄' : '›' }}</span><small>{{ group.extras.length }} 番外</small></button>
                  </div>
                  <div v-if="group.extras.length && (!group.main || expandedComicPages.includes(group.pageNumber))" class="comic-page-children">
                    <button v-for="extra in group.extras" :key="extra.id" class="comic-page-link comic-extra-link" :class="{chosen:selectedId===extra.id}" @click="selectedId=extra.id"><strong>番外 {{ extra.data.extraIndex || '·' }}</strong><span>{{ extra.name }}</span></button>
                  </div>
                </div>
              </div>
              <article class="comic-reader"><div class="comic-reader-heading"><strong>{{ selected?.name }}</strong><span>{{ selected ? comicPageLabel(selected) : '' }}</span></div><img v-if="preview" :src="preview" :alt="selected?.name"/><p v-else class="muted">图片加载中，或图片超过预览大小限制。可在素材库中打开文件夹查看。</p><p>{{ selected?.content }}</p><p v-if="comicView==='discarded' && selected?.data.rejectReason" class="muted">废图原因：{{ selected.data.rejectReason }}</p><div class="comic-reader-actions"><button class="secondary" :disabled="!selected || displayedComicPages[0]?.id===selected.id" @click="selectedId=displayedComicPages[Math.max(0,displayedComicPages.findIndex(page=>page.id===selectedId)-1)].id">上一页</button><button class="secondary" :disabled="!selected || displayedComicPages[displayedComicPages.length-1]?.id===selected.id" @click="selectedId=displayedComicPages[Math.min(displayedComicPages.length-1,displayedComicPages.findIndex(page=>page.id===selectedId)+1)].id">下一页</button><button v-if="selected" class="secondary" :disabled="store.loading" @click="moveComicPage(selected, comicView==='pages' ? '废图' : '漫画书')">{{ comicView==='pages' ? '移入废图' : '恢复到成品' }}</button></div></article>
            </div>
          </template>
        </template>
        <template v-else-if="section==='generation'">
          <div class="heading"><div><div class="eyebrow">FROM STORY TO IMAGE</div><h1>整合到待办<span>。</span></h1><p>选定一场戏，检查世界书、人物、场景、参考图和分镜的组合，再保存到待办任务区。</p></div></div>
          <div v-if="!store.project" class="empty-state"><h2>请先创建或选择项目</h2></div>
          <template v-else>
            <div class="generation-grid"><section class="generation-card"><h2>制作范围</h2><label>场景<select v-model="generationSceneId"><option value="">请选择场</option><option v-for="scene in generationScenes" :key="scene.id" :value="scene.id">{{ nameOf(scene.parentId) }} / {{ scene.name }}</option></select></label><label>提示词模板<select v-model="generationPromptId"><option value="">使用默认漫画规则</option><option v-for="item in generationPrompts" :key="item.id" :value="item.id">{{ item.name }}</option></select></label><p class="muted">分镜会按“顺序”字段排列；人物和场景的关联参考图自动加入。</p><h3>世界书</h3><div class="generation-checks"><label v-for="entry in links('world')" :key="entry.id"><input v-model="generationWorldIds" type="checkbox" :value="entry.id"/>{{ entry.name }}</label></div><h3>人物卡</h3><div class="generation-checks"><label v-for="entry in links('character')" :key="entry.id"><input v-model="generationCharacterIds" type="checkbox" :value="entry.id"/>{{ entry.name }}</label></div><h3>补充场景卡</h3><div class="generation-checks"><label v-for="entry in links('location')" :key="entry.id"><input v-model="generationLocationIds" type="checkbox" :value="entry.id"/>{{ entry.name }}</label></div></section>
            <section class="generation-card generation-preview"><div class="generation-card-heading"><h2>整合预览</h2><span>{{ generationDraft.shotIds.length }} 个分镜 · {{ generationDraft.references.length }} 张参考图</span></div><p v-for="error in generationDraft.errors" :key="error" class="generation-error">{{ error }}</p><p v-for="warning in generationDraft.warnings" :key="warning" class="generation-warning">{{ warning }}</p><div v-if="generationDraft.references.length" class="reference-list"><strong>参考图</strong><span v-for="reference in generationDraft.references" :key="reference.id">{{ reference.name }}</span></div><textarea :value="generationDraft.prompt" readonly rows="22" aria-label="整合提示词预览"/><div class="generation-actions"><button class="secondary" @click="copyPrompt(generationDraft.prompt)">复制预览</button><button class="primary" :disabled="store.loading || !!generationDraft.errors.length" @click="createGenerationJob">加入待办任务</button></div><p class="muted">加入后会保存整合提示词和参考图。需要制作时，你可以在对话中让映册处理待办任务。</p></section></div>
          </template>
        </template>
        <template v-else-if="section==='tasks'">
          <div class="heading"><div><div class="eyebrow">CREATION QUEUE</div><h1>待办任务<span>。</span></h1><p>按当前故事项目收录已整合的漫画生成任务。你决定何时让映册开始处理。</p></div><button v-if="store.project" class="secondary" @click="section='generation'">＋ 整合新任务</button></div>
          <div v-if="!store.project" class="empty-state"><h2>请先创建或选择项目</h2></div>
          <template v-else>
            <section class="generation-card generation-history">
              <div class="generation-card-heading"><h2>等待处理</h2><span>{{ pendingJobs.length }} 项</span></div>
              <p v-if="!pendingJobs.length" class="muted">还没有待办任务。先整合一场戏，保存到这里。</p>
              <div v-for="job in pendingJobs" :key="job.id" class="generation-job">
                <div><strong>{{ job.sceneName }}</strong><small>{{ job.createdAt.slice(0,16).replace('T',' ') }} · {{ job.shotIds.length }} 个分镜 · {{ job.references.length }} 张参考图</small></div>
                <div class="generation-job-actions"><button class="secondary" @click="copyHandoff(job)">复制任务说明</button><button class="secondary" @click="openGenerationFolder(job.id)">打开资料文件夹</button><button class="danger-text" @click="pendingJobDelete=job">删除</button></div>
              </div>
            </section>
            <section v-if="completedJobs.length" class="generation-card generation-history">
              <div class="generation-card-heading"><h2>已完成</h2><span>{{ completedJobs.length }} 项</span></div>
              <div v-for="job in completedJobs" :key="job.id" class="generation-job"><div><strong>{{ job.sceneName }}</strong><small>{{ job.createdAt.slice(0,16).replace('T',' ') }} · 成图已入库</small></div><button class="secondary" @click="openGenerationFolder(job.id)">打开资料文件夹</button></div>
            </section>
          </template>
        </template>
        <template v-else-if="meta">
          <div class="heading"><div><div class="eyebrow">{{ store.project?.name || 'CREATIVE LIBRARY' }}</div><h1>{{ meta.label }}<span>。</span></h1><p>{{ meta.hint }}</p></div><button v-if="store.project" class="primary" :disabled="store.loading" @click="section==='asset' ? importAssets() : editEntry()">＋ {{ section==='asset' ? '导入素材' : '新建条目' }}</button></div>
          <div v-if="!store.project" class="empty-state"><span>▦</span><h2>先创建你的第一个项目</h2><p>世界书、人物、场景与素材，都会保存在各自的项目里。</p><button class="primary" @click="editProject()">新建项目</button></div>
          <template v-else>
            <div class="library-toolbar"><div class="tabs"><button :class="{selected:filter==='全部'}" @click="filter='全部'">全部 <span>{{ count(section as Kind) }}</span></button><select aria-label="按分类筛选" v-model="filter"><option value="全部">所有分类</option><option v-for="category in meta.categories" :key="category" :value="category">{{ categoryLabel(category) }}</option></select></div><input class="search" v-model="query" placeholder="搜索名称或内容…" aria-label="搜索条目"/></div>
            <div class="library-layout" :class="{inspecting:selected}"><div><div v-if="!visible.length" class="empty-state"><span>{{ meta.icon }}</span><h2>{{ query || filter!=='全部' ? '没有找到匹配的条目' : `你的${meta.label}，等待第一笔` }}</h2><p>{{ query || filter!=='全部' ? '试试其他关键词，或切换分类。' : '添加一条设定，逐步搭建属于这个故事的创作资料。' }}</p><button v-if="!query && filter==='全部'" class="secondary" :disabled="store.loading" @click="section==='asset' ? importAssets() : editEntry()">{{ section==='asset' ? '导入本地素材' : '创建第一条' }}</button></div><div v-else class="entry-grid"><button v-for="entry in visible" :key="entry.id" class="entry-card" :class="{chosen:selectedId===entry.id}" @click="selectedId=entry.id"><div class="entry-top"><span class="entry-icon">{{ meta.icon }}</span><span class="tag">{{ categoryLabel(entry.category) }}</span></div><h3>{{ entry.name }}</h3><p>{{ entry.content || (entry.kind==='asset' ? entry.data.originalName : '还没有补充详细内容') }}</p><div class="entry-foot"><span>{{ entry.parentId ? nameOf(entry.parentId) : '更新于 '+entry.updatedAt.slice(0,10) }}</span><span>↗</span></div></button></div></div>
              <aside v-if="selected" class="inspector"><div class="inspector-top"><span>条目详情</span><button class="text-btn" @click="selectedId=''">✕</button></div><span class="tag">{{ categoryLabel(selected.category) }}</span><h2>{{ selected.name }}</h2><img v-if="preview" :src="preview" class="asset-preview" :alt="selected.kind==='character' ? `${selected.name}角色图` : '素材预览'"/><p v-if="selected.kind==='asset' && !preview" class="muted">影音素材或超过 15 MB 的图片，可在文件夹中查看。</p><p v-if="selected.kind==='character' && !selected.data.assetId" class="muted">尚未设置角色图。</p><div v-if="selected.parentId" class="detail-field"><label>所属{{ selected.kind==='shot' ? '场' : '剧情' }}</label><p>{{ nameOf(selected.parentId) }}</p></div><div class="detail-field"><label>内容 / 设定</label><p class="preserve">{{ selected.content || '暂无内容' }}</p></div><template v-for="(value,key) in selected.data" :key="key"><div v-if="value && !['fileName','mime','originalName','size'].includes(key)" class="detail-field"><label>{{ key==='assetId' && selected.kind==='character' ? '角色图' : (({characterId:'关联人物',locationId:'关联场景',assetId:'参考素材',appearance:'外貌 / 服装',personality:'性格 / 身份',prompt:'提示词',time:'时间 / 氛围',camera:'运镜',dialogue:'台词',duration:'时长（秒）',order:'顺序',status:'制作状态'} as Record<string,string>)[key] || key) }}</label><p class="preserve">{{ key.endsWith('Id') ? nameOf(value) : value }}</p></div></template><div class="detail-actions"><button class="secondary" @click="editEntry(selected)">编辑条目</button><button v-if="selected.kind==='character'" class="secondary" :disabled="store.loading" @click="changeCharacterImage(selected.id)">{{ selected.data.assetId ? '更换角色图' : '添加角色图' }}</button><button v-if="selected.kind==='prompt'" class="secondary" @click="copyPrompt(selected.content)">复制提示词</button><button v-if="selected.kind==='asset'" class="secondary" @click="revealAsset(selected.id)">在文件夹中查看</button><button class="danger-text" @click="pendingDelete={id:selected.id,project:false,name:selected.name}">删除条目</button></div></aside>
            </div>
          </template>
        </template>
        <footer class="page-footer">映册 · 把灵感，变成有迹可循的故事。<span>AI CREATIVE STUDIO</span></footer>
      </div>
    </main>
    <div v-if="modal" class="modal-backdrop" @click.self="!store.loading && (modal=null)"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="editor-title"><div class="modal-heading"><div><div class="eyebrow">{{ modal==='project' ? 'PROJECT' : 'CREATIVE ENTRY' }}</div><h2 id="editor-title">{{ form.id ? '编辑' : '新建' }}{{ modal==='project' ? '项目' : meta?.label }}</h2></div><button class="text-btn" :disabled="store.loading" @click="modal=null">✕</button></div><form @submit.prevent="save"><label>名称 <em>*</em><input v-model="form.name" required maxlength="200" placeholder="给它一个名字" autofocus/></label><template v-if="modal==='project'"><label>项目类型<select v-model="form.format"><option>短剧</option><option>漫画</option><option>其他</option></select></label><label>项目简介<textarea v-model="form.description" rows="4" placeholder="这是一个怎样的故事？"/></label></template><template v-else><div class="form-row"><label>分类<select v-model="form.category"><option v-for="category in meta?.categories" :key="category" :value="category">{{ categoryLabel(category) }}</option></select></label><label v-if="section==='scene' || section==='shot'">所属{{ section==='shot' ? '场' : '剧情' }} <em>*</em><select v-model="form.parentId" required><option v-for="parent in parents" :key="parent.id" :value="parent.id">{{ parent.name }}</option></select></label></div><label>{{ section==='prompt' ? '提示词正文' : '内容 / 设定' }}<textarea v-model="form.content" rows="5" placeholder="记录设定、描述或创作要求…"/></label><template v-if="section==='character'"><label>外貌 / 服装<textarea v-model="form.data.appearance" rows="2"/></label><label>性格 / 身份<input v-model="form.data.personality"/></label></template><label v-if="['location','scene'].includes(section)">时间 / 氛围<input v-model="form.data.time" placeholder="例如：黄昏，雨后的老街"/></label><div v-if="['scene','shot','asset','prompt'].includes(section)" class="form-row"><label>关联人物<select v-model="form.data.characterId"><option value="">未关联</option><option v-for="entry in links('character')" :key="entry.id" :value="entry.id">{{ entry.name }}</option></select></label><label>关联场景<select v-model="form.data.locationId"><option value="">未关联</option><option v-for="entry in links('location')" :key="entry.id" :value="entry.id">{{ entry.name }}</option></select></label></div><template v-if="section==='shot'"><div class="form-row"><label>顺序<input v-model="form.data.order" type="number" min="1"/></label><label>时长（秒）<input v-model="form.data.duration" type="number" min="0" step="0.1"/></label></div><label>运镜<input v-model="form.data.camera" placeholder="固定 / 推 / 拉 / 跟随…"/></label><label>台词<textarea v-model="form.data.dialogue" rows="2"/></label><label>制作状态<select v-model="form.data.status"><option value="">未开始</option><option>待生成</option><option>制作中</option><option>已完成</option></select></label></template><label v-if="['character','location','shot'].includes(section)">参考素材<select v-model="form.data.assetId"><option value="">未关联</option><option v-for="entry in links('asset')" :key="entry.id" :value="entry.id">{{ entry.name }}</option></select></label><label v-if="['character','location','shot'].includes(section)">生成提示词<textarea v-model="form.data.prompt" rows="3"/></label></template><div v-if="store.error" class="form-error" role="alert">{{ store.error }}</div><div class="modal-actions"><button type="button" class="secondary" :disabled="store.loading" @click="modal=null">取消</button><button class="primary" :disabled="store.loading">{{ store.loading ? '保存中…' : '保存' }}</button></div></form></section></div>
    <div v-if="comicImportOpen" class="modal-backdrop" @click.self="!store.loading && (comicImportOpen=false)"><section class="modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="comic-import-title"><div class="modal-heading"><div><div class="eyebrow">COMIC BOOK</div><h2 id="comic-import-title">手动录入漫画单页</h2></div><button class="text-btn" :disabled="store.loading" @click="comicImportOpen=false">✕</button></div><form @submit.prevent="saveManualComicPage"><label>类型<select v-model="comicForm.pageType" @change="selectComicPageType"><option value="main">正文页</option><option value="extra">番外（同一剧情节点的扩写）</option></select></label><label>关联场景{{ comicForm.pageType === 'extra' ? ' *' : '（可选）' }}<select v-model="comicForm.sceneId" :required="comicForm.pageType === 'extra'" @change="selectComicScene"><option value="">{{ comicForm.pageType === 'extra' ? '请选择剧情节点' : '不关联' }}</option><option v-for="scene in generationScenes" :key="scene.id" :value="scene.id">{{ scene.name }}</option></select></label><label>页码 <em>*</em><input v-model.number="comicForm.pageNumber" type="number" min="1" step="1" required/></label><label>名称<input v-model="comicForm.name" maxlength="200" :placeholder="comicForm.pageType === 'extra' ? `${store.project?.name || '漫画'}｜第 ${comicForm.pageNumber} 页番外` : `${store.project?.name || '漫画'}｜漫画第 ${comicForm.pageNumber} 页`"/></label><p class="muted">{{ comicForm.pageType === 'extra' ? '番外可在同一剧情节点追加多张，不替换正文原图。' : '正文页按页码排列；同一页码只能有一张成品。' }}提交后选择本机 PNG、JPEG、WebP 或 GIF 图片。</p><div v-if="store.error" class="form-error" role="alert">{{ store.error }}</div><div class="modal-actions"><button type="button" class="secondary" :disabled="store.loading" @click="comicImportOpen=false">取消</button><button class="primary" :disabled="store.loading">选择图片并录入</button></div></form></section></div>
    <div v-if="cgImportOpen" class="modal-backdrop" @click.self="!store.loading && (cgImportOpen=false)"><section class="modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="cg-import-title"><div class="modal-heading"><div><div class="eyebrow">CG GALLERY</div><h2 id="cg-import-title">收录精品单图</h2></div><button class="text-btn" :disabled="store.loading" @click="cgImportOpen=false">✕</button></div><form @submit.prevent="saveCgImage"><label>作品名称<input v-model="cgForm.name" maxlength="200" placeholder="不填则使用图片文件名" autofocus/></label><label>作品说明<textarea v-model="cgForm.description" rows="3" maxlength="2000" placeholder="可记录画面亮点或创作备注"/></label><p class="muted">选择本机 PNG、JPEG、WebP 或 GIF 图片。CG 馆独立收录，不占漫画页码。</p><div v-if="store.error" class="form-error" role="alert">{{ store.error }}</div><div class="modal-actions"><button type="button" class="secondary" :disabled="store.loading" @click="cgImportOpen=false">取消</button><button class="primary" :disabled="store.loading">选择图片并收录</button></div></form></section></div>
    <div v-if="pendingDelete" class="modal-backdrop"><section class="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">删除「{{ pendingDelete.name }}」？</h2><p>{{ pendingDelete.project ? '该项目及其中的所有条目都会删除。' : '如果此条目是剧情或场，下属的场与镜头也会一并删除。其他条目的相关引用会解除。' }}此操作不能撤销。</p><p class="muted">导入的素材文件会保留在本地资料目录中。</p><p v-if="store.error" class="form-error">{{ store.error }}</p><div class="modal-actions"><button class="secondary" :disabled="store.loading" @click="pendingDelete=null">取消</button><button class="danger" :disabled="store.loading" @click="remove">确认删除</button></div></section></div>
    <div v-if="pendingJobDelete" class="modal-backdrop"><section class="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-job-title"><h2 id="delete-job-title">删除待办「{{ pendingJobDelete.sceneName }}」？</h2><p>该任务保存的整合提示词和参考图副本会删除。故事资料、原始素材和漫画书图片不会受影响。此操作不能撤销。</p><p v-if="store.error" class="form-error">{{ store.error }}</p><div class="modal-actions"><button class="secondary" :disabled="store.loading" @click="pendingJobDelete=null">取消</button><button class="danger" :disabled="store.loading" @click="deleteGenerationJob">确认删除</button></div></section></div>
  </div>
</template>
