import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { giftText, pendingGifts } from '../core/gift';
import { findCreature } from '../core/spawn';
import { areas } from '../data/areas';
import { locations } from '../data/locations';
import { syncEngine } from '../net/services';
import type { UserInfo } from '../shared/api';
import { evolutionQueue, useEvolutionQueue } from '../state/evolution-queue';
import { gameStore, useGame } from '../state/game-store';
import { subscribeSaveError } from '../state/save-error';
import { useSession } from '../state/session-store';
import { AppShell } from './layout/AppShell';
import { BossKey } from './boss/BossKey';
import { Modal } from './components/Modal';
import { ToastProvider } from './components/toast/ToastProvider';
import { useToast } from './components/toast/useToast';
import { DebugPanel } from './debug/DebugPanel';
import { usePageVisibility } from './hooks/usePageVisibility';
import { useTitleNotice } from './hooks/useTitleNotice';
import { ArcheologyPage } from './pages/ArcheologyPage';
import { BagPage } from './pages/BagPage';
import { BountyPage } from './pages/BountyPage';
import { ColleaguesPage } from './pages/ColleaguesPage';
import { ConflictDialog } from './pages/ConflictDialog';
import { DexPage } from './pages/DexPage';
import { DetailPage } from './pages/DetailPage';
import { DispatchPage } from './pages/DispatchPage';
import { DutyPage } from './pages/DutyPage';
import { EvolutionDialog } from './pages/encounter/EvolutionDialog';
import { FloorPage } from './pages/FloorPage';
import { GymPage } from './pages/GymPage';
import { HomePage } from './pages/HomePage';
import { IncidentPage } from './pages/IncidentPage';
import { InboxPage } from './pages/InboxPage';
import { IterationPage } from './pages/IterationPage';
import { LoginPage } from './pages/LoginPage';
import { RefactorPage } from './pages/RefactorPage';
import { ReviewPage } from './pages/ReviewPage';
import { RosterPage } from './pages/RosterPage';
import { StressPage } from './pages/StressPage';
import { SupplyPage } from './pages/SupplyPage';
import { TeamPage } from './pages/TeamPage';
import { matchRoute, navigate, useHashRoute, type Route } from './router';
import styles from './App.module.css';

// 遭遇页和素材检查页才会用到 Phaser：动态 import，让 Phaser 不进首屏的 JS。
const EncounterPage = lazy(() =>
  import('./pages/EncounterPage').then((module) => ({ default: module.EncounterPage })),
);
const AssetsPage = lazy(() =>
  import('./pages/dev/AssetsPage').then((module) => ({ default: module.AssetsPage })),
);
// 战报回放也用到 Phaser（C3）
const ReplayPage = lazy(() =>
  import('./pages/ReplayPage').then((module) => ({ default: module.ReplayPage })),
);

/** 界面驱动的计时：每秒推进一次世界。 */
const TICK_MS = 1000;

/** 没登录只显示登录页；登录后进游戏（C2 3.5、3.8）。 */
export function App() {
  const user = useSession((s) => s.user);
  return user === null ? <LoginGate /> : <GameGate user={user} />;
}

/** 没登录：登录页，加老板键和 Toast。不启动计时和同步。 */
function LoginGate() {
  return (
    <ToastProvider>
      <BossKey />
      <LoginPage />
    </ToastProvider>
  );
}

/**
 * 登录后：开始同步（拉云端存档、按需上传、轮询）。存档读好之前不进游戏；
 * 页面切到后台时立刻补传。退出登录时这个组件卸载，同步引擎随之停止（不清本地存档）。
 */
function GameGate({ user }: { user: UserInfo }) {
  const ready = useSession((s) => s.ready);

  useEffect(() => {
    void syncEngine.start(user);
    return () => syncEngine.stop();
  }, [user]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        void syncEngine.flush();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  return (
    <ToastProvider>
      <ConflictDialog />
      {ready ? <GameRoot /> : <p className={styles.loading}>正在读取存档…</p>}
    </ToastProvider>
  );
}

/** 游戏本体：路由、每秒推进的计时、各种监听。 */
function GameRoot() {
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
    <>
      <SaveErrorWatcher />
      <UnlockWatcher />
      <GiftWatcher />
      <VisibilityWatcher />
      <TradeEvolutions />
      <BossKey />
      <Suspense fallback={<RouteLoading />}>{renderRoute(route)}</Suspense>
      {import.meta.env.DEV ? <DebugPanel /> : null}
    </>
  );
}

/**
 * 交换换到手的个体当场进化时的进化演出（C4，4.1、S27）：队列里的依次弹，关掉一个再弹下一个。
 * key 带上队列长度，连续两个一样的也会重新挂载。
 */
function TradeEvolutions() {
  const current = useEvolutionQueue((s) => s.items[0]);
  const total = useEvolutionQueue((s) => s.items.length);
  if (current === undefined) {
    return null;
  }
  return (
    <EvolutionDialog
      key={`${total}-${current.from}-${current.to}`}
      from={current.from}
      to={current.to}
      shiny={current.shiny}
      stage={current.stage}
      onClose={() => evolutionQueue.getState().shift()}
    />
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

/**
 * 新区域开放（07 E6）：有区域刚解锁时弹 Toast，弹过的从通知里去掉。
 * 日志已经在 game store 里写好了；放在 App 层，遭遇弹窗开着的时候也能弹。
 */
function UnlockWatcher() {
  const toast = useToast();
  const notice = useGame((s) => s.unlockedNotice);
  const dismiss = useGame((s) => s.dismissUnlockNotice);
  useEffect(() => {
    if (notice.length === 0) {
      return;
    }
    for (const id of notice) {
      const area = areas.find((item) => item.id === id);
      if (area !== undefined) {
        toast({ type: 'success', title: '新区域开放', text: area.name });
      }
    }
    dismiss(notice);
  }, [notice, dismiss, toast]);
  return null;
}

/**
 * 礼包（src/data/gift-config.ts）：存档读好、没有等着选的冲突时，把没收的礼包发了，每个弹一条提示。
 * 换成云端存档后如果那份还没收，会再发一次（礼包编号记在存档里，同一份存档只收一次）。
 */
function GiftWatcher() {
  const toast = useToast();
  const pending = useGame((s) => pendingGifts(s.save).length);
  const conflict = useSession((s) => s.conflict);
  const status = useSession((s) => s.status);
  useEffect(() => {
    if (pending === 0 || conflict !== null || status === 'outdated') {
      return;
    }
    for (const gift of gameStore.getState().receiveGifts()) {
      toast({
        type: 'success',
        title: `${gift.title}，送你一份礼包`,
        text: `${giftText(gift)}，已经放进背包。`,
      });
    }
  }, [pending, conflict, status, toast]);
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
 * 底层页面有九种：工作台（/）、楼层（/floor）、图鉴（/dex）、花名册（/roster）、道馆（/gym）、派遣（/dispatch）、线上事故（/incident）、版本迭代（/iteration）、值班室（/duty）。遭遇、精灵履历表是盖在底层上面的弹窗；
 * 队伍、同事、收件箱是工作台上的弹窗（U1 第 6 节）。底层的 AppShell 和页面在树里的位置、类型固定，
 * 打开或关闭弹窗时不会重新挂载，图鉴的筛选和滚动位置都保留。
 */
function renderRoute(route: Route | null) {
  if (route === null) {
    return null;
  }
  if (route.name === 'assets') {
    return <AssetsPage />;
  }
  return (
    <>
      <AppShell>{pageOf(baseOf(route))}</AppShell>
      {overlayOf(route)}
    </>
  );
}

/** 底层页面。 */
type BasePage =
  | 'home'
  | 'floor'
  | 'dex'
  | 'roster'
  | 'gym'
  | 'dispatch'
  | 'incident'
  | 'iteration'
  | 'duty'
  | 'refactor'
  | 'review'
  | 'stress'
  | 'bounty'
  | 'archeology';

/** 路由属于哪个底层页面：精灵履历表盖在图鉴上（从花名册打开的盖在花名册上），遭遇盖在楼层上，其余的弹窗都盖在工作台上。 */
function baseOf(route: Route): BasePage {
  switch (route.name) {
    case 'dex':
    case 'detail':
      return 'dex';
    case 'floor':
    case 'encounter':
      return 'floor';
    case 'roster':
    case 'roster-detail':
      return 'roster';
    case 'gym':
      return 'gym';
    case 'dispatch':
      return 'dispatch';
    case 'incident':
      return 'incident';
    case 'iteration':
      return 'iteration';
    case 'duty':
      return 'duty';
    case 'refactor':
      return 'refactor';
    case 'review':
      return 'review';
    case 'stress':
      return 'stress';
    case 'bounty':
      return 'bounty';
    case 'archeology':
      return 'archeology';
    default:
      return 'home';
  }
}

function pageOf(base: BasePage) {
  switch (base) {
    case 'home':
      return <HomePage />;
    case 'floor':
      return <FloorPage />;
    case 'dex':
      return <DexPage />;
    case 'roster':
      return <RosterPage />;
    case 'gym':
      return <GymPage />;
    case 'dispatch':
      return <DispatchPage />;
    case 'incident':
      return <IncidentPage />;
    case 'iteration':
      return <IterationPage />;
    case 'duty':
      return <DutyPage />;
    case 'refactor':
      return <RefactorPage />;
    case 'review':
      return <ReviewPage />;
    case 'stress':
      return <StressPage />;
    case 'bounty':
      return <BountyPage />;
    case 'archeology':
      return <ArcheologyPage />;
  }
}

/**
 * 工作台上的弹窗（队伍、同事、领用处、背包、收件箱）：宽弹窗，关掉回到工作台。
 * 弹窗里的页面不再有大标题，弹窗标题替代它。
 */
function HubDialog({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Modal open size="wide" title={title} onClose={() => navigate('/')}>
      {children}
    </Modal>
  );
}

/**
 * 盖在底层上面的弹窗；没有弹窗的路由返回空的 Fragment。
 * 每个分支都返回 Fragment、并且弹窗在同一个位置：从同事页挑战时，同事弹窗不会被卸载，
 * 回放弹窗叠在它上面，关掉回放后同事弹窗的状态还在（队伍、收件箱同理）。
 */
function overlayOf(route: Route) {
  switch (route.name) {
    case 'detail':
      return <DetailPage id={route.id} />;
    case 'roster-detail':
      return <DetailPage id={route.id} backTo="/roster" manage />;
    case 'encounter':
      // 单独一个 Suspense：Phaser 加载时只让弹窗位置空着，底层页面照常显示
      return (
        <Suspense fallback={null}>
          <EncounterPage location={route.location} />
        </Suspense>
      );
    case 'team':
      return (
        <>
          <HubDialog title="队伍">
            <TeamPage />
          </HubDialog>
        </>
      );
    case 'colleagues':
      return (
        <>
          <HubDialog title="同事">
            <ColleaguesPage />
          </HubDialog>
        </>
      );
    case 'challenge':
      // 从同事页挑战：同事弹窗还在下面，战报盖在上面；换了战报就整个换掉，画布和状态从头来
      return (
        <>
          <HubDialog title="同事">
            <ColleaguesPage />
          </HubDialog>
          <Suspense fallback={null}>
            <ReplayPage key={route.id} id={route.id} backTo="/colleagues" />
          </Suspense>
        </>
      );
    case 'supply':
      return (
        <>
          <HubDialog title="领用处">
            <SupplyPage />
          </HubDialog>
        </>
      );
    case 'bag':
      return (
        <>
          <HubDialog title="背包">
            <BagPage />
          </HubDialog>
        </>
      );
    case 'inbox':
      return (
        <>
          <HubDialog title="收件箱">
            <InboxPage />
          </HubDialog>
        </>
      );
    case 'battle':
      // 收件箱里看战报：收件箱弹窗还在下面，战报盖在上面（C3）
      return (
        <>
          <HubDialog title="收件箱">
            <InboxPage />
          </HubDialog>
          <Suspense fallback={null}>
            <ReplayPage key={route.id} id={route.id} backTo="/inbox" />
          </Suspense>
        </>
      );
    default:
      return <></>;
  }
}
