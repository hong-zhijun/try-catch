/* 平面图的几何：房间框、点、红笔圈的定义，坐标都是 SVG 视窗（1040 × 470）里的。 */

export interface PlanBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlanPoint {
  x: number;
  y: number;
}

/** 红笔圈：路径、「!」的位置、平移缩放，缩小过的圈要补回线宽和字号（见 FloorPlan.module.css）。 */
export interface PenShape {
  loop: string;
  bang: PlanPoint;
  transform?: string;
  size?: 's80' | 's75';
}

/** 房间框向里缩进 2px，斜线和地板纹都盖在这里。 */
export function inset(box: PlanBox): PlanBox {
  return { x: box.x + 2, y: box.y + 2, width: box.width - 4, height: box.height - 4 };
}
