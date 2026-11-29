import type { AreaDef } from '../../../data/areas';
import { cx } from '../../cx';
import planStyles from './FloorPlan.module.css';
import styles from './AreaNote.module.css';

/**
 * 区域便签（E1 第 4.2 节第 2 条）：贴在通用平面图右上角、图签上方的空白里。
 * 画法照 3F 天台那张小图纸：白纸、斜一点、回形针。内容是区域名、一句简介、野生等级加成。
 * 手机端隐藏（见 AreaNote.module.css）。
 */
export function AreaNote({ area }: { area: AreaDef }) {
  return (
    <g className={cx(planStyles.sheet, styles.note)} transform="rotate(-1.6 905 135)">
      <rect className={planStyles.paper} x="790" y="28" width="230" height="206" />
      <path className={planStyles.pclip} d="M960 16v28a6 6 0 0 0 12 0V20a4 4 0 0 0-8 0v22" />
      <text x="806" y="58" className={planStyles.sheetT}>
        {area.name}
      </text>
      <path className={cx(planStyles.thin, planStyles.dash)} d="M806 70H1004" />
      <foreignObject x="806" y="80" width="198" height="112">
        <div className={styles.blurb}>{area.blurb}</div>
      </foreignObject>
      <text x="806" y="216" className={planStyles.handT}>
        野生等级 <tspan className={planStyles.n}>+{area.levelBonus}</tspan>
      </text>
    </g>
  );
}
