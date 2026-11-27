import { app, BrowserWindow, ipcMain, dialog, shell, clipboard } from 'electron';
import { join, extname, basename, resolve, relative, isAbsolute } from 'node:path';
import { mkdirSync, copyFileSync, readFileSync, statSync, unlinkSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { openDatabase } from './database';
import { startAutomation, type Method } from './automation';
import { composeGeneration } from '../shared/generation';
import type { CgImageInput, ComicPageInput, GenerationJob, GenerationSelection } from '../shared/types';

const smoke = process.argv.includes('--smoke-test');
if (smoke) app.setPath('userData', join(app.getAppPath(), '.smoke-data'));
if (process.env.YINGCE_TEST_DATA) app.setPath('userData', resolve(process.env.YINGCE_TEST_DATA));
if (smoke) setTimeout(() => {console.error('Smoke test timed out'); app.exit(1);}, 60000).unref();
app.setName('映册 AI 创作工作台');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  let win: BrowserWindow | null = null;
  app.on('second-instance', () => {win?.restore(); win?.focus();});
  app.whenReady().then(async () => {
    const dataRoot = join(app.getPath('userData'), 'studio');
    const assetRoot = join(dataRoot, 'assets');
    const jobRoot = join(dataRoot, 'generation-jobs');
    mkdirSync(assetRoot, {recursive: true});
    mkdirSync(jobRoot, {recursive: true});
    const fixture = join(app.getPath('userData'), 'fixture.png');
    if (smoke) writeFileSync(fixture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSfoAAAAASUVORK5CYII=', 'base64'));
    const database = await openDatabase(join(dataRoot, 'studio.sqlite'));
    app.on('will-quit', () => database.close());
    const assetFile = (id: string) => {
      const entry = database.getEntry(id);
      if (!entry || entry.kind !== 'asset' || !entry.data.fileName || basename(entry.data.fileName) !== entry.data.fileName) throw new Error('素材不存在');
      return {entry, file: join(assetRoot, entry.data.fileName)};
    };
    const methods: Record<string, Method> = {};
    function handle(channel: string, action: (...args: any[]) => unknown) {
      const name = channel.replace('studio:', 'studio.');
      const effect = /save-|delete-|import-/.test(channel) ? 'write' : channel.endsWith('reveal-asset') ? 'opens-folder' : 'read';
      const call = async (...args: any[]) => {
        try { return await action(...args); }
        finally { if (effect === 'write' && win && !win.isDestroyed()) win.webContents.send('studio:changed'); }
      };
      if (channel !== 'studio:import-assets') methods[name] = { args: channel === 'studio:load' ? [] : [channel.includes('save-') ? 'input' : 'id'], effect, call };
      ipcMain.handle(channel, (event, ...args) => {
        if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('无效请求来源');
        return call(...args);
      });
    }
    handle('studio:load', database.load);
    handle('studio:save-project', database.saveProject);
    handle('studio:delete-project', database.deleteProject);
    handle('studio:save-entry', input => database.saveEntry(input));
    handle('studio:delete-entry', database.deleteEntry);
    async function importAssetPaths(projectId: string, filePaths: string[]) {
      if (!database.load().projects.some(p => p.id === projectId)) throw new Error('请先选择项目');
      if (!Array.isArray(filePaths) || filePaths.length > 100 || filePaths.some(p => typeof p !== 'string' || !isAbsolute(p))) throw new Error('请提供最多 100 个绝对文件路径');
      let count = 0;
      const mime: Record<string,string> = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg'};
      try {
        for (const source of filePaths) {
          const extension = extname(source).toLowerCase();
          if (!mime[extension]) throw new Error('不支持此文件格式');
          const size = statSync(source).size;
          if (size > 1024 * 1024 * 1024) throw new Error('单个素材不能超过 1 GB');
          const fileName = randomUUID() + extension;
          const target = join(assetRoot, fileName);
          copyFileSync(source, target);
          try { database.saveEntry({projectId, kind: 'asset', name: basename(source), category: mime[extension].split('/')[0], content: '', data: {fileName, originalName: basename(source), mime: mime[extension], size: String(size)}}, true); }
          catch (error) {unlinkSync(target); throw error;}
          count++;
        }
      } catch(error) {throw new Error(`已导入 ${count} 个素材，其余导入失败：${error instanceof Error ? error.message : error}`);}
      return count;
    }
    handle('studio:import-assets', async (projectId: string) => {
      const result = smoke ? {canceled: false, filePaths: [fixture]} : await dialog.showOpenDialog(win!, {title: '导入图片、视频或音频', properties: ['openFile', 'multiSelections'], filters: [{name: '创作素材', extensions: ['png','jpg','jpeg','webp','gif','mp4','mov','webm','mp3','wav','ogg']}]});
      return result.canceled ? 0 : importAssetPaths(projectId, result.filePaths);
    });
    handle('studio:preview-asset', (id: string) => {const {entry, file} = assetFile(id); if (!entry.data.mime.startsWith('image/') || statSync(file).size > 15 * 1024 * 1024) return null; return `data:${entry.data.mime};base64,${readFileSync(file).toString('base64')}`;});
    handle('studio:reveal-asset', (id: string) => {shell.showItemInFolder(assetFile(id).file);});
    methods['studio.import-assets'] = { args: ['projectId', 'absolutePaths'], effect: 'write', call: async (id, paths) => {
      try { return await importAssetPaths(id, paths); }
      finally { if (win && !win.isDestroyed()) win.webContents.send('studio:changed'); }
    } };
    methods['studio.copy-prompt'] = { args: ['id'], effect: 'clipboard', call: (id: string) => {
      const entry = database.getEntry(id);
      if (!entry || entry.kind !== 'prompt') throw new Error('提示词不存在');
      clipboard.writeText(entry.content);
    } };
    const jobFile = (id: string) => {
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw new Error('生成任务编号无效');
      return join(jobRoot, id, 'job.json');
    };
    const readJob = (id: string): GenerationJob => {
      const file = jobFile(id);
      if (!existsSync(file)) throw new Error('生成任务不存在');
      const job = JSON.parse(readFileSync(file, 'utf8')) as GenerationJob;
      if (job.id !== id) throw new Error('生成任务资料损坏');
      return job;
    };
    const saveJob = (job: GenerationJob) => writeFileSync(jobFile(job.id), JSON.stringify(job, null, 2), 'utf8');
    const registerGeneration = (name: string, args: string[], effect: Method['effect'], call: (...args: any[]) => unknown) => {
      const run = async (...values: any[]) => {
        const result = await call(...values);
        if (effect === 'write' && win && !win.isDestroyed()) win.webContents.send('studio:changed');
        return result;
      };
      methods[`studio.${name}`] = {args, effect, call: run};
      ipcMain.handle(`studio:${name}`, (event, ...values) => {
        if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('无效请求来源');
        return run(...values);
      });
    };
    const addComicPage = (input: ComicPageInput, absolutePath: string) => {
      if (!input || typeof input !== 'object' || typeof input.projectId !== 'string') throw new Error('请选择故事项目');
      const project = database.load().projects.find(item => item.id === input.projectId);
      if (!project) throw new Error('项目不存在');
      const pageNumber = Number(input.pageNumber);
      if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error('页码必须是正整数');
      const pageType = input.pageType ?? 'main';
      if (pageType !== 'main' && pageType !== 'extra') throw new Error('漫画页类型无效');
      const pages = database.load().entries.filter(item => item.projectId === project.id && item.kind === 'asset' && (item.category === '漫画书' || item.category === '废图'));
      const existing = pages.find(item => item.category === '漫画书' && item.data.pageType !== 'extra' && Number(item.data.pageNumber) === pageNumber);
      if (pageType === 'main' && existing) throw new Error(`漫画书第 ${pageNumber} 页已有成品；可选择「番外」扩展同一剧情节点`);
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (name.length > 200) throw new Error('名称不能超过 200 字');
      const scene = input.sceneId ? database.getEntry(input.sceneId) : null;
      if (input.sceneId && (!scene || scene.projectId !== project.id || scene.kind !== 'scene')) throw new Error('关联场不属于当前项目');
      if (pageType === 'extra' && !scene) throw new Error('番外需要关联一个剧情节点');
      if (scene?.data.pageNumber && Number(scene.data.pageNumber) !== pageNumber) throw new Error('页码与关联场的页码不一致');
      if (pageType === 'main' && scene?.data.generatedAssetId) throw new Error('关联场已有成图；可选择「番外」扩展同一剧情节点');
      const extraIndex = pageType === 'extra' ? Math.max(0, ...pages.filter(item => item.data.pageType === 'extra' && item.data.sceneId === scene?.id).map(item => Number(item.data.extraIndex) || 0)) + 1 : 0;
      if (typeof absolutePath !== 'string' || !isAbsolute(absolutePath)) throw new Error('请选择本机图片');
      const extension = extname(absolutePath).toLowerCase();
      const mime: Record<string, string> = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'};
      if (!mime[extension]) throw new Error('漫画单页须为 PNG、JPEG、WebP 或 GIF 图片');
      const size = statSync(absolutePath).size;
      if (!size || size > 100 * 1024 * 1024) throw new Error('图片为空或超过 100 MB');
      const fileName = randomUUID() + extension;
      const target = join(assetRoot, fileName);
      copyFileSync(absolutePath, target);
      let assetId: string | null = null;
      try {
        assetId = database.saveEntry({projectId: project.id, kind: 'asset', name: name || (pageType === 'extra' ? `${project.name}｜漫画第 ${pageNumber} 页番外 ${extraIndex}` : `${project.name}｜漫画第 ${pageNumber} 页`), category: '漫画书', content: scene ? `${scene.name} · ${pageType === 'extra' ? '番外扩写' : '手动录入'}` : '手动录入漫画单页', parentId: null, data: {fileName, originalName: basename(absolutePath), mime: mime[extension], size: String(size), bookTitle: project.name, pageNumber: String(pageNumber), pageType, ...(pageType === 'extra' ? {extraIndex: String(extraIndex)} : {}), source: '手动录入', ...(scene ? {sceneId: scene.id} : {})}}, true);
        if (scene && pageType === 'main') database.saveEntry({...scene, data: {...scene.data, generatedAssetId: assetId}});
        return assetId;
      } catch (error) {
        if (assetId) database.deleteEntry(assetId);
        unlinkSync(target);
        throw error;
      }
    };
    registerGeneration('add-comic-page', ['input', 'absolutePath'], 'write', addComicPage);
    ipcMain.handle('studio:choose-comic-page', async (event, input: ComicPageInput) => {
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('无效请求来源');
      const result = await dialog.showOpenDialog(win, {title: '选择漫画单页图片', properties: ['openFile'], filters: [{name: '漫画图片', extensions: ['png','jpg','jpeg','webp','gif']}]});
      if (result.canceled) return null;
      const assetId = addComicPage(input, result.filePaths[0]);
      win.webContents.send('studio:changed');
      return assetId;
    });
    const addCgImage = (input: CgImageInput, absolutePath: string) => {
      if (!input || typeof input.projectId !== 'string') throw new Error('请选择故事项目');
      const project = database.load().projects.find(item => item.id === input.projectId);
      if (!project) throw new Error('项目不存在');
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const description = typeof input.description === 'string' ? input.description.trim() : '';
      if (name.length > 200 || description.length > 2000) throw new Error('名称或说明过长');
      if (typeof absolutePath !== 'string' || !isAbsolute(absolutePath)) throw new Error('请选择本机图片');
      const extension = extname(absolutePath).toLowerCase();
      const mime: Record<string, string> = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'};
      if (!mime[extension]) throw new Error('CG 图片须为 PNG、JPEG、WebP 或 GIF');
      const size = statSync(absolutePath).size;
      if (!size || size > 100 * 1024 * 1024) throw new Error('图片为空或超过 100 MB');
      const fileName = randomUUID() + extension;
      const target = join(assetRoot, fileName);
      copyFileSync(absolutePath, target);
      try {
        return database.saveEntry({projectId: project.id, kind: 'asset', name: name || basename(absolutePath, extension), category: 'CG馆', content: description, parentId: null, data: {fileName, originalName: basename(absolutePath), mime: mime[extension], size: String(size), source: '手动录入'}}, true);
      } catch (error) { unlinkSync(target); throw error; }
    };
    registerGeneration('add-cg-image', ['input', 'absolutePath'], 'write', addCgImage);
    ipcMain.handle('studio:choose-cg-image', async (event, input: CgImageInput) => {
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('无效请求来源');
      const result = await dialog.showOpenDialog(win, {title: '选择 CG 图片', properties: ['openFile'], filters: [{name: 'CG 图片', extensions: ['png','jpg','jpeg','webp','gif']}]});
      if (result.canceled) return null;
      const assetId = addCgImage(input, result.filePaths[0]);
      win.webContents.send('studio:changed');
      return assetId;
    });
    const setCharacterImage = (characterId: string, absolutePath: string) => {
      const character = database.getEntry(characterId);
      if (!character || character.kind !== 'character') throw new Error('角色不存在');
      if (typeof absolutePath !== 'string' || !isAbsolute(absolutePath)) throw new Error('请选择本机图片');
      const extension = extname(absolutePath).toLowerCase();
      const imageMime: Record<string, string> = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'};
      if (!imageMime[extension]) throw new Error('角色图须为 PNG、JPEG、WebP 或 GIF');
      const size = statSync(absolutePath).size;
      if (!size || size > 15 * 1024 * 1024) throw new Error('角色图须小于 15 MB');
      const fileName = randomUUID() + extension;
      const target = join(assetRoot, fileName);
      copyFileSync(absolutePath, target);
      let assetId: string | null = null;
      try {
        assetId = database.saveEntry({projectId: character.projectId, kind: 'asset', name: `${character.name}｜角色图`, category: 'image', content: '角色卡图片', parentId: null, data: {fileName, originalName: basename(absolutePath), mime: imageMime[extension], size: String(size), characterId: character.id}}, true);
        database.saveEntry({...character, data: {...character.data, assetId}});
        return assetId;
      } catch (error) {
        if (assetId) database.deleteEntry(assetId);
        unlinkSync(target);
        throw error;
      }
    };
    registerGeneration('set-character-image', ['characterId', 'absolutePath'], 'write', setCharacterImage);
    ipcMain.handle('studio:choose-character-image', async (event, characterId: string) => {
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('无效请求来源');
      const character = database.getEntry(characterId);
      if (!character || character.kind !== 'character') throw new Error('角色不存在');
      const result = await dialog.showOpenDialog(win, {title: `更换${character.name}的角色图`, properties: ['openFile'], filters: [{name: '图片', extensions: ['png','jpg','jpeg','webp','gif']}]});
      if (result.canceled) return null;
      const assetId = setCharacterImage(characterId, result.filePaths[0]);
      win.webContents.send('studio:changed');
      return assetId;
    });
    registerGeneration('compose-generation', ['selection'], 'read', (input: GenerationSelection) => composeGeneration(database.load(), input));
    registerGeneration('create-generation-job', ['selection'], 'write', (input: GenerationSelection) => {
      const draft = composeGeneration(database.load(), input);
      if (draft.errors.length) throw new Error(draft.errors.join('；'));
      const scene = database.getEntry(input.sceneId)!;
      const id = randomUUID();
      const folder = join(jobRoot, id);
      const references = draft.references.map((ref, index) => {
        const {file} = assetFile(ref.id);
        const fileName = `${String(index + 1).padStart(2, '0')}-${ref.id}${extname(file).toLowerCase()}`;
        return {...ref, fileName, path: join(folder, 'references', fileName), source: file};
      });
      for (const ref of references) if (!existsSync(ref.source)) throw new Error(`参考图已丢失：${ref.name}`);
      mkdirSync(join(folder, 'references'), {recursive: true});
      for (const ref of references) copyFileSync(ref.source, ref.path);
      const handoff = `请通过映册插件读取生成任务 ${id}（studio.read-generation-job），使用你内置的图片生成能力，根据任务的 prompt 和 references 生成漫画。完成后调用 studio.complete-generation-job，传入任务 ID 和生成图片的本机绝对路径，将结果写回映册漫画书。`;
      const job: GenerationJob = {id, projectId: input.projectId, sceneId: scene.id, sceneName: scene.name, createdAt: new Date().toISOString(), status: 'pending', prompt: draft.prompt, references: references.map(({source, ...ref}) => ref), shotIds: draft.shotIds, folder, handoff};
      saveJob(job);
      writeFileSync(join(folder, 'prompt.md'), draft.prompt, 'utf8');
      return job;
    });
    registerGeneration('list-generation-jobs', ['projectId'], 'read', (projectId: string) => {
      if (typeof projectId !== 'string') throw new Error('项目编号无效');
      return readdirSync(jobRoot, {withFileTypes: true}).filter(item => item.isDirectory() && /^[0-9a-f-]{36}$/.test(item.name))
        .flatMap(item => {try {return [readJob(item.name)];} catch {return [];}})
        .filter(job => job.projectId === projectId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    });
    registerGeneration('read-generation-job', ['id'], 'read', readJob);
    registerGeneration('delete-generation-job', ['id'], 'write', (id: string) => {
      const job = readJob(id);
      if (job.status !== 'pending') throw new Error('只能删除尚未完成的待办任务');
      const root = resolve(jobRoot);
      const folder = resolve(root, id);
      const pathWithinRoot = relative(root, folder);
      if (!pathWithinRoot || pathWithinRoot.startsWith('..') || isAbsolute(pathWithinRoot)) throw new Error('任务目录无效');
      rmSync(folder, {recursive: true});
    });
    registerGeneration('open-generation-folder', ['id'], 'opens-folder', (id: string) => shell.openPath(readJob(id).folder));
    registerGeneration('copy-generation-handoff', ['id'], 'clipboard', (id: string) => {clipboard.writeText(readJob(id).handoff);});
    registerGeneration('complete-generation-job', ['id', 'absolutePath'], 'write', (id: string, absolutePath: string) => {
      const job = readJob(id);
      if (job.status === 'completed') return job;
      if (typeof absolutePath !== 'string' || !isAbsolute(absolutePath)) throw new Error('请提供生成图片的本机绝对路径');
      const extension = extname(absolutePath).toLowerCase();
      const mime: Record<string, string> = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'};
      if (!mime[extension]) throw new Error('生成结果必须是 PNG、JPEG 或 WebP 图片');
      const size = statSync(absolutePath).size;
      if (!size || size > 100 * 1024 * 1024) throw new Error('图片为空或超过 100 MB');
      const fileName = randomUUID() + extension;
      const target = join(assetRoot, fileName);
      copyFileSync(absolutePath, target);
      let assetId: string;
      try {
        const project = database.load().projects.find(item => item.id === job.projectId);
        const scenePageNumber = Number(database.getEntry(job.sceneId)?.data.pageNumber);
        const pageNumber = Number.isInteger(scenePageNumber) && scenePageNumber > 0 ? scenePageNumber : Math.max(0, ...database.load().entries.filter(item => item.projectId === job.projectId && item.kind === 'asset' && item.category === '漫画书').map(item => Number(item.data.pageNumber) || 0)) + 1;
        assetId = database.saveEntry({projectId: job.projectId, kind: 'asset', name: `${project?.name ?? '漫画'}｜漫画第 ${pageNumber} 页`, category: '漫画书', content: `${job.sceneName} · 由生成任务 ${job.id} 导入`, parentId: null, data: {fileName, originalName: basename(absolutePath), mime: mime[extension], size: String(size), generationJobId: job.id, sceneId: job.sceneId, bookTitle: project?.name ?? '漫画', pageNumber: String(pageNumber)}}, true);
      } catch (error) { unlinkSync(target); throw error; }
      const scene = database.getEntry(job.sceneId);
      if (scene?.kind === 'scene') database.saveEntry({...scene, data: {...scene.data, generatedAssetId: assetId}});
      job.status = 'completed';
      job.resultAssetId = assetId;
      saveJob(job);
      return job;
    });
    if (process.env.YINGCE_TEST_DATA && process.argv.includes('--automation-test')) methods['test.quit'] = { args: [], effect: 'test-only', call: () => { setTimeout(() => app.quit(), 100); } };
    async function createWindow() {
      win = new BrowserWindow({width: 1440, height: 940, minWidth: 1000, minHeight: 700, title: '映册 · AI 创作工作台', backgroundColor: '#f5f4ef', show: !smoke && !process.env.YINGCE_TEST_DATA, webPreferences: {preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !smoke}});
      win.setMenuBarVisibility(false);
      win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
      win.webContents.on('will-navigate', event => event.preventDefault());
      const devUrl = process.env.VITE_DEV_SERVER_URL;
      if (devUrl && devUrl !== 'http://localhost:5173') throw new Error('开发地址必须是本机固定端口');
      if (devUrl) await win.loadURL(devUrl); else await win.loadFile(join(__dirname, '../dist/index.html'));
      if (smoke) {
        try {
          const result = await win.webContents.executeJavaScript(readFileSync(join(app.getAppPath(), 'scripts/smoke-renderer.js'), 'utf8'));
          if (!result.text.includes('项目管理') || result.bridge !== 'function') throw new Error('界面或数据桥未就绪');
          writeFileSync(resolve(app.getAppPath(), '.smoke-data/result.json'), JSON.stringify(result, null, 2));
          win.showInactive();
          await new Promise(resolve => setTimeout(resolve, 300));
          writeFileSync(resolve(app.getAppPath(), '.smoke-data/screenshot.png'), (await win.webContents.capturePage()).toPNG());
          console.log('SMOKE_OK', JSON.stringify(result)); app.exit(0);
        } catch (error) {console.error(error); app.exit(1);}
      }
    }
    await createWindow();
    const bridge = await startAutomation(join(app.getPath('userData'), 'automation.json'), methods);
    app.on('will-quit', () => bridge.close());
    app.on('activate', () => {if (BrowserWindow.getAllWindows().length === 0) void createWindow();});
  }).catch(error => {console.error(error); if (!smoke) dialog.showErrorBox('启动失败', String(error)); app.exit(1);});
  app.on('window-all-closed', () => {if (process.platform !== 'darwin') app.quit();});
}
