import { lazy, Suspense, useEffect } from 'react';
import { findCreature } from '../core/spawn';
import { locations } from '../data/locations';
import { gameStore } from '../state/game-store';
import { subscribeSaveError } from '../state/save-error';
import { AppShell, type ShellTab } from './layout/AppShell';
import { BossKey } from './boss/BossKey';
import { ToastProvider } from './components/toast/ToastProvider';
import { useToast } from './components/toast/useToast';
import { DebugPanel } from './debug/DebugPanel';
import { usePageVisibility } from './hooks/usePageVisibility';
import { useTitleNotice } from './hooks/useTitleNotice';
import { DexPage } from './pages/DexPage';
import { DetailPage } from './pages/DetailPage';
import { FloorPage } from './pages/FloorPage';
import { TeamPage } from './pages/TeamPage';
import { matchRoute, navigate, useHashRoute, type Route } from './router';

// 遭遇页和素材检查页才会用到 Phaser：动态 import，让 Phaser 不进首屏的 JS。
const EncounterPage = lazy(() =>
  import('./pages/EncounterPage').then((module) => ({ default: module.EncounterPage })),
);
const AssetsPage = lazy(() =>
  import('./pages/dev/AssetsPage').then((module) => ({ default: module.AssetsPage })),
);

/** 界面驱动的计时：每秒推进一次世界。 */
const TICK_MS = 1000;

export function App() {
  const route = matchRoute(useHashRoute());
  const unknown = route === null;

  // 标签页不可见时暂停，以及只改标题的静默通知
  usePageVisibility();
  useTitleNotice();

  // 不认识的路径跳转到楼层
  useEffect(() => {
    if (unknown) {
      navigate('/');
    }
  }, [unknown]);

  // 打开时先推进一次，之后每秒一次
  useEffect(() => {
    gameStore.getState().tick();
    const id = window.setInterval(() => gameStore.getState().tick(), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  return (
    <ToastProvider>
      <SaveErrorWatcher />
      <VisibilityWatcher />
      <BossKey />
      <Suspense fallback={<RouteLoading />}>{renderRoute(route)}</Suspense>
      {import.meta.env.DEV ? <DebugPanel /> : null}
    </ToastProvider>
  );
}

/** 动态加载页面时先占个位。 */
function RouteLoading() {
  return <p className="muted">正在加载…</p>;
}

/** 存档写入失败时弹错误 Toast；节流在 game store 里做。 */
function SaveErrorWatcher() {
  const toast = useToast();
  useEffect(
    () =>
      subscribeSaveError(() => {
        toast({
          type: 'error',
          title: '存档写入失败',
          text: '浏览器存储可能已满，清理后重试。',
        });
      }),
    [toast],
  );
  return null;
}

/** 切回前台时让海森堡虫累计后台时长，有遭遇现身就弹提示。 */
function VisibilityWatcher() {
  const toast = useToast();
  useEffect(() => {
    const onVisibilityChange = () => {
      const reveals = gameStore.getState().pageVisibility(!document.hidden);
      for (const reveal of reveals) {
        toast({
          type: 'info',
          title: `${findCreature(reveal.creatureId).name}现身了`,
          text: `在${locations[reveal.location].name}，快去看看。`,
        });
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [toast]);
  return null;
}

/**
 * 楼层、图鉴、队伍是底层页面；遭遇、精灵详情是盖在底层上面的弹窗。
 * 底层的 AppShell 和页面在树里的位置、类型固定，打开或关闭弹窗时不会重新挂载，
 * 图鉴的筛选、进化链分组开关和滚动位置都保留。
 */
function renderRoute(route: Route | null) {
  if (route === null) {
    return null;
  }
  if (route.name === 'assets') {
    return <AssetsPage />;
  }
  const base = baseOf(route);
  return (
    <>
      <AppShell active={base}>{pageOf(base)}</AppShell>
      {overlayOf(route)}
    </>
  );
}

/** 路由属于哪个底层页签：精灵详情盖在图鉴上，遭遇盖在楼层上。 */
function baseOf(route: Route): ShellTab {
  switch (route.name) {
    case 'dex':
    case 'detail':
      return 'dex';
    case 'team':
      return 'team';
    default:
      return 'floor';
  }
}

function pageOf(base: ShellTab) {
  switch (base) {
    case 'dex':
      return <DexPage />;
    case 'team':
      return <TeamPage />;
    case 'floor':
      return <FloorPage />;
  }
}

/** 底层页面上面的弹窗；没有弹窗的路由返回 null。 */
function overlayOf(route: Route) {
  switch (route.name) {
    case 'detail':
      return <DetailPage id={route.id} />;
    case 'encounter':
      // 单独一个 Suspense：Phaser 加载时只让弹窗位置空着，底层页面照常显示
      return (
        <Suspense fallback={null}>
          <EncounterPage location={route.location} />
        </Suspense>
      );
    default:
      return null;
  }
}
