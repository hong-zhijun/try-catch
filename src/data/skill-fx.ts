import { skills } from './skills';
import type { FamilyId } from './types';

/**
 * 技能特效配置（B7，03 文档 3.4）。出招时按这里的步骤播特效，动画写成配置，不写死在场景里。
 * 特效由 8 种模板组合（G1 加了必杀演出 cutin 和专属头顶图标 icon）：没有单独配置的技能用族群默认风格（familyFx）。
 * 纯表现，不影响战斗规则和数值。必杀（highlight: 'ultimate'）的第一步是 cutin，专属（'signature'）的第一步是 icon。
 */

/** 8 种特效模板：投射、光束、范围（爆开）、增益、状态、全屏；必杀演出、头顶图标（G1）。 */
export type FxTemplate =
  'projectile' | 'beam' | 'burst' | 'buff' | 'status' | 'screen' | 'cutin' | 'icon';

/**
 * 20 张白色系贴图（03 文档 4.5）：原来的 10 张，加上 G1 新增的 10 张（K5）。
 * 运行时染色、缩放、叠加复用，文件在 public/assets/fx/ 下。新增的几张还没画好时退回代码画的白圆（texture.ts）。
 */
export const fxTextureNames = [
  'glow',
  'shockwave',
  'smoke',
  'debris',
  'lightning',
  'flame',
  'splash',
  'sparkle',
  'slash',
  'orb',
  'gear',
  'bracket',
  'paper',
  'steam',
  'spark',
  'rune',
  'chain',
  'glitch',
  'cone',
  'stamp',
] as const;
export type FxTexture = (typeof fxTextureNames)[number];

/** 代码绘制的内容：字符、代码行、报错弹窗、便利贴、波浪线、扫描线。 */
export type FxGlyph = 'chars' | 'code' | 'popup' | 'sticky' | 'squiggle' | 'scanline';

/**
 * 颜色名 = theme 里 `--c-` 后面的部分（'seal' 即 --c-seal）。
 * 族群名（bug、stack……）也是颜色名，取的是族群色。skill-fx.test.ts 会核对这里的每个颜色都在 theme 里。
 */
export type FxColor =
  | 'ink'
  | 'ink-2'
  | 'ink-3'
  | 'pen'
  | 'seal'
  | 'seal-d'
  | 'marker'
  | 'manila'
  | 'manila-d'
  | 'sheet'
  | 'bug'
  | 'stack'
  | 'office'
  | 'life'
  | 'mystic';

/** 特效的一步。 */
export interface FxStep {
  template: FxTemplate;
  texture?: FxTexture;
  glyph?: FxGlyph;
  /** 不写就用族群色（通用技能用墨色）。 */
  color?: FxColor;
  /** 相对精灵尺寸，默认 1（icon 默认 0.35）。 */
  scale?: number;
  /** 数量：粒子数（burst、buff、beam 的代码片段）、同时发射的个数（projectile）、扫描线条数（screen）。默认按模板。 */
  count?: number;
  /** 时长（毫秒）。默认按模板。 */
  durationMs?: number;
  shake?: 'none' | 'light' | 'heavy';
  /** 和上一步同时播（配置里写作「A + B」的那种）。不写就排在上一步后面。 */
  parallel?: boolean;
  /** glyph 为 popup、sticky、chars 时显示的文字。不写用各自的默认文字。 */
  text?: string;
  /** 目标闪烁几次（mystic-schrodinger 用）。 */
  flicker?: number;
}

/**
 * 8 种模板的默认参数。
 * TODO(规则待定): 任务说明没有给这些数值，是按 03 文档的时长（投射 300、光束 350、爆开 400、增益 500、状态 600）和
 * 目测挑的；全屏的 300ms 和各模板的数量都是我定的。必杀演出 900ms、头顶图标 600ms 是按 K7、K8 定的。
 */
export const fxTemplates: Record<FxTemplate, { durationMs: number; count: number }> = {
  projectile: { durationMs: 300, count: 1 },
  beam: { durationMs: 350, count: 6 },
  burst: { durationMs: 400, count: 12 },
  buff: { durationMs: 500, count: 10 },
  status: { durationMs: 600, count: 1 },
  screen: { durationMs: 300, count: 4 },
  // 必杀演出和头顶图标不是粒子，count 只是占位
  cutin: { durationMs: 900, count: 1 },
  icon: { durationMs: 600, count: 1 },
};

/** 族群默认风格（03 文档 3.4「族群默认特效风格」）：没有单独配置的技能用它。通用技能用 common。 */
export const familyFx: Record<FamilyId | 'common', FxStep[]> = {
  bug: [
    { template: 'projectile', glyph: 'chars' },
    { template: 'burst', texture: 'debris' },
    { template: 'screen', glyph: 'scanline', shake: 'light', parallel: true },
  ],
  stack: [
    { template: 'beam', glyph: 'code' },
    { template: 'burst', texture: 'shockwave' },
  ],
  office: [
    { template: 'projectile', glyph: 'sticky' },
    { template: 'burst', texture: 'debris' },
  ],
  life: [
    { template: 'projectile', texture: 'splash' },
    { template: 'burst', texture: 'smoke' },
  ],
  mystic: [
    { template: 'burst', texture: 'glow' },
    { template: 'buff', texture: 'sparkle', color: 'manila', parallel: true },
  ],
  common: [{ template: 'burst', texture: 'slash' }],
};

/**
 * 技能的特效配置（G1，K6）：每个技能都写一条，照 10 文档第 4 节的「特效意图」翻译。
 * 必杀的第一步是 cutin，专属的第一步是 icon（之后的步骤和它同时播，写 parallel）。
 * familyFx 保留作兜底：以后新加的技能没写配置时还能用。
 */
export const skillFx: Record<string, FxStep[]> = {
  // 通用
  'common-poke': [{ template: 'burst', texture: 'slash', scale: 0.5 }],
  'common-spare': [{ template: 'burst', texture: 'slash', scale: 0.6 }],
  'common-slack': [
    { template: 'buff', texture: 'glow' },
    { template: 'buff', texture: 'steam', parallel: true },
  ],
  'common-blame': [
    { template: 'projectile', glyph: 'popup', text: '不是我的锅' },
    { template: 'burst', texture: 'debris' },
  ],

  // Bug 系
  'bug-typo': [
    { template: 'projectile', glyph: 'chars' },
    { template: 'status', glyph: 'squiggle' },
  ],
  'bug-memory-leak': [
    { template: 'burst', texture: 'glitch' },
    // TODO(规则待定): 「色块飞回施法者」模板只能从施法者飞向对手，这里用施法者身上的增益近似。
    { template: 'buff', texture: 'glitch' },
  ],
  // 空引用：保持现有
  'bug-null-ref': [{ template: 'projectile', glyph: 'popup', text: 'NullPointerException' }],
  // TODO(规则待定): 「一摞方块越叠越高」没有对应的模板（增益只在施法者身上），这里用三块方块依次落到对手身上近似。
  'bug-stack-overflow': [
    { template: 'projectile', texture: 'glitch', count: 3 },
    { template: 'burst', texture: 'debris', shake: 'light' },
  ],
  // 蓝屏：必杀，保持现有的蓝屏全屏
  'bug-blue-screen': [
    { template: 'cutin' },
    { template: 'screen', color: 'stack', shake: 'heavy' },
  ],

  // 技术栈系
  'stack-hello-world': [{ template: 'beam', glyph: 'code', count: 3 }],
  'stack-refactor': [{ template: 'burst', texture: 'gear', count: 2 }],
  'stack-type-check': [
    // TODO(规则待定): 「夹住」用的是挂在对手身上的一对括号（右上角），没有两侧夹住的模板。
    { template: 'status', texture: 'bracket' },
    { template: 'burst', texture: 'shockwave' },
  ],
  'stack-dependency-hell': [
    { template: 'status', texture: 'chain' },
    { template: 'beam', glyph: 'code', shake: 'light', parallel: true },
  ],
  // 用 Rust 重写：必杀，保持现有的火焰光束
  'stack-rewrite-in-rust': [
    { template: 'cutin' },
    // 橙色用的是 --c-life（续命系的族群色，本身就是橙色）
    { template: 'beam', texture: 'flame', color: 'life' },
    { template: 'burst', texture: 'gear', color: 'life', shake: 'heavy', parallel: true },
  ],
  // 冗长豆一系的专属：头顶小图标和第一步同时播
  'stack-abstract-factory': [
    { template: 'icon' },
    { template: 'projectile', texture: 'bracket', count: 3, parallel: true },
  ],
  'stack-enterprise-bus': [
    { template: 'icon' },
    { template: 'beam', glyph: 'code', count: 10, parallel: true },
    { template: 'burst', texture: 'gear', shake: 'light', parallel: true },
  ],
  // 召唤小豆子：保持现有
  'stack-summon-bean': [
    { template: 'icon' },
    // TODO(规则待定): 「棕色」暂用 --c-manila-d（主题里最接近的），美术定稿后再看。
    { template: 'buff', texture: 'sparkle', color: 'manila-d', parallel: true },
  ],

  // 办公物件系
  'office-paper-cut': [
    { template: 'projectile', texture: 'paper' },
    { template: 'burst', texture: 'slash', scale: 0.6 },
  ],
  'office-sticky-note': [{ template: 'projectile', glyph: 'sticky', count: 3 }],
  'office-stamp': [{ template: 'burst', texture: 'stamp', color: 'seal', shake: 'light' }],
  'office-share-screen': [
    { template: 'beam', texture: 'cone' },
    // TODO(规则待定): 「扫描线全屏」排在光锥后面（文档是逗号连接，没写同时）；90 威力按 K6 加一下轻震。
    { template: 'screen', glyph: 'scanline', shake: 'light' },
  ],
  // 全员回复：必杀，保持现有的 @所有人 弹窗连发
  'office-reply-all': [
    { template: 'cutin' },
    // TODO(规则待定): 弹窗上的文字（这里和 office-realign 的 Misaligned）是我写的，文案待定。
    { template: 'projectile', glyph: 'popup', count: 5, text: '@所有人' },
    { template: 'burst', texture: 'paper', shake: 'heavy', parallel: true },
  ],
  // 卡纸、粘住、再对齐一下：状态技能，头顶小图标和第一步同时播
  'office-paper-jam': [
    { template: 'icon' },
    { template: 'status', glyph: 'sticky', parallel: true },
    { template: 'burst', texture: 'smoke', scale: 0.5, parallel: true },
  ],
  'office-sticky-trap': [
    { template: 'icon' },
    { template: 'status', glyph: 'sticky', parallel: true },
  ],
  // 再对齐一下：保持现有（扫描线和 Misaligned）
  'office-realign': [
    { template: 'icon' },
    { template: 'screen', glyph: 'scanline', shake: 'light', parallel: true },
    { template: 'status', glyph: 'popup', text: 'Misaligned', parallel: true },
  ],

  // 续命系
  // 咖啡飞溅：保持族群默认（水花 + 烟）
  'life-splash': [
    { template: 'projectile', texture: 'splash' },
    { template: 'burst', texture: 'smoke' },
  ],
  'life-straw': [
    { template: 'burst', texture: 'splash' },
    { template: 'buff', texture: 'splash' },
  ],
  'life-sugar-high': [
    { template: 'buff', texture: 'spark' },
    // TODO(规则待定): 「冲过去」没有专门的模板，这里用一颗电火花投射近似。
    { template: 'projectile', texture: 'spark' },
    { template: 'burst', texture: 'splash' },
  ],
  'life-energy-drink': [
    { template: 'beam', texture: 'spark' },
    { template: 'burst', texture: 'lightning', shake: 'light', parallel: true },
  ],
  // 通宵：必杀，保持现有的闪电增益和火焰爆开
  'life-all-nighter': [
    { template: 'cutin' },
    { template: 'buff', texture: 'lightning' },
    { template: 'burst', texture: 'flame', shake: 'heavy' },
  ],

  // 玄学系
  'mystic-restart': [{ template: 'burst', texture: 'rune', scale: 0.6 }],
  'mystic-legacy-curse': [
    { template: 'status', texture: 'rune' },
    { template: 'burst', texture: 'glow', color: 'manila', parallel: true },
  ],
  'mystic-incense': [
    { template: 'buff', texture: 'steam', color: 'mystic' },
    { template: 'projectile', texture: 'glow', color: 'manila' },
  ],
  // 周五上线：保持现有
  'mystic-friday-deploy': [
    { template: 'projectile', texture: 'orb' },
    { template: 'screen', color: 'seal', shake: 'heavy' },
  ],
  // 薛定谔的修复：必杀，保持现有的闪烁，符文圆环同时出现
  'mystic-schrodinger': [
    { template: 'cutin' },
    { template: 'burst', texture: 'sparkle', flicker: 2 },
    { template: 'burst', texture: 'rune', parallel: true },
  ],

  // 编辑器隐藏技能（通用，无族群）：头顶小图标和第一步同时播
  'editor-vim': [
    { template: 'icon' },
    { template: 'burst', texture: 'slash', color: 'ink', parallel: true },
    { template: 'burst', texture: 'rune', color: 'ink', parallel: true },
  ],
  'editor-emacs': [
    { template: 'icon' },
    { template: 'projectile', texture: 'sparkle', count: 3, parallel: true },
    { template: 'buff', texture: 'glow', parallel: true },
  ],
  'editor-vscode': [
    { template: 'icon' },
    { template: 'buff', texture: 'glow', parallel: true },
    { template: 'buff', texture: 'gear', parallel: true },
  ],
  'editor-jetbrains': [
    { template: 'icon' },
    { template: 'status', texture: 'chain', color: 'pen', parallel: true },
  ],
  'editor-sublime': [
    { template: 'icon' },
    // TODO(规则待定): 「并排」的三道斩击目前是错开发射、走同一条弧线，不是左右并排；90 威力按 K6 加一下轻震（打出时震）。
    { template: 'projectile', texture: 'slash', count: 3, shake: 'light', parallel: true },
  ],
  'editor-notepad': [
    { template: 'icon' },
    { template: 'burst', texture: 'paper', parallel: true },
    { template: 'status', texture: 'stamp', color: 'ink', parallel: true },
  ],
};

export const fxConfig = {
  /** 同屏粒子上限（01 文档第 7 节）。 */
  maxParticles: 300,
  /** 低画质：粒子数量减半、关掉 screen 模板里的扫描线和卡顿。现在没有设置界面，先放常量。 */
  lowQuality: false,
} as const;

/**
 * 技能的特效步骤和族群。单独配置的用 skillFx，否则用 familyFx；查不到的技能按通用处理。
 */
export function fxOf(skillId: string): { steps: readonly FxStep[]; family: FamilyId | 'common' } {
  const skill = skills.find((item) => item.id === skillId);
  const family: FamilyId | 'common' = skill?.family ?? 'common';
  return { steps: skillFx[skillId] ?? familyFx[family], family };
}
