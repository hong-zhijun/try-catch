import { useEffect } from 'react';
import { ToastProvider } from './components/toast/ToastProvider';
import { AssetsPage } from './pages/dev/AssetsPage';
import { ASSETS_ROUTE, useHashRoute } from './router';

export function App() {
  const route = useHashRoute();

  // 访问其他路径时跳转到素材检查页
  useEffect(() => {
    if (route !== ASSETS_ROUTE) {
      window.location.hash = ASSETS_ROUTE;
    }
  }, [route]);

  return <ToastProvider>{route === ASSETS_ROUTE ? <AssetsPage /> : null}</ToastProvider>;
}
