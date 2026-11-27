export const kinds = ['world', 'character', 'location', 'prompt', 'asset', 'story', 'scene', 'shot'] as const;
export type Kind = typeof kinds[number];
export interface Project { id: string; name: string; format: string; description: string; createdAt: string; updatedAt: string }
export interface Entry { id: string; projectId: string; kind: Kind; name: string; category: string; content: string; parentId: string | null; data: Record<string, string>; createdAt: string; updatedAt: string }
export interface Snapshot { projects: Project[]; entries: Entry[] }
export interface GenerationSelection { projectId: string; sceneId: string; promptId?: string; worldIds: string[]; characterIds: string[]; locationIds: string[] }
export interface GenerationReference { id: string; name: string; kind: 'character' | 'location' | 'shot'; fileName: string; path?: string }
export interface GenerationDraft { prompt: string; references: GenerationReference[]; shotIds: string[]; warnings: string[]; errors: string[] }
export interface GenerationJob { id: string; projectId: string; sceneId: string; sceneName: string; createdAt: string; status: 'pending' | 'completed'; prompt: string; references: GenerationReference[]; shotIds: string[]; folder: string; handoff: string; resultAssetId?: string }
export interface ComicPageInput { projectId: string; pageNumber: number; pageType?: 'main' | 'extra'; name?: string; sceneId?: string }
export interface CgImageInput { projectId: string; name?: string; description?: string }
export interface Story extends Entry { kind: 'story'; parentId: null }
export interface Scene extends Entry { kind: 'scene'; parentId: string; data: Record<string, string> & { characterId?: string; locationId?: string; time?: string } }
export interface Shot extends Entry { kind: 'shot'; parentId: string; data: Record<string, string> & { characterId?: string; locationId?: string; assetId?: string; camera?: string; dialogue?: string; duration?: string; order?: string; prompt?: string; status?: string } }
export interface StudioAPI {
  onChanged(callback: () => void): () => void;
  load(): Promise<Snapshot>;
  saveProject(input: Partial<Project>): Promise<void>;
  deleteProject(id: string): Promise<void>;
  saveEntry(input: Partial<Entry>): Promise<void>;
  deleteEntry(id: string): Promise<void>;
  importAssets(projectId: string): Promise<number>;
  chooseCharacterImage(characterId: string): Promise<string | null>;
  chooseComicPage(input: ComicPageInput): Promise<string | null>;
  addComicPage(input: ComicPageInput, absolutePath: string): Promise<string>;
  chooseCgImage(input: CgImageInput): Promise<string | null>;
  addCgImage(input: CgImageInput, absolutePath: string): Promise<string>;
  previewAsset(id: string): Promise<string | null>;
  revealAsset(id: string): Promise<void>;
  composeGeneration(input: GenerationSelection): Promise<GenerationDraft>;
  createGenerationJob(input: GenerationSelection): Promise<GenerationJob>;
  listGenerationJobs(projectId: string): Promise<GenerationJob[]>;
  deleteGenerationJob(id: string): Promise<void>;
  completeGenerationJob(id: string, absolutePath: string): Promise<GenerationJob>;
  openGenerationFolder(id: string): Promise<void>;
  copyGenerationHandoff(id: string): Promise<void>;
}
declare global { interface Window { studio: StudioAPI } }
