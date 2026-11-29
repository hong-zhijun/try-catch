import { useSyncExternalStore } from 'react';

/** 手机布局的断点，和 CSS 里的 768px 一致（样式规则在各自的 CSS 里）。 */
const NARROW_QUERY = '(max-width: 768px)';

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(NARROW_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function readNarrow(): boolean {
  return window.matchMedia(NARROW_QUERY).matches;
}

/**
 * 当前是不是手机宽度（≤768px）。只给需要按宽度决定数据顺序的地方用（电梯面板的排序），
 * 布局本身仍然由 CSS 的断点处理。服务端渲染（测试里的 renderToStaticMarkup）按电脑处理。
 */
export function useNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, readNarrow, () => false);
}
