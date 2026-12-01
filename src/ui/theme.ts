import type { FamilyId, RarityId } from '../data/types';

/**
 * 样式变量的唯一来源。
 *
 * 第一组：与 design/ui-sample.html 里 :root 的变量名和值完全一致（theme.test.ts 会核对）。
 * 第二组：样张组件 CSS 里直接写死、没有进入 :root 的颜色、阴影和字号。
 *         按规则集中放在这里，组件只引用变量。字号按像素值命名。
 */
export const theme = {
  // 纸、笔、章
  '--c-paper': '#EDF1F2',
  '--c-grid': 'rgba(35,64,168,.08)',
  '--c-sheet': '#FFFFFF',
  '--c-ink': '#1E1E24',
  '--c-ink-2': '#5E6470',
  '--c-ink-3': '#8A8F96',
  '--c-line': '#C9D1D6',
  '--c-pen': '#2340A8',
  '--c-seal': '#D7263D',
  '--c-seal-d': '#8E1022',
  '--c-manila': '#E2C27D',
  '--c-manila-d': '#C9A55A',
  '--c-marker': 'rgba(249,229,71,.8)',
  '--c-rule-red': '#F0B9BE',
  '--c-rule-blue': '#DCE4F0',
  '--c-overlay': 'rgba(30,30,36,.45)',

  // 族群色
  '--c-bug': '#E5484D',
  '--c-stack': '#3E7BFA',
  '--c-office': '#8E4EC6',
  '--c-life': '#F2994A',
  '--c-mystic': '#12A594',

  // 稀有度章色
  '--c-r-debug': '#7D7D88',
  '--c-r-info': '#3E7BFA',
  '--c-r-warn': '#C99400',
  '--c-r-error': '#D7263D',
  '--c-r-fatal': '#B0287F',

  // 字体
  '--font-title': '"SimSun", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif',
  '--font-body': '"FangSong", "STFangsong", "Noto Serif CJK SC", "Source Han Serif SC", serif',
  '--font-hand': '"KaiTi", "STKaiti", "Kaiti SC", "FangSong", serif',
  '--font-num': '"Courier New", Consolas, "Liberation Mono", monospace',

  // 字号、间距、圆角、阴影、尺寸
  '--fs-xs': '12px',
  '--fs-sm': '14px',
  '--fs-md': '16px',
  '--fs-lg': '20px',
  '--fs-xl': '28px',
  '--sp-1': '4px',
  '--sp-2': '8px',
  '--sp-3': '12px',
  '--sp-4': '16px',
  '--sp-5': '24px',
  '--sp-6': '32px',
  '--radius-sm': '3px',
  '--radius': '6px',
  '--shadow-paper': '0 1px 0 #C8CDD0, 0 10px 18px -12px rgba(0,0,0,.45)',
  '--shadow-btn': '0 2px 0 var(--c-ink)',
  '--touch': '44px',

  // 以下：样张组件里写死、未进入 :root 的值
  '--c-sheet-hover': '#FAFAF6', // 按钮悬停底色
  '--c-clip': '#8C9399', // 回形针
  '--c-toast': '#FFFDF2', // 便签底色
  '--c-toast-err': '#FFF6F6', // 错误便签底色
  '--c-tape': 'rgba(226,194,125,.55)', // 美纹纸胶带
  '--c-manila-fatal': '#D9B15A', // FATAL 档案袋（比 --c-manila-d 更深）
  '--c-unseen': '#C9CED3', // 未遇到的「？」
  '--c-void': 'rgba(255,255,255,.6)', // 「未建档」章底
  '--c-note': 'rgba(255,255,255,.85)', // 「照片待补」批注底
  '--shadow-modal': '0 24px 40px -18px rgba(0,0,0,.55)',
  '--shadow-file': '0 8px 14px -10px rgba(0,0,0,.5)',
  '--radius-lg': '12px',
  '--radius-clip': '8px', // 回形针
  '--fs-8': '8px',
  '--fs-13': '13px',
  '--fs-15': '15px',
  '--fs-17': '17px',
  '--fs-22': '22px',
  '--fs-24': '24px',
  '--fs-26': '26px',
  '--fs-56': '56px',
  '--fs-10': '10px',
  '--fs-11': '11px',
  '--fs-18': '18px',
  '--fs-30': '30px',

  // 样张 3（图鉴）、样张 4（履历表）里用到的间距和尺寸
  '--sp-9': '9px',
  '--sp-10': '10px',
  '--sp-14': '14px',
  '--sp-18': '18px',
  '--sp-22': '22px',
  '--sp-26': '26px',
  '--sp-28': '28px',
  '--sp-30': '30px',
  '--sz-progress-bar': '180px',
  '--sz-progress-bar-sm': '120px',
  '--sz-progress-height': '14px',
  '--sz-file-min': '190px',
  '--sz-th-label': '84px',
  '--sz-th-label-sm': '72px',
  '--sz-photo-cell': '200px',
  '--sz-photo-art': '140px',
  '--sz-evo-mini': '40px',
  '--c-th-head': '#F7F8F8', // 履历表表头底色

  // 楼层平面图（SVG）、手机地点登记表、调试面板
  '--c-plan-fill': 'rgba(255,255,255,.6)', // 建筑外墙的半透明底
  '--c-plan-hover': 'rgba(249,229,71,.22)', // 房间悬停的荧光黄底
  '--c-pen-soft': 'rgba(35,64,168,.18)', // 实心块（冰箱、机柜）
  '--c-corridor': '#8A93A6', // 走廊字
  '--c-sheet-edge': '#B9C3C7', // 天台图纸的边
  '--c-shadow-soft': 'rgba(0,0,0,.18)', // 天台图纸的投影
  '--c-tb-text': '#666666', // 图签文字
  '--c-tb-fill': 'rgba(255,255,255,.75)', // 图签底
  '--c-idle-hatch': 'rgba(30,30,36,.05)', // 登记表「这会儿没人」的斜纹
  '--c-term-bg': '#0E1116', // 调试面板底色
  '--c-term-ink': '#C9D1D9', // 调试面板正文
  '--c-term-line': '#30363D', // 调试面板边框
  '--c-term-field': '#161B22', // 调试面板输入框底
  '--c-term-ok': '#3FB950', // 调试面板：当前项、标题
  '--c-term-warn': '#D29922', // 调试面板：警告操作
  '--c-term-error': '#F85149', // 调试面板：危险操作（重置存档）
  '--sz-row': '56px', // 手机底部导航和地点登记表的行高
  '--sz-dbg': '360px', // 调试面板宽度

  // 宽弹窗（遭遇、精灵履历表）：电脑端与原整页内容等宽，即 1160 - 两侧 24 + 两侧纸边 28
  '--sz-modal-wide': '1168px',
  // 遭遇弹窗里画面以外的总高度（弹窗边距、标题、打断点条和按钮、日志行），用来按屏幕高度限制画面宽度
  // （U3 补充：代码窗口露 7 行，比原来的尺子高）
  '--sz-encounter-chrome': '380px',

  // 老板键的假表格：只用灰色系和系统无衬线字体（03 文档 2.5）
  '--font-sans':
    '"Segoe UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", Arial, sans-serif',
  '--c-boss-bg': '#F5F5F5',
  '--c-boss-bar': '#EBEBEB', // 工具栏、菜单栏
  '--c-boss-bar-d': '#DCDCDC', // 窗口按钮、工具按钮
  '--c-boss-head': '#F2F2F2', // 行号、列字母
  '--c-boss-grid': '#D9D9D9', // 单元格线
  '--c-boss-grid-strong': '#B5B5B5', // 表头、外框
  '--c-boss-sel': '#E8E8E8', // 当前单元格
  '--fs-boss': '13px',
  '--sz-boss-row': '24px',
  '--sz-boss-num': '44px', // 行号列宽
  '--sz-boss-col': '110px', // 数据列宽

  // 遭遇与捕捉：画面、尺子、工牌，以及 Phaser 画布里的字号
  '--c-ruler': '#FBFAF4', // 尺面
  '--c-ruler-edge': '#9AA0A6', // 尺子边框
  '--c-ruler-tick': '#555555', // 刻度
  '--c-scene-sky': '#F4F7F8', // 画面上半部分的底色
  '--c-scene-floor': '#E6ECEE', // 画面下半部分的地面
  '--radius-badge': '8px', // 工牌
  '--radius-ruler': '4px', // 尺子
  '--radius-slot': '6px', // 工牌挂绳上的卡扣
  '--radius-hl': '3px 8px 4px 9px', // 尺子上的判定区
  '--shadow-slot': 'inset 0 1px 2px rgba(0,0,0,.35)', // 卡扣的凹槽
  '--fs-120': '120px', // 捕捉演出里的括号

  // 队伍页和进化窗口（B4）
  '--sz-team-art': '150px', // 队伍格子里的立绘宽度（再按体型缩放）
  '--sz-thumb': '56px', // 待命人员的缩略图
  '--sz-roster-card': '150px', // 花名册宫格一格的最小宽度（电脑端，09 R52）
  '--sz-evo-art': '150px', // 进化窗口里的新旧立绘

  // 发布阶段（B5）：履历表的合并分支弹窗
  '--sz-merge-art': '128px', // 弹窗左边的下一阶段剪影（电脑端）
  '--sz-merge-art-sm': '120px', // 同上，手机端
  '--sz-merge-thumb': '44px', // 候选材料的缩略图
  '--sz-merge-list': '300px', // 候选材料列表的高度上限（电脑端）
  '--sz-merge-list-sm': '40vh', // 同上，手机端

  // 发布阶段（B5）：立绘的滤镜和图鉴 LTS 档案袋的金边（阴影和滤镜一律从这里取）
  '--fx-alpha': 'saturate(.75)', // alpha：颜色略微发灰
  '--fx-rc': 'drop-shadow(0 0 1px var(--c-pen)) drop-shadow(0 0 1px var(--c-pen))', // rc：外圈细蓝笔描边
  '--shadow-gold': '0 0 0 2px var(--c-manila-d), 0 0 10px var(--c-manila-d), var(--shadow-file)', // LTS 档案袋：2px 金边加轻微光晕

  // 楼层页的区域标签（E4）：右上角的遭遇红点和未开放区域的挂锁
  '--sz-tab-dot': '22px',
  '--sz-lock': '14px',

  // U1 界面改版：电梯按钮面板（不锈钢面板、显示屏）、顶栏高度、区块标题旁的徽标
  '--c-steel': '#D9DEE2', // 电梯面板底色
  '--c-steel-d': '#A9B0B6', // 电梯面板描边、螺丝
  '--c-lcd': '#1E1E24', // 电梯显示屏底色
  '--c-lcd-text': '#FF5A4E', // 电梯显示屏文字
  '--sz-elevator': '200px', // 电梯面板宽度（电脑端；比 190px 宽一点，好让「已收集 x / y 种」不换行）
  '--sz-elevator-btn': '44px', // 电梯按钮直径，等于 --touch
  '--sz-lcd-h': '40px', // 电梯显示屏高度
  '--sz-screw': '6px', // 电梯面板四角的螺丝
  '--sz-topbar': '60px', // 顶栏高度（电梯面板 sticky 的位置用，要和 AppShell 的顶栏一致）
  '--sz-badge': '18px', // 工作台区块标题旁的印章红数字徽标
  '--sz-new-dot': '10px', // 「有新的」小红点（顶栏的更新日志、玩法按钮）

  // U3 捕捉改版：打断点条（代码窗口）和捕获块托盘
  '--sz-code-line': '22px', // 代码窗口的行高（电脑端）
  '--sz-code-line-sm': '20px', // 同上，手机端
  '--sz-code-gutter': '58px', // 行号加断点槽的宽度
  '--sz-minimap': '16px', // 代码窗口右边的滚动条小地图
  '--c-error-band': 'rgba(215,38,61,.14)', // 报错段的红色高亮带
  '--c-breakpoint-row': 'rgba(35,64,168,.06)', // 断点行的淡蓝底
  '--sz-block-icon': '40px', // 托盘里的捕获块图标（电脑端）
  '--sz-block-icon-sm': '30px', // 同上，手机端
  '--sz-tray-cell': '74px', // 托盘格子的高度（电脑端；手机端不低于 --touch）

  // G1 技能图标：战斗按钮、换技能弹窗、队伍页里技能名左边的小图（sm），以及较大的位置（md）
  '--sz-skill-icon-sm': '20px',
  '--sz-skill-icon-md': '28px',

  // G3 道馆：徽章的铜、银、金（描边色和淡色圆底；没有得到的用灰色剪影，不另加颜色），以及徽章和馆主立绘的尺寸
  '--c-medal-bronze': '#A8652E',
  '--c-medal-bronze-bg': '#F6E7D8',
  '--c-medal-silver': '#7F8A96',
  '--c-medal-silver-bg': '#EEF1F4',
  '--c-medal-gold': '#C9A227',
  '--c-medal-gold-bg': '#FBF3D2',
  '--sz-medal-sm': '28px',
  '--sz-medal-md': '56px',
  '--sz-medal-lg': '120px',
  '--sz-leader-sm': '40px',
  '--sz-leader-md': '96px',
  '--sz-leader-lg': '136px',
  '--sz-gym-member': '88px', // 挑战确认里对方和我方每只精灵的立绘宽度上限
} as const;

/** 占位图脚本用的颜色（样张里没有对应变量，不写入 :root）。 */
export const placeholderPalette = {
  /** 天台夜晚背景的底色。 */
  night: '#2B2D42',
  /** 阴影和地面带用的黑色（按透明度叠加）。 */
  shade: '#000000',
} as const;

/** 族群色，供占位图和 Phaser 使用。 */
export const familyColor: Record<FamilyId, string> = {
  bug: theme['--c-bug'],
  stack: theme['--c-stack'],
  office: theme['--c-office'],
  life: theme['--c-life'],
  mystic: theme['--c-mystic'],
};

/** 稀有度章色。 */
export const rarityColor: Record<RarityId, string> = {
  debug: theme['--c-r-debug'],
  info: theme['--c-r-info'],
  warn: theme['--c-r-warn'],
  error: theme['--c-r-error'],
  fatal: theme['--c-r-fatal'],
};

/** 把 theme 里的全部变量写成 :root 上的 CSS 变量。应用启动时调用一次。 */
export function applyTheme(): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(theme)) {
    root.style.setProperty(name, value);
  }
}

/** '#RRGGBB' 转成 Phaser 使用的 0xRRGGBB 数字。 */
export function toPhaserColor(hex: string): number {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) {
    throw new Error(`toPhaserColor 只接受 #RRGGBB 格式，收到 ${hex}`);
  }
  return parseInt(m[1], 16);
}
