import type { Kind } from '../shared/types';
export const catalog: Record<Kind, {label: string; icon: string; hint: string; categories: string[]}> = {
  world: {label:'世界书', icon:'◎', hint:'让每一个故事，都有自己的运行规则。', categories:['世界总览','时间线','地理 / 地图','国家 / 势力','政治结构','经济 / 货币','力量体系','科技体系','种族 / 物种','宗教 / 文化','世界规则']},
  character: {label:'人物库', icon:'♙', hint:'记录人物设定，让角色在每一幕中保持一致。', categories:['主角','女主','配角','反派','NPC','路人']},
  location: {label:'场景库', icon:'⌂', hint:'从一座城市到一个房间，构建故事发生的地方。', categories:['国家','城市','建筑','室内','自然','特殊场景']},
  prompt: {label:'提示词库', icon:'✧', hint:'沉淀可复用的创作指令，保留每次灵感。', categories:['人物','场景','分镜','剧本','视频','一致性','风格']},
  asset: {label:'素材库', icon:'▧', hint:'把参考图、三视图和影音素材，连接到你的故事。', categories:['image','video','audio','漫画书','CG馆','废图']},
  story: {label:'剧情', icon:'≡', hint:'从故事总纲出发，逐步拆解为可制作的场与镜头。', categories:['总纲','故事线','漫画分册','章节','集']},
  scene: {label:'场 Scene', icon:'▤', hint:'组织一场戏的地点、时间、人物与戏剧目标。', categories:['内景','外景','内外景']},
  shot: {label:'镜头 Shot', icon:'▣', hint:'把剧情变成画面，记录景别、运镜、台词与提示词。', categories:['远景','全景','中景','近景','特写']},
};
export const categoryLabel = (category: string) => ({image:'图片',video:'视频',audio:'音频'}[category] ?? category);
