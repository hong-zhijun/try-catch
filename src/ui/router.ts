import { useSyncExternalStore } from 'react';
import { creatures } from '../data/creatures';
import { locations } from '../data/locations';
import type { LocationId } from '../data/types';

/** 素材检查页的路径（开发用，不套应用框架）。 */
export const ASSETS_ROUTE = '/dev/assets';

export type Route =
  | { name: 'home' }
  | { name: 'floor' }
  | { name: 'dex' }
  | { name: 'team' }
  | { name: 'colleagues' }
  | { name: 'inbox' }
  /** 领用处（09 文档）：工作台上的弹窗。 */
  | { name: 'supply' }
  /** 背包：工作台上的弹窗，列出手上有的道具（现在只有捕获块）。 */
  | { name: 'bag' }
  /** 花名册（09 文档第 4 节）：整页。 */
  | { name: 'roster' }
  /** 道馆（10 文档 G16）：整页，和楼层、图鉴、花名册同级。 */
  | { name: 'gym' }
  /** 派遣（11 文档 W33）：整页，和道馆同级。 */
  | { name: 'dispatch' }
  /** 线上事故（全楼一起打的 Boss）：整页，和道馆同级。 */
  | { name: 'incident' }
  /** 迭代周期（v0.4）：整页，和道馆同级。 */
  | { name: 'iteration' }
  /** 值班室（v0.5）：整页，和道馆同级。 */
  | { name: 'duty' }
  /** 重构工坊（v0.6）：整页，和道馆同级。 */
  | { name: 'refactor' }
  /** 评审台（v0.6）：整页，和道馆同级。 */
  | { name: 'review' }
  /** 压测演练场（v0.6）：整页，和道馆同级。 */
  | { name: 'stress' }
  /** 悬赏看板（v0.6）：整页，和道馆同级。 */
  | { name: 'bounty' }
  /** 祖传考古（v0.6）：整页，和道馆同级。 */
  | { name: 'archeology' }
  /** 从花名册打开的精灵履历表：盖在花名册上，关掉回到花名册。 */
  | { name: 'roster-detail'; id: string }
  | { name: 'battle'; id: number }
  /** 从同事页发起挑战后看的战报：盖在同事页上，关掉回到同事页（不跳去收件箱）。 */
  | { name: 'challenge'; id: number }
  | { name: 'detail'; id: string }
  | { name: 'encounter'; location: LocationId }
  | { name: 'assets' };

function isLocationId(value: string): value is LocationId {
  return Object.hasOwn(locations, value);
}

/**
 * 把 hash 路径（不含 #）映射到页面。
 * 不认识的路径返回 null，由 App 跳转到 '/'（工作台）。
 */
export function matchRoute(path: string): Route | null {
  const clean = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  if (clean === '' || clean === '/') {
    return { name: 'home' };
  }
  if (clean === '/floor') {
    return { name: 'floor' };
  }
  if (clean === '/dex') {
    return { name: 'dex' };
  }
  if (clean === '/team') {
    return { name: 'team' };
  }
  if (clean === '/colleagues') {
    return { name: 'colleagues' };
  }
  if (clean === '/inbox') {
    return { name: 'inbox' };
  }
  if (clean === '/supply') {
    return { name: 'supply' };
  }
  if (clean === '/bag') {
    return { name: 'bag' };
  }
  if (clean === '/roster') {
    return { name: 'roster' };
  }
  if (clean === '/gym') {
    return { name: 'gym' };
  }
  if (clean === '/dispatch') {
    return { name: 'dispatch' };
  }
  if (clean === '/incident') {
    return { name: 'incident' };
  }
  if (clean === '/iteration') {
    return { name: 'iteration' };
  }
  if (clean === '/duty') {
    return { name: 'duty' };
  }
  if (clean === '/refactor') {
    return { name: 'refactor' };
  }
  if (clean === '/review') {
    return { name: 'review' };
  }
  if (clean === '/stress') {
    return { name: 'stress' };
  }
  if (clean === '/bounty') {
    return { name: 'bounty' };
  }
  if (clean === '/archeology') {
    return { name: 'archeology' };
  }
  if (clean === ASSETS_ROUTE) {
    return { name: 'assets' };
  }
  const detail = /^\/dex\/([^/]+)$/.exec(clean);
  if (detail && creatures.some((creature) => creature.id === detail[1])) {
    return { name: 'detail', id: detail[1] };
  }
  const rosterDetail = /^\/roster\/([^/]+)$/.exec(clean);
  if (rosterDetail && creatures.some((creature) => creature.id === rosterDetail[1])) {
    return { name: 'roster-detail', id: rosterDetail[1] };
  }
  const challenge = /^\/colleagues\/battle\/(\d+)$/.exec(clean);
  if (challenge) {
    return { name: 'challenge', id: Number(challenge[1]) };
  }
  const battle = /^\/battle\/(\d+)$/.exec(clean);
  if (battle) {
    return { name: 'battle', id: Number(battle[1]) };
  }
  const encounter = /^\/encounter\/([^/]+)$/.exec(clean);
  if (encounter && isLocationId(encounter[1])) {
    return { name: 'encounter', location: encounter[1] };
  }
  return null;
}

/** 切换 hash 路由，例如 navigate('/dex') 得到 #/dex。 */
export function navigate(path: string): void {
  window.location.hash = path;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function readHash(): string {
  return window.location.hash.replace(/^#/, '');
}

/** 返回 # 后面的路径，例如 '#/dev/assets' 得到 '/dev/assets'。 */
export function useHashRoute(): string {
  return useSyncExternalStore(subscribe, readHash, () => '');
}
