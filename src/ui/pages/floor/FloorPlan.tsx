import { formatCountdown } from '../../../core/time';
import { locations } from '../../../data/locations';
import type { LocationId } from '../../../data/types';
import { cx } from '../../cx';
import type { RoomStatus } from '../room-status';
import styles from './FloorPlan.module.css';

export interface FloorPlanProps {
  rooms: Record<LocationId, RoomStatus>;
  /** 图签里的日期，YYYY-MM-DD。 */
  date: string;
  /** 图签里的时段标签。 */
  slot: string;
  onRoomClick: (location: LocationId) => void;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

/* 以下坐标照搬 design/ui-sample.html 样张 1（SVG 视窗 1040 × 470）。 */

/** 房间热区（样张的 .hit）。天台的热区在图纸内部，坐标是图纸自己的。 */
const HIT: Record<LocationId, Box> = {
  'meeting-room': { x: 20, y: 20, width: 270, height: 190 },
  workspace: { x: 290, y: 20, width: 470, height: 190 },
  pantry: { x: 20, y: 260, width: 300, height: 190 },
  'server-room': { x: 320, y: 260, width: 250, height: 190 },
  rooftop: { x: 790, y: 22, width: 230, height: 226 },
};

/** 房间内侧（向里缩进 2px），斜线和地板纹都盖在这里。 */
function inset(box: Box): Box {
  return { x: box.x + 2, y: box.y + 2, width: box.width - 4, height: box.height - 4 };
}

/** 状态文字的起点（样张 .st 的位置）。 */
const STATUS_AT: Record<LocationId, Point> = {
  'meeting-room': { x: 36, y: 200 },
  workspace: { x: 336, y: 198 },
  pantry: { x: 36, y: 402 },
  'server-room': { x: 336, y: 438 },
  rooftop: { x: 806, y: 232 },
};

/**
 * 红笔圈：工位区的圈是样张原样；其他房间的圈在样张里没有，按同样的圈平移（和缩放）到房间的空地。
 * PEN_LOOP 的外框中心约为 (668.4, 105.7)，平移和缩放都以这个中心为准。
 */
const PEN_LOOP = 'M650 90c12-16 42-14 48 6c6 20-8 36-30 36c-22 0-34-14-30-30c2-6 6-10 12-12';
const PEN_LOOP_SERVER = 'M514 384c10-14 34-12 40 4c6 16-4 32-24 32c-20 0-30-12-28-26';
interface PenDef {
  loop: string;
  bang: Point;
  transform?: string;
  /** 缩小过的圈：线宽和「!」字号按缩放倍数补回来，视觉上与其他房间一致（见 CSS）。 */
  size?: 's80' | 's75';
}
const PEN: Record<LocationId, PenDef> = {
  'meeting-room': { loop: PEN_LOOP, bang: { x: 661, y: 124 }, transform: 'translate(-610 -26)' },
  workspace: { loop: PEN_LOOP, bang: { x: 661, y: 124 } },
  // 茶水间：圆桌（中心 160,340）和冰箱（左边 x=274）之间的空地，圆心 (237, 350)
  pantry: {
    loop: PEN_LOOP,
    bang: { x: 661, y: 124 },
    transform: 'translate(237 350) scale(0.8) translate(-668.4 -105.7)',
    size: 's80',
  },
  'server-room': { loop: PEN_LOOP_SERVER, bang: { x: 524, y: 412 } },
  // 天台：空调外机（底边 y=106）和长椅（顶边 y=160）之间的空地，圆心 (948, 130)
  rooftop: {
    loop: PEN_LOOP,
    bang: { x: 661, y: 124 },
    transform: 'translate(948 130) scale(0.75) translate(-668.4 -105.7)',
    size: 's75',
  },
};

/** 状态文字的字号（px，与 CSS 的 .hot、.sheetText 一致），用来算荧光笔底的宽度。 */
const MAIN_STATUS_PX = 20;
const SHEET_STATUS_PX = 16;

/** 房间状态的文字，供无障碍名称用（与画面上的文字含义一致）。 */
function summary(status: RoomStatus): string {
  switch (status.kind) {
    case 'encounter':
      return `有动静，还剩 ${status.minutesLeft} 分钟`;
    case 'empty':
      return `这会儿没人 · ${formatCountdown(status.refreshInMs)}`;
    case 'waiting':
      return `下次刷新 ${formatCountdown(status.refreshInMs)}`;
  }
}

/**
 * 楼层平面图（SVG，样张 1）。房间状态由 rooms 参数驱动：
 * 有遭遇画红笔圈和「!」，等待刷新写倒计时，这会儿没人盖斜线。
 * 点击房间：有遭遇时进入遭遇画面，没有则由 onRoomClick 提示。楼梯间不可点。
 */
export function FloorPlan({ rooms, date, slot, onRoomClick }: FloorPlanProps) {
  const label = (location: LocationId) =>
    `${locations[location].name}：${summary(rooms[location])}`;
  const open = (location: LocationId) => () => onRoomClick(location);
  const isEmpty = (location: LocationId) => rooms[location].kind === 'empty';

  return (
    <svg className={styles.plan} viewBox="0 0 1040 470" role="group" aria-label="三层平面图">
      <defs>
        <pattern
          id="hatch"
          width="9"
          height="9"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
        >
          <line className={styles.hatchLine} x1="0" y1="0" x2="0" y2="9" />
        </pattern>
        <pattern
          id="rackhatch"
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line className={styles.rackLine} x1="0" y1="0" x2="0" y2="5" />
        </pattern>
        <pattern id="tiles" width="20" height="20" patternUnits="userSpaceOnUse">
          <rect className={styles.tile} width="20" height="20" />
        </pattern>
      </defs>

      {/* 房间热区放在最下层；其余图形都不接收鼠标，点击直接落到热区上 */}
      <HitArea
        box={HIT['meeting-room']}
        label={label('meeting-room')}
        onOpen={open('meeting-room')}
      />
      <HitArea box={HIT.workspace} label={label('workspace')} onOpen={open('workspace')} />
      <HitArea box={HIT.pantry} label={label('pantry')} onOpen={open('pantry')} />
      <HitArea box={HIT['server-room']} label={label('server-room')} onOpen={open('server-room')} />

      {/* 底纹：机房是防静电地板；空着的房间盖一层斜线 */}
      <rect {...inset(HIT['server-room'])} fill="url(#tiles)" />
      {isEmpty('meeting-room') && <rect {...inset(HIT['meeting-room'])} fill="url(#hatch)" />}
      {isEmpty('workspace') && <rect {...inset(HIT.workspace)} fill="url(#hatch)" />}
      {isEmpty('pantry') && <rect {...inset(HIT.pantry)} fill="url(#hatch)" />}

      <g className={styles.wall}>
        <rect className={styles.outer} x="20" y="20" width="740" height="430" />
        <path d="M20 210H180 M220 210H420 M460 210H640 M680 210H760" />
        <path d="M20 260H120 M160 260H420 M460 260H600 M640 260H760" />
        <path d="M290 20V210 M320 260V450 M570 260V450" />
      </g>

      <g className={styles.door}>
        <path d="M180 210V172 A38 38 0 0 1 218 210" />
        <path d="M420 210V172 A38 38 0 0 1 458 210" />
        <path d="M680 210V172 A38 38 0 0 0 642 210" />
        <path d="M120 260V298 A38 38 0 0 0 158 260" />
        <path d="M460 260V298 A38 38 0 0 1 422 260" />
      </g>

      <g className={styles.furn}>
        <ellipse cx="155" cy="128" rx="82" ry="32" />
        <g>
          <rect x="92" y="84" width="18" height="12" rx="3" />
          <rect x="127" y="84" width="18" height="12" rx="3" />
          <rect x="162" y="84" width="18" height="12" rx="3" />
          <rect x="197" y="84" width="18" height="12" rx="3" />
          <rect x="92" y="160" width="18" height="12" rx="3" />
          <rect x="127" y="160" width="18" height="12" rx="3" />
          <rect x="162" y="160" width="18" height="12" rx="3" />
          <rect x="197" y="160" width="18" height="12" rx="3" />
          <rect x="54" y="121" width="12" height="18" rx="3" />
          <rect x="244" y="121" width="12" height="18" rx="3" />
        </g>
        <path className={styles.dash} d="M110 30H220" />
        <rect className={styles.solid} x="276" y="70" width="7" height="110" />
        <g id="desks">
          <rect x="330" y="84" width="58" height="28" />
          <rect x="330" y="112" width="58" height="28" />
          <path className={styles.thin} d="M343 108h32 M343 116h32" />
          <circle cx="359" cy="74" r="8" />
          <circle cx="359" cy="150" r="8" />
        </g>
        <use href="#desks" x="82" />
        <use href="#desks" x="164" />
        <use href="#desks" x="246" />
        <circle cx="726" cy="58" r="16" />
        <path className={styles.thin} d="M726 42q-8 8 0 16q8 8 0 16 M710 58q8-6 16 0q8 6 16 0" />
        <rect x="694" y="150" width="46" height="30" rx="3" />
        <path className={styles.thin} d="M702 158h30" />
        <rect x="30" y="418" width="210" height="24" />
        <rect x="60" y="422" width="36" height="16" rx="6" />
        <circle cx="78" cy="430" r="2.5" />
        <rect className={styles.solidSoft} x="150" y="414" width="28" height="28" rx="3" />
        <circle cx="164" cy="428" r="7" />
        <rect x="274" y="300" width="36" height="44" />
        <path className={styles.thin} d="M274 314h36" />
        <circle cx="160" cy="340" r="24" />
        <circle cx="128" cy="340" r="7" />
        <circle cx="192" cy="340" r="7" />
        <circle cx="160" cy="372" r="7" />
        <g id="racks">
          <rect x="345" y="300" width="26" height="42" fill="url(#rackhatch)" />
          <rect x="375" y="300" width="26" height="42" fill="url(#rackhatch)" />
          <rect x="405" y="300" width="26" height="42" fill="url(#rackhatch)" />
          <rect x="435" y="300" width="26" height="42" fill="url(#rackhatch)" />
          <rect x="465" y="300" width="26" height="42" fill="url(#rackhatch)" />
        </g>
        <use href="#racks" y="64" />
        <rect x="514" y="298" width="40" height="70" rx="3" />
        <circle cx="534" cy="333" r="14" />
        <path className={styles.thin} d="M534 319v28 M520 333h28" />
        <path
          className={styles.thin}
          d="M600 300h120 M600 316h120 M600 332h120 M600 348h120 M600 364h120 M600 380h120 M600 396h120 M600 412h120"
        />
        <path d="M600 300v112 M720 300v112" />
        <path d="M660 420V292 M652 302l8-12l8 12" strokeWidth={1.4} />
      </g>

      <g className={styles.lbl}>
        <text x="36" y="48">
          会议室
          <tspan className={styles.en} dx="8">
            MEETING
          </tspan>
        </text>
        <text x="306" y="48">
          工位区
          <tspan className={styles.en} dx="8">
            WORKSPACE
          </tspan>
        </text>
        <text x="36" y="288">
          茶水间
          <tspan className={styles.en} dx="8">
            PANTRY
          </tspan>
        </text>
        <text x="336" y="288">
          机房
          <tspan className={styles.en} dx="8">
            SERVER
          </tspan>
        </text>
        <text x="586" y="288" className={styles.minor}>
          楼梯间
        </text>
      </g>
      <text x="390" y="240" className={styles.corridor}>
        {'走 廊　C O R R I D O R'}
      </text>

      <Marker location="meeting-room" status={rooms['meeting-room']} />
      <Marker location="workspace" status={rooms.workspace} />
      <Marker location="pantry" status={rooms.pantry} />
      <Marker location="server-room" status={rooms['server-room']} />

      <g className={styles.st}>
        <StatusText location="meeting-room" status={rooms['meeting-room']} />
        <StatusText location="workspace" status={rooms.workspace} />
        <StatusText location="pantry" status={rooms.pantry} />
        <StatusText location="server-room" status={rooms['server-room']} />
        <text x="676" y="440" className={styles.up}>
          ↑ 天台
        </text>
      </g>

      <RoomPen location="meeting-room" status={rooms['meeting-room']} />
      <RoomPen location="workspace" status={rooms.workspace} />
      <RoomPen location="pantry" status={rooms.pantry} />
      <RoomPen location="server-room" status={rooms['server-room']} />

      {/* 天台图纸：用回形针夹在主图右上，是天台的热区 */}
      <g className={styles.sheet} transform="rotate(1.6 905 135)">
        <rect className={styles.paper} x="790" y="22" width="230" height="226" />
        {isEmpty('rooftop') && <rect {...inset(HIT.rooftop)} fill="url(#hatch)" />}
        <rect className={styles.parapet} x="806" y="52" width="198" height="150" />
        <circle cx="850" cy="96" r="26" />
        <circle cx="850" cy="96" r="18" className={styles.thin} />
        <rect x="910" y="72" width="34" height="34" rx="3" />
        <circle cx="927" cy="89" r="11" className={styles.thin} />
        <rect x="954" y="72" width="34" height="34" rx="3" />
        <circle cx="971" cy="89" r="11" className={styles.thin} />
        <circle cx="830" cy="176" r="9" />
        <path className={styles.thin} d="M824 170l12 12 M836 170l-12 12" />
        <circle cx="986" cy="176" r="9" />
        <path className={styles.thin} d="M980 170l12 12 M992 170l-12 12" />
        <rect x="880" y="160" width="64" height="16" rx="3" />
        <text x="806" y="42" className={styles.sheetT}>
          天台
          <tspan className={styles.en} dx="6">
            ROOFTOP · RF
          </tspan>
        </text>
        <Marker location="rooftop" status={rooms.rooftop} />
        <g className={styles.st}>
          <StatusText location="rooftop" status={rooms.rooftop} />
        </g>
        <RoomPen location="rooftop" status={rooms.rooftop} />
        <HitArea box={HIT.rooftop} label={label('rooftop')} onOpen={open('rooftop')} />
      </g>
      <path className={styles.pclip} d="M898 10v28a6 6 0 0 0 12 0V14a4 4 0 0 0-8 0v22" />

      {/* 图签 */}
      <g className={styles.tb}>
        <rect x="790" y="280" width="230" height="170" />
        <path d="M790 314H1020 M790 348H1020 M790 382H1020 M790 416H1020 M846 280V450" />
        <text x="802" y="302">
          工程
        </text>
        <text x="858" y="302" className={styles.v}>
          Try Catch 有限公司
        </text>
        <text x="802" y="336">
          图名
        </text>
        <text x="858" y="336" className={styles.v}>
          三层平面图
        </text>
        <text x="802" y="370">
          比例
        </text>
        <text x="858" y="370" className={styles.v}>
          1 : 100
        </text>
        <text x="802" y="404">
          日期
        </text>
        <text x="858" y="404" className={styles.v}>
          {date}
        </text>
        <text x="802" y="438">
          时段
        </text>
        <text x="858" y="438" className={cx(styles.v, styles.handT)}>
          {slot}
        </text>
      </g>
    </svg>
  );
}

/** 房间热区。键盘也能用：Tab 聚焦后按 Enter 或空格。 */
function HitArea({ box, label, onOpen }: { box: Box; label: string; onOpen: () => void }) {
  return (
    <rect
      className={styles.hit}
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    />
  );
}

/**
 * 有遭遇时的「有动静」荧光笔底。宽度跟着字号走：「有动静」三个字加一点余量。
 * 主楼层是 64（20px 字），天台图纸是 52（16px 字）。
 */
function Marker({ location, status }: { location: LocationId; status: RoomStatus }) {
  if (status.kind !== 'encounter') {
    return null;
  }
  const at = STATUS_AT[location];
  const fontPx = location === 'rooftop' ? SHEET_STATUS_PX : MAIN_STATUS_PX;
  return (
    <rect
      className={styles.marker}
      x={at.x - 3}
      y={at.y - 13}
      width={fontPx * 3 + 4}
      height={13}
      rx={3}
    />
  );
}

/**
 * 房间状态文字：有遭遇、等待刷新、这会儿没人三种写法。
 * 天台图纸上的写法更短（「有动静 · 还剩 N 分」），字号 16px，保证完整落在纸面内。
 */
function StatusText({ location, status }: { location: LocationId; status: RoomStatus }) {
  const at = STATUS_AT[location];
  const onSheet = location === 'rooftop';
  switch (status.kind) {
    case 'encounter':
      return onSheet ? (
        <text x={at.x} y={at.y} className={cx(styles.hot, styles.sheetText)}>
          有动静 · 还剩 <tspan className={styles.n}>{status.minutesLeft}</tspan> 分
        </text>
      ) : (
        <text x={at.x} y={at.y} className={styles.hot}>
          有动静，还剩 <tspan className={styles.n}>{status.minutesLeft}</tspan> 分钟
        </text>
      );
    case 'empty':
      return (
        <text x={at.x} y={at.y} className={cx(styles.dim, onSheet && styles.sheetText)}>
          这会儿没人 · <tspan className={styles.n}>{formatCountdown(status.refreshInMs)}</tspan>
        </text>
      );
    case 'waiting':
      return (
        <text x={at.x} y={at.y} className={onSheet ? styles.sheetText : undefined}>
          下次刷新 <tspan className={styles.n}>{formatCountdown(status.refreshInMs)}</tspan>
        </text>
      );
  }
}

/**
 * 有遭遇时的红笔圈。遭遇编号（key）变了就重新挂载，画圈动画会再播一次。
 */
function RoomPen({ location, status }: { location: LocationId; status: RoomStatus }) {
  if (status.kind !== 'encounter') {
    return null;
  }
  const pen = PEN[location];
  return (
    <g
      key={status.key}
      className={cx(styles.redpen, pen.size && styles[pen.size])}
      transform={pen.transform}
    >
      <path className={styles.draw} d={pen.loop} />
      <text x={pen.bang.x} y={pen.bang.y}>
        !
      </text>
    </g>
  );
}
