import type { AreaDef } from '../../../data/areas';
import { locations } from '../../../data/locations';
import type { LocationId } from '../../../data/types';
import { cx } from '../../cx';
import { roomSummary, type RoomStatus } from '../room-status';
import { AreaNote } from './AreaNote';
import styles from './FloorPlan.module.css';
import { inset, type PlanBox, type PlanPoint } from './plan-geometry';
import { PlanHit, PlanMarker, PlanPen, PlanStatus } from './plan-parts';
import { RoomSketch } from './room-sketches';

export interface AreaPlanProps {
  area: AreaDef;
  rooms: Record<LocationId, RoomStatus>;
  /** 图签里的日期，YYYY-MM-DD。 */
  date: string;
  /** 图签里的时段标签。 */
  slot: string;
  onRoomClick: (location: LocationId) => void;
}

/** 状态文字的字号（px），与 3F 主图一致。 */
const STATUS_PX = 20;

/* 红笔圈和 3F 工位区的圈是同一个形状，圆心平移到房间右侧中间（见 penTransform）。 */
const PEN_LOOP = 'M650 90c12-16 42-14 48 6c6 20-8 36-30 36c-22 0-34-14-30-30c2-6 6-10 12-12';
const PEN_CENTER = { x: 668.4, y: 105.7 };
const PEN_BANG = { x: 661, y: 124 };

/**
 * 通用平面图（E4，样张 1 的画法）：房间按区域的 layout 画框，名字在左上，状态在左下，红笔圈在右侧。
 * 状态的画法和 3F 平面图一样：有遭遇画红笔圈和「!」，等待刷新写倒计时，这会儿没人盖斜线。
 * 手机端和 3F 平面图一样：平面图缩小，只留墙、房间名和红圈，状态和图签看下方的登记表。
 * TODO(规则待定): 任务说明写的是「手机端和 FloorPlan 一样隐藏」，这里按 FloorPlan 的手机规则实现（缩小显示，不整张隐藏）；等确认。
 */
export function AreaPlan({ area, rooms, date, slot, onRoomClick }: AreaPlanProps) {
  const layout = area.layout ?? {};
  const placed = area.locations.flatMap((location) => {
    const box = layout[location];
    return box === undefined ? [] : [{ location, box }];
  });
  const open = (location: LocationId) => () => onRoomClick(location);

  return (
    <svg
      className={styles.plan}
      viewBox="0 0 1040 470"
      role="group"
      aria-label={`${area.name}平面图`}
    >
      <defs>
        <pattern
          id="area-hatch"
          width="9"
          height="9"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
        >
          <line className={styles.hatchLine} x1="0" y1="0" x2="0" y2="9" />
        </pattern>
      </defs>

      {/* 墙和地板：每个房间一个方框，外墙的墨线和 3F 的外墙一样粗 */}
      <g className={styles.wall}>
        {placed.map(({ location, box }) => (
          <rect
            key={location}
            className={styles.outer}
            x={box.x}
            y={box.y}
            width={box.width}
            height={box.height}
          />
        ))}
      </g>
      {/* 这会儿没人的房间盖一层斜线 */}
      {placed
        .filter(({ location }) => rooms[location].kind === 'empty')
        .map(({ location, box }) => (
          <rect key={location} {...inset(box)} fill="url(#area-hatch)" />
        ))}

      {/* 房间名：左上角，英文是地点编号（和 3F 的英文名同一个位置） */}
      <g className={styles.lbl}>
        {placed.map(({ location, box }) => (
          <text key={location} x={box.x + 16} y={box.y + 34}>
            {locations[location].name}
            <tspan className={styles.en} dx="8">
              {location.toUpperCase()}
            </tspan>
          </text>
        ))}
      </g>

      {/* 小物件：每个地点按主题画的线描物件（room-sketches.tsx） */}
      {placed.map(({ location, box }) => (
        <RoomSketch key={location} location={location} box={box} />
      ))}

      {placed.map(({ location, box }) => (
        <PlanMarker key={location} at={statusAt(box)} fontPx={STATUS_PX} status={rooms[location]} />
      ))}
      <g className={styles.st}>
        {placed.map(({ location, box }) => (
          <PlanStatus key={location} at={statusAt(box)} status={rooms[location]} />
        ))}
      </g>

      {placed.map(({ location, box }) => (
        <PlanPen
          key={location}
          pen={{ loop: PEN_LOOP, bang: PEN_BANG, transform: penTransform(box) }}
          status={rooms[location]}
        />
      ))}

      <text x="400" y="245" className={styles.corridor}>
        {'走 廊　C O R R I D O R'}
      </text>

      {/* 区域便签：图签上方的空白，贴一张小图纸（照天台的画法） */}
      <AreaNote area={area} />

      {/* 图签：和 3F 的图签同样式，图名是区域名 */}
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
          {area.name}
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

      {/* 房间热区放在最上层：悬停的荧光黄底看得见，鼠标和键盘都从这里进房间 */}
      {placed.map(({ location, box }) => (
        <PlanHit
          key={location}
          box={box}
          label={`${locations[location].name}：${roomSummary(rooms[location])}`}
          onOpen={open(location)}
        />
      ))}
    </svg>
  );
}

/** 状态文字的起点：房间左下角，离底边 14px。 */
function statusAt(box: PlanBox): PlanPoint {
  return { x: box.x + 16, y: box.y + box.height - 14 };
}

/** 红笔圈的位置：房间右侧中间，不压住左边的房间名和状态。 */
function penTransform(box: PlanBox): string {
  const x = box.x + box.width * 0.78;
  const y = box.y + box.height * 0.5;
  return `translate(${x} ${y}) translate(${-PEN_CENTER.x} ${-PEN_CENTER.y})`;
}
