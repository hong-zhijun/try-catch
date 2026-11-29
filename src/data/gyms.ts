/**
 * 道馆（docs/10-gym-skill-decisions.md 第 5 节）：5 座道馆、馆主阵容、台词、奖励、开放条件，
 * 以及轮次名称、次数上限、周起始。逻辑里只读这里，不写死馆主和精灵编号。
 */
import type { BlockBundle } from './supply-config';
import type { FamilyId, StageId } from './types';

export type GymId = 'qa' | 'ops' | 'pm' | 'architect' | 'cto';
/** 轮次：1 一面、2 二面、3 终面（G2）。 */
export type GymTier = 1 | 2 | 3;
/** 徽章等级，也就是已经通过到第几轮：0 没有，1 铜，2 银，3 金（G11、G23）。 */
export type GymClear = 0 | 1 | 2 | 3;

export interface GymMemberSpec {
  creatureId: string;
  level: number;
  /** 出战技能。没写就用 defaultLoadout（G13）；写了的话都得是这只精灵能学的。 */
  skills?: string[];
}

export interface GymTierDef {
  /** 馆主的 3 只精灵，按上场顺序。 */
  members: GymMemberSpec[];
  /** 这一轮馆主精灵的发布阶段（G13）。 */
  stage: StageId;
  /** 每次赢得到的复用点（G9）。CTO 的道馆已经按 ×1.5 向下取整写成数字。 */
  reward: number;
  /** 第一次通过这一轮得到的捕获块（G10），每座道馆每轮只给一次。 */
  firstClear: BlockBundle;
}

export interface GymDef {
  id: GymId;
  /** 馆主的职位，界面和日志里叫这个名字。 */
  leader: string;
  /** 主打族群（10 文档 5.4）。 */
  family: FamilyId;
  /** 风格说明（10 文档 5.4「风格」列）。 */
  style: string;
  /** 台词（G15）。界面文案，可改。 */
  lines: { intro: string; win: string; lose: string };
  tiers: Record<GymTier, GymTierDef>;
  /** 开放条件：要先拿到哪些道馆的哪一轮徽章（G2）。没写就随时可以挑战一面。 */
  requires?: { gyms: GymId[]; tier: GymTier };
}

/** 数字和名称（G6–G8、G11、G7）。 */
export const gymConfig = {
  /** 轮次名称，下标是轮次减 1：一面、二面、终面（G2）。 */
  tierNames: ['一面', '二面', '终面'],
  /** 徽章名称，下标是徽章等级：0 没有，1 铜，2 银，3 金（G11）。 */
  badgeNames: ['无', '铜', '银', '金'],
  /** 每天最多挑战几次，5 座道馆共用（G6）。 */
  dailyLimit: 3,
  /** 每周最多挑战几次，5 座道馆共用（G6）。 */
  weeklyLimit: 10,
  /** 一周从星期几开始（G7）：0 = 周日 … 6 = 周六。1 = 周一。 */
  weekStartDay: 1,
} as const;

export const gyms: GymDef[] = [
  {
    id: 'qa',
    leader: '测试',
    family: 'bug',
    style: '让你的技能失效、反复找茬',
    lines: {
      intro: '这个需求我先提 30 个 Bug。',
      win: '……行吧，这版先放过你。',
      lose: '复现了，打回重做。',
    },
    tiers: {
      1: {
        members: [
          { creatureId: '001', level: 15 },
          { creatureId: '009', level: 16 },
          { creatureId: '002', level: 18 },
        ],
        stage: 'alpha',
        reward: 5,
        firstClear: { exception: 3 },
      },
      2: {
        members: [
          { creatureId: '045', level: 28 },
          { creatureId: '057', level: 29 },
          { creatureId: '047', level: 31 },
        ],
        stage: 'rc',
        reward: 12,
        firstClear: { throwable: 2 },
      },
      3: {
        members: [
          { creatureId: '056', level: 42 },
          { creatureId: '049', level: 43 },
          { creatureId: '003', level: 45 },
        ],
        stage: 'rc',
        reward: 25,
        firstClear: { 'catch-all': 1 },
      },
    },
  },
  {
    id: 'ops',
    leader: '运维',
    family: 'life',
    style: '回血、吸血，耗你',
    lines: {
      intro: '我值班三天没睡了，你确定现在要上线？',
      win: '行，你这套扛得住流量。',
      lose: '告警了，先回滚吧。',
    },
    tiers: {
      1: {
        members: [
          { creatureId: '026', level: 15 },
          { creatureId: '064', level: 16 },
          { creatureId: '028', level: 18 },
        ],
        stage: 'beta',
        reward: 5,
        firstClear: { exception: 3 },
      },
      2: {
        members: [
          { creatureId: '103', level: 28 },
          { creatureId: '098', level: 29 },
          { creatureId: '105', level: 31 },
        ],
        stage: 'rc',
        reward: 12,
        firstClear: { throwable: 2 },
      },
      3: {
        members: [
          { creatureId: '019', level: 44 },
          { creatureId: '029', level: 45 },
          { creatureId: '027', level: 47 },
        ],
        stage: 'stable',
        reward: 25,
        firstClear: { 'catch-all': 1 },
      },
    },
  },
  {
    id: 'pm',
    leader: '产品经理',
    family: 'office',
    style: '卡纸、粘住、拖会，控场',
    lines: {
      intro: '需求很简单，明天能上吗？',
      win: '好的，那我们再对齐一下下个版本。',
      lose: '这个不是我想要的效果。',
    },
    tiers: {
      1: {
        members: [
          { creatureId: '060', level: 15 },
          { creatureId: '023', level: 16 },
          { creatureId: '021', level: 18 },
        ],
        stage: 'beta',
        reward: 5,
        firstClear: { exception: 3 },
      },
      2: {
        members: [
          { creatureId: '079', level: 28 },
          { creatureId: '093', level: 29 },
          { creatureId: '022', level: 31 },
        ],
        stage: 'rc',
        reward: 12,
        firstClear: { throwable: 2 },
      },
      3: {
        members: [
          { creatureId: '107', level: 43 },
          { creatureId: '093', level: 44 },
          { creatureId: '024', level: 46 },
        ],
        stage: 'stable',
        reward: 25,
        firstClear: { 'catch-all': 1 },
      },
    },
  },
  {
    id: 'architect',
    leader: '架构师',
    family: 'stack',
    style: '高防御、分身、不许连招',
    lines: {
      intro: '先画个架构图，我们从微服务讲起。',
      win: '设计合理，准了。',
      lose: '耦合太重，推倒重来。',
    },
    tiers: {
      1: {
        members: [
          { creatureId: '039', level: 15 },
          { creatureId: '013', level: 16 },
          { creatureId: '017', level: 18 },
        ],
        stage: 'beta',
        reward: 5,
        firstClear: { exception: 3 },
      },
      2: {
        members: [
          { creatureId: '040', level: 28 },
          { creatureId: '016', level: 29 },
          { creatureId: '012', level: 31 },
        ],
        stage: 'rc',
        reward: 12,
        firstClear: { throwable: 2 },
      },
      3: {
        members: [
          { creatureId: '119', level: 42 },
          { creatureId: '014', level: 43 },
          { creatureId: '043', level: 45 },
        ],
        stage: 'rc',
        reward: 25,
        firstClear: { 'catch-all': 1 },
      },
    },
  },
  {
    id: 'cto',
    leader: 'CTO',
    family: 'mystic',
    style: '反弹、免疫、出场伤害；最后一座',
    lines: {
      intro: '我只问一个问题：这能跑吗？',
      win: '能跑，上线。',
      lose: '下周一我们聊聊。',
    },
    tiers: {
      1: {
        members: [
          { creatureId: '031', level: 20 },
          { creatureId: '095', level: 21 },
          { creatureId: '033', level: 23 },
        ],
        stage: 'beta',
        // 10 × 1.5 的向下取整：5 → 7（G9）
        reward: 7,
        firstClear: { exception: 3 },
      },
      2: {
        members: [
          { creatureId: '054', level: 32 },
          { creatureId: '096', level: 33 },
          { creatureId: '032', level: 35 },
        ],
        stage: 'beta',
        // 12 × 1.5 = 18
        reward: 18,
        firstClear: { throwable: 2 },
      },
      3: {
        members: [
          { creatureId: '033', level: 47 },
          { creatureId: '091', level: 48 },
          { creatureId: '034', level: 50 },
        ],
        stage: 'rc',
        // 25 × 1.5 = 37.5，向下取整为 37
        reward: 37,
        firstClear: { 'catch-all': 1 },
      },
    },
    requires: { gyms: ['qa', 'ops', 'pm', 'architect'], tier: 1 },
  },
];

/** 全部道馆的编号，按配置顺序。 */
export const GYM_IDS: readonly GymId[] = gyms.map((gym) => gym.id);

/** 按编号取道馆，编号不在配置里只可能是代码写错了，直接抛错。 */
export function findGym(id: GymId): GymDef {
  const gym = gyms.find((item) => item.id === id);
  if (gym === undefined) {
    throw new RangeError(`没有道馆 ${id}`);
  }
  return gym;
}

/** 轮次的中文名：一面、二面、终面。 */
export function tierName(tier: GymTier): string {
  return gymConfig.tierNames[tier - 1];
}

/** 徽章的中文名：没有、铜、银、金。 */
export function badgeName(level: GymClear): string {
  return gymConfig.badgeNames[level];
}

/** 道馆场景背景的文件名（不含扩展名）：public/assets/bg/gym-{道馆 id}.webp（G19、G22）。G3 的场景用它。 */
export function gymBackground(id: GymId): string {
  return `gym-${id}`;
}
