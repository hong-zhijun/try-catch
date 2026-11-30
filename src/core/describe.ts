import { locations } from '../data/locations';
import type { CreatureDef, TimeWindow } from '../data/types';
import { toMinutes } from './time';

const DAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 精灵出没地点和时段，履历表「出没」一行用。 */
export interface HabitatText {
  location: string;
  windows: string;
}

/**
 * 一个时间窗口的文案：
 * 00:00–24:00 写「全天」；跨午夜写「19:00–次日 06:00」；有 days 时加「周五」前缀。
 */
export function formatTimeWindow(window: TimeWindow): string {
  const fullDay = window.start === '00:00' && window.end === '24:00';
  const overnight = !fullDay && toMinutes(window.end) <= toMinutes(window.start);
  let range: string;
  if (fullDay) {
    range = '全天';
  } else if (overnight) {
    range = `${window.start}–次日 ${window.end}`;
  } else {
    range = `${window.start}–${window.end}`;
  }

  const day = window.days?.map((d) => DAY_LABELS[d] ?? `星期${d}`).join('、');
  return day === undefined || day === '' ? range : `${day} ${range}`;
}

/**
 * 履历表「出没」的文案。不在野外刷新时返回 null，界面写「不在野外出没」。
 * 地点之间用「；」连接，多个窗口用「、」连接。
 */
export function habitatText(creature: CreatureDef): HabitatText[] | null {
  if (!creature.wild || creature.habitats.length === 0) {
    return null;
  }
  return creature.habitats.map((habitat) => ({
    location: locations[habitat.location].name,
    windows: habitat.windowsLabel ?? habitat.windows.map(formatTimeWindow).join('、'),
  }));
}

/**
 * 进化条件：有等级写「Lv.16」，有附加条件再加「 + …」；只有附加条件时直接写它。
 * Code Review 条件（C4，review: true）写「Code Review」（任务说明 4.5），不写 note 的长说明。
 */
// TODO(规则待定): 4.5 写的进化链文字是「Lv.40 + Code Review」，而 note 写的是「需要交换给同事一次（Code Review）」，两处文字不一致，这里按 4.5 显示，note 留在数据里。
export function formatEvolutionCondition(creature: CreatureDef): string {
  const evolution = creature.evolution;
  if (evolution === undefined) {
    return '';
  }
  const parts: string[] = [];
  if (evolution.level !== undefined) {
    parts.push(`Lv.${evolution.level}`);
  }
  if (evolution.review === true) {
    parts.push('Code Review');
  } else if (evolution.note !== undefined) {
    parts.push(evolution.note);
  }
  return parts.join(' + ');
}
