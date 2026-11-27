import { skills } from './skills';
import type { FamilyId } from './types';

/**
 * 技能特效配置（B7，03 文档 3.4）。出招时按这里的步骤播特效，动画写成配置，不写死在场景里。
 * 特效由 6 种模板组合：没有单独配置的技能用族群默认风格（familyFx）。纯表现，不影响战斗规则和数值。
 */

/** 6 种特效模板：投射、光束、范围（爆开）、增益、状态、全屏。 */
export type FxTemplate = 'projectile' | 'beam' | 'burst' | 'buff' | 'status' | 'screen';

/** 10 张白色系贴图（03 文档 4.5），运行时染色、缩放、叠加复用，文件在 public/assets/fx/ 下。 */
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
  /** 相对精灵尺寸，默认 1。 */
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
 * 6 种模板的默认参数。
 * TODO(规则待定): 任务说明没有给这些数值，是按 03 文档的时长（投射 300、光束 350、爆开 400、增益 500、状态 600）和
 * 目测挑的；全屏的 300ms 和各模板的数量都是我定的。
 */
export const fxTemplates: Record<FxTemplate, { durationMs: number; count: number }> = {
  projectile: { durationMs: 300, count: 1 },
  beam: { durationMs: 350, count: 6 },
  burst: { durationMs: 400, count: 12 },
  buff: { durationMs: 500, count: 10 },
  status: { durationMs: 600, count: 1 },
  screen: { durationMs: 300, count: 4 },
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
 * 技能单独配置。没写的技能用 familyFx。
 * 最后两个是 B6b 的技能（stack-summon-bean、office-realign），配置先写上，技能查不到也不报错。
 */
export const skillFx: Record<string, FxStep[]> = {
  'bug-blue-screen': [{ template: 'screen', color: 'stack', shake: 'heavy' }],
  'bug-null-ref': [{ template: 'projectile', glyph: 'popup', text: 'NullPointerException' }],
  // 橙色用的是 --c-life（续命系的族群色，本身就是橙色）
  'stack-rewrite-in-rust': [{ template: 'beam', texture: 'flame', color: 'life' }],
  // TODO(规则待定): 弹窗上的文字（这里和 office-realign 的 Misaligned）是我写的，文案待定。
  'office-reply-all': [{ template: 'projectile', glyph: 'popup', count: 5, text: '@所有人' }],
  'office-paper-jam': [{ template: 'status', glyph: 'sticky' }],
  'office-sticky-trap': [{ template: 'status', glyph: 'sticky' }],
  'life-all-nighter': [
    { template: 'buff', texture: 'lightning' },
    { template: 'burst', texture: 'flame' },
  ],
  'mystic-friday-deploy': [
    { template: 'projectile', texture: 'orb' },
    { template: 'screen', color: 'seal', shake: 'heavy' },
  ],
  'mystic-schrodinger': [{ template: 'burst', texture: 'sparkle', flicker: 2 }],
  'common-slack': [{ template: 'buff', texture: 'glow' }],
  'common-spare': [{ template: 'burst', texture: 'slash', scale: 0.6 }],
  // TODO(规则待定): 「棕色」暂用 --c-manila-d（主题里最接近的），美术定稿后再看。
  'stack-summon-bean': [{ template: 'buff', texture: 'sparkle', color: 'manila-d' }],
  'office-realign': [
    { template: 'screen', glyph: 'scanline', shake: 'light' },
    { template: 'status', glyph: 'popup', text: 'Misaligned', parallel: true },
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
