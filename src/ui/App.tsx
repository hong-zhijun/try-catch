import { useEffect } from 'react';
import { gameStore } from '../state/game-store';
import { AppShell } from './layout/AppShell';
import { ToastProvider } from './components/toast/ToastProvider';
import { DebugPanel } from './debug/DebugPanel';
import { AssetsPage } from './pages/dev/AssetsPage';
import { DexPage } from './pages/DexPage';
import { EncounterPage } from './pages/EncounterPage';
import { FloorPage } from './pages/FloorPage';
import { matchRoute, navigate, useHashRoute, type Route } from './router';

/** 界面驱动的计时：每秒推进一次世界。 */
const TICK_MS = 1000;

export function App() {
  const route = matchRoute(useHashRoute());
  const unknown = route === null;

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
      {renderRoute(route)}
      {import.meta.env.DEV ? <DebugPanel /> : null}
    </ToastProvider>
  );
}

function renderRoute(route: Route | null) {
  if (route === null) {
    return null;
  }
  switch (route.name) {
    case 'floor':
      return (
        <AppShell active="floor">
          <FloorPage />
        </AppShell>
      );
    case 'dex':
      return (
        <AppShell active="dex">
          <DexPage />
        </AppShell>
      );
    case 'encounter':
      return (
        <AppShell active="floor">
          <EncounterPage location={route.location} />
        </AppShell>
      );
    case 'assets':
      return <AssetsPage />;
  }
}
