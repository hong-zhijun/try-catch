import type { SkillDef } from './types';

/**
 * 技能表（B1 第 2 节，数值照任务说明录入，不自己改）。
 * family 为 null 表示通用技能，不吃族群克制。没有附加效果的技能不写 effects 字段。
 * stack-abstract-factory、stack-enterprise-bus 是冗长豆一系专属，只出现在 015、016 的学习表里。
 */
export const skills: SkillDef[] = [
  // 通用
  { id: 'common-poke', name: '戳一下', family: null, power: 35, accuracy: 100 },
  {
    id: 'common-spare',
    name: '手下留情',
    family: null,
    power: 40,
    accuracy: 100,
    effects: [{ kind: 'spare' }],
  },
  {
    id: 'common-slack',
    name: '摸鱼',
    family: null,
    power: 0,
    accuracy: 100,
    effects: [{ kind: 'heal', ratio: 0.2 }],
  },
  { id: 'common-blame', name: '甩锅', family: null, power: 60, accuracy: 90 },

  // Bug 系
  { id: 'bug-typo', name: '拼写错误', family: 'bug', power: 40, accuracy: 100 },
  {
    id: 'bug-memory-leak',
    name: '内存泄漏',
    family: 'bug',
    power: 55,
    accuracy: 100,
    effects: [{ kind: 'drain', ratio: 0.5 }],
  },
  { id: 'bug-null-ref', name: '空引用', family: 'bug', power: 70, accuracy: 95 },
  { id: 'bug-stack-overflow', name: '栈溢出', family: 'bug', power: 90, accuracy: 85 },
  {
    id: 'bug-blue-screen',
    name: '蓝屏',
    family: 'bug',
    power: 120,
    accuracy: 70,
    highlight: 'ultimate',
  },

  // 技术栈系
  {
    id: 'stack-hello-world',
    name: '打印 Hello World',
    family: 'stack',
    power: 40,
    accuracy: 100,
  },
  { id: 'stack-refactor', name: '重构', family: 'stack', power: 60, accuracy: 100 },
  { id: 'stack-type-check', name: '类型检查', family: 'stack', power: 70, accuracy: 95 },
  { id: 'stack-dependency-hell', name: '依赖地狱', family: 'stack', power: 90, accuracy: 85 },
  {
    id: 'stack-rewrite-in-rust',
    name: '用 Rust 重写',
    family: 'stack',
    power: 120,
    accuracy: 70,
    highlight: 'ultimate',
  },
  // 冗长豆一系专属（技能名特别长）
  {
    id: 'stack-abstract-factory',
    name: 'AbstractSingletonProxyFactoryBean',
    family: 'stack',
    power: 75,
    accuracy: 100,
    highlight: 'signature',
  },
  {
    id: 'stack-enterprise-bus',
    name: 'EnterpriseServiceBusConfigurationManagerImpl',
    family: 'stack',
    power: 100,
    accuracy: 90,
    highlight: 'signature',
  },
  // 企业级豆树的分身技能（B6b）：不算在「每族群 5 个」里，只出现在 016 的学习表里
  {
    id: 'stack-summon-bean',
    name: '召唤小豆子',
    family: 'stack',
    power: 0,
    accuracy: 100,
    highlight: 'signature',
    effects: [{ kind: 'decoy', ratio: 0.25 }],
  },

  // 办公物件系
  { id: 'office-paper-cut', name: '纸片划伤', family: 'office', power: 40, accuracy: 100 },
  { id: 'office-sticky-note', name: '便利贴轰炸', family: 'office', power: 60, accuracy: 100 },
  { id: 'office-stamp', name: '盖章驳回', family: 'office', power: 70, accuracy: 95 },
  { id: 'office-share-screen', name: '共享一下屏幕', family: 'office', power: 90, accuracy: 85 },
  {
    id: 'office-reply-all',
    name: '全员回复',
    family: 'office',
    power: 120,
    accuracy: 70,
    highlight: 'ultimate',
  },
  // 办公物件系的状态技能（B6a）：不算在「每族群 5 个」里，只出现在 022、025 的学习表里
  {
    id: 'office-paper-jam',
    name: '卡纸',
    family: 'office',
    power: 40,
    accuracy: 90,
    highlight: 'signature',
    effects: [{ kind: 'status', status: 'stun', turns: 1, chance: 1 }],
  },
  {
    id: 'office-sticky-trap',
    name: '粘住',
    family: 'office',
    power: 30,
    accuracy: 100,
    highlight: 'signature',
    effects: [{ kind: 'status', status: 'slow', turns: 3, chance: 1 }],
  },
  // 冗长会议魔的拖会技能（B6b）：不算在「每族群 5 个」里，只出现在 024 的学习表里
  {
    id: 'office-realign',
    name: '再对齐一下',
    family: 'office',
    power: 0,
    accuracy: 100,
    highlight: 'signature',
    effects: [{ kind: 'field-drain', turns: 3, ratio: 1 / 8 }],
  },

  // 续命系
  { id: 'life-splash', name: '咖啡飞溅', family: 'life', power: 40, accuracy: 100 },
  {
    id: 'life-straw',
    name: '吸管猛吸',
    family: 'life',
    power: 55,
    accuracy: 100,
    effects: [{ kind: 'drain', ratio: 0.5 }],
  },
  { id: 'life-sugar-high', name: '糖分暴走', family: 'life', power: 70, accuracy: 95 },
  { id: 'life-energy-drink', name: '能量饮料', family: 'life', power: 90, accuracy: 85 },
  {
    id: 'life-all-nighter',
    name: '通宵',
    family: 'life',
    power: 120,
    accuracy: 70,
    highlight: 'ultimate',
  },

  // 玄学系
  { id: 'mystic-restart', name: '重启试试', family: 'mystic', power: 40, accuracy: 100 },
  { id: 'mystic-legacy-curse', name: '祖传诅咒', family: 'mystic', power: 60, accuracy: 100 },
  { id: 'mystic-incense', name: '烧香', family: 'mystic', power: 70, accuracy: 95 },
  { id: 'mystic-friday-deploy', name: '周五上线', family: 'mystic', power: 90, accuracy: 85 },
  {
    id: 'mystic-schrodinger',
    name: '薛定谔的修复',
    family: 'mystic',
    power: 120,
    accuracy: 70,
    highlight: 'ultimate',
  },

  // 编辑器隐藏技能（B8，D45）：每种编辑器一个，只有该编辑器的个体能在 Lv.20 学会（见 traitConfig），
  // 不算在「每族群 5 个」里，族群为 null（通用，不吃克制）。
  { id: 'editor-vim', name: ':wq', family: null, power: 80, accuracy: 95, highlight: 'signature' },
  {
    id: 'editor-emacs',
    name: 'M-x butterfly',
    family: null,
    power: 70,
    accuracy: 100,
    highlight: 'signature',
    effects: [{ kind: 'drain', ratio: 0.3 }],
  },
  {
    id: 'editor-vscode',
    name: '装个插件',
    family: null,
    power: 0,
    accuracy: 100,
    highlight: 'signature',
    effects: [{ kind: 'heal', ratio: 0.35 }],
  },
  {
    id: 'editor-jetbrains',
    name: '索引中……',
    family: null,
    power: 60,
    accuracy: 100,
    highlight: 'signature',
    effects: [{ kind: 'status', status: 'slow', turns: 2, chance: 0.5 }],
  },
  {
    id: 'editor-sublime',
    name: '多光标',
    family: null,
    power: 90,
    accuracy: 85,
    highlight: 'signature',
  },
  {
    id: 'editor-notepad',
    name: '另存为',
    family: null,
    power: 50,
    accuracy: 100,
    highlight: 'signature',
    effects: [{ kind: 'status', status: 'nullify', turns: 1, chance: 0.3 }],
  },
];
