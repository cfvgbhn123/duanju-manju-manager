import { contextBridge, ipcRenderer } from 'electron';
import type { StudioAPI } from '../shared/types';
const api: StudioAPI = {
  load: () => ipcRenderer.invoke('studio:load'),
  onChanged: callback => { const listener = () => callback(); ipcRenderer.on('studio:changed', listener); return () => ipcRenderer.removeListener('studio:changed', listener); },
  saveProject: input => ipcRenderer.invoke('studio:save-project', input),
  deleteProject: id => ipcRenderer.invoke('studio:delete-project', id),
  saveEntry: input => ipcRenderer.invoke('studio:save-entry', input),
  deleteEntry: id => ipcRenderer.invoke('studio:delete-entry', id),
  importAssets: id => ipcRenderer.invoke('studio:import-assets', id),
  chooseCharacterImage: id => ipcRenderer.invoke('studio:choose-character-image', id),
  chooseComicPage: input => ipcRenderer.invoke('studio:choose-comic-page', input),
  addComicPage: (input, absolutePath) => ipcRenderer.invoke('studio:add-comic-page', input, absolutePath),
  chooseCgImage: input => ipcRenderer.invoke('studio:choose-cg-image', input),
  addCgImage: (input, absolutePath) => ipcRenderer.invoke('studio:add-cg-image', input, absolutePath),
  previewAsset: id => ipcRenderer.invoke('studio:preview-asset', id),
  revealAsset: id => ipcRenderer.invoke('studio:reveal-asset', id),
  composeGeneration: input => ipcRenderer.invoke('studio:compose-generation', input),
  createGenerationJob: input => ipcRenderer.invoke('studio:create-generation-job', input),
  listGenerationJobs: id => ipcRenderer.invoke('studio:list-generation-jobs', id),
  deleteGenerationJob: id => ipcRenderer.invoke('studio:delete-generation-job', id),
  completeGenerationJob: (id, absolutePath) => ipcRenderer.invoke('studio:complete-generation-job', id, absolutePath),
  openGenerationFolder: id => ipcRenderer.invoke('studio:open-generation-folder', id),
  copyGenerationHandoff: id => ipcRenderer.invoke('studio:copy-generation-handoff', id),
};
contextBridge.exposeInMainWorld('studio', api);
