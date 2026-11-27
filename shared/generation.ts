import type { Entry, GenerationDraft, GenerationSelection, Snapshot } from './types';

const clean = (value?: string) => (value ?? '').trim();
const block = (title: string, body: string) => `【${title}】\n${body || '未填写'}`;
const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name, 'zh-CN');

export function composeGeneration(snapshot: Snapshot, input: GenerationSelection): GenerationDraft {
  const project = snapshot.projects.find(item => item.id === input.projectId);
  const entries = snapshot.entries.filter(item => item.projectId === input.projectId);
  const get = (id?: string) => entries.find(item => item.id === id);
  const scene = get(input.sceneId);
  const story = get(scene?.parentId ?? '');
  const errors: string[] = [], warnings: string[] = [];
  if (!project) errors.push('项目不存在');
  if (!scene || scene.kind !== 'scene' || !story || story.kind !== 'story') errors.push('请选择有上级剧情的场');
  const shots = entries.filter(item => item.kind === 'shot' && item.parentId === input.sceneId)
    .sort((a, b) => (Number(a.data.order) || 9999) - (Number(b.data.order) || 9999) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  if (!shots.length) errors.push('这场戏还没有分镜');
  if (shots.some(item => !clean(item.data.order))) warnings.push('有分镜未填写顺序，已按创建时间排在后面');
  const template = input.promptId ? get(input.promptId) : undefined;
  if (input.promptId && template?.kind !== 'prompt') errors.push('所选提示词不存在');
  const chosen = (ids: string[], kind: Entry['kind']) => [...new Set(ids)].map(get).filter((entry): entry is Entry => !!entry && entry.kind === kind);
  for (const [ids, kind] of [[input.worldIds, 'world'], [input.characterIds, 'character'], [input.locationIds, 'location']] as const) {
    if (ids.some(id => !get(id) || get(id)?.kind !== kind)) errors.push(`有${kind}设定已失效，请重新选择`);
  }
  const worlds = chosen(input.worldIds, 'world').sort(byName);
  const characters = chosen([...input.characterIds, scene?.data.characterId ?? '', ...shots.map(s => s.data.characterId ?? '')].filter(Boolean), 'character').sort(byName);
  const locations = chosen([...input.locationIds, scene?.data.locationId ?? '', ...shots.map(s => s.data.locationId ?? '')].filter(Boolean), 'location').sort(byName);
  const references: GenerationDraft['references'] = [];
  const seen = new Set<string>();
  for (const entry of [...characters, ...locations, ...shots]) {
    const asset = get(entry.data.assetId);
    if (!entry.data.assetId) continue;
    if (!asset || asset.kind !== 'asset') { warnings.push(`「${entry.name}」的参考素材已失效`); continue; }
    if (!asset.data.mime?.startsWith('image/')) { warnings.push(`「${entry.name}」的参考素材不是图片`); continue; }
    if (!seen.has(asset.id)) {
      seen.add(asset.id);
      references.push({id: asset.id, name: `${entry.name}：${asset.name}`, kind: entry.kind as 'character' | 'location' | 'shot', fileName: asset.data.fileName});
    }
  }
  if (!references.length) warnings.push('尚未关联人物、场景或分镜参考图，画面一致性可能降低');
  const details = (entry: Entry) => [entry.name, clean(entry.content), clean(entry.data.appearance), clean(entry.data.personality), clean(entry.data.prompt)].filter(Boolean).join('\n');
  const shotTexts = shots.map((shot, index) => [
    `镜头 ${index + 1}｜${shot.name}｜${shot.category || '景别未定'}`,
    `画面：${clean(shot.content) || '未填写'}`,
    shot.data.camera && `运镜：${shot.data.camera}`,
    shot.data.prompt && `单镜提示：${shot.data.prompt}`,
    shot.data.dialogue && `对白：${shot.data.dialogue}`,
    shot.data.characterId && `人物：${get(shot.data.characterId)?.name ?? '未找到'}`,
    shot.data.locationId && `地点：${get(shot.data.locationId)?.name ?? '未找到'}`
  ].filter(Boolean).join('\n'));
  const dialogue = shots.map((shot, index) => clean(shot.data.dialogue) ? `${index + 1}. ${shot.data.dialogue}` : '').filter(Boolean).join('\n') || '无';
  const assetList = (kind: 'character' | 'location') => references.filter(ref => ref.kind === kind).map(ref => `- ${ref.name}（素材 ID：${ref.id}）`).join('\n') || '无';
  const placeholders: Record<string, string> = {
    WORLD_BOOK: worlds.map(details).join('\n\n'), STORY: story ? details(story) : '', SCENE: scene ? details(scene) : '',
    CHARACTERS: characters.map(details).join('\n\n'), LOCATIONS: locations.map(details).join('\n\n'),
    CHARACTER_ASSETS: assetList('character'), SCENE_ASSETS: assetList('location'),
    ALL_DIALOGUES: dialogue,
  };
  shots.forEach((_, index) => { placeholders[`SHOT_${index + 1}`] = shotTexts[index]; });
  const templateText = clean(template?.content);
  if (templateText && [...templateText.matchAll(/\{\{SHOT_(\d+)\}\}/g)].some(match => Number(match[1]) > shots.length)) errors.push(`提示词「${template?.name}」需要更多分镜；当前只有 ${shots.length} 个`);
  const renderedTemplate = templateText.replace(/\{\{([A-Z_0-9]+)\}\}/g, (match, key: string) => placeholders[key] ?? match);
  const prompt = [
    '请基于以下已确定的创作资料生成一张漫画图片。人物和场景参考图应保持外观一致，分镜顺序严格按下方排列；不擅自改写世界规则、身份关系或台词。',
    block('项目', `${project?.name ?? ''}｜${project?.format ?? ''}\n${project?.description ?? ''}`),
    block('世界书', worlds.map(details).join('\n\n')),
    block('剧情线', story ? details(story) : ''),
    block('场景与情节', scene ? details(scene) : ''),
    block('人物卡', characters.map(details).join('\n\n')),
    block('场景卡', locations.map(details).join('\n\n')),
    block('人物参考图片', assetList('character')),
    block('场景参考图片', assetList('location')),
    block('其他分镜参考图片', references.filter(ref => ref.kind === 'shot').map(ref => `- ${ref.name}（素材 ID：${ref.id}）`).join('\n')),
    block(`分镜（共 ${shots.length} 个）`, shotTexts.join('\n\n')),
    block('已确定的对白', dialogue),
    renderedTemplate ? block(`画面规格与生成规则：${template?.name}`, renderedTemplate) : '【画面规格与生成规则】\n输出一张完整、连贯的漫画页。逐格呈现上述分镜，阅读顺序从左到右、从上到下；同一角色的五官、发型、服装和场景光线保持连续。对白仅使用已确定文本，避免额外文字。'
  ].join('\n\n');
  if (prompt.length > 100000) errors.push('整合内容超过 10 万字，请减少世界书或改选更短的资料');
  return {prompt, references, shotIds: shots.map(item => item.id), warnings, errors};
}
