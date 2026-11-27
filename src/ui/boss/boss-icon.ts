import { theme } from '../theme';

/** 中性的表格图标（内联 SVG，只用灰色网格），老板模式期间作为 favicon。 */
const BOSS_ICON = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" fill="${theme['--c-sheet']}"/>` +
    `<rect x="1.5" y="1.5" width="29" height="29" fill="none" stroke="${theme['--c-boss-grid-strong']}" stroke-width="2"/>` +
    `<rect x="1.5" y="1.5" width="29" height="7" fill="${theme['--c-boss-bar']}" stroke="${theme['--c-boss-grid-strong']}" stroke-width="2"/>` +
    `<path d="M1.5 11.5H30.5 M1.5 20.5H30.5 M11 8.5V30.5 M21 8.5V30.5" stroke="${theme['--c-boss-grid']}" stroke-width="1.5"/>` +
    `</svg>`,
)}`;

/** 换上表格图标，返回恢复原图标的函数。页面本来没有图标时，退出后回到浏览器默认图标。 */
export function installBossIcon(): () => void {
  const existing = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (existing !== null) {
    const previous = existing.getAttribute('href');
    existing.setAttribute('href', BOSS_ICON);
    return () => {
      if (previous === null) {
        existing.removeAttribute('href');
      } else {
        existing.setAttribute('href', previous);
      }
    };
  }

  const link = document.createElement('link');
  link.rel = 'icon';
  link.type = 'image/svg+xml';
  link.href = BOSS_ICON;
  document.head.appendChild(link);
  return () => link.remove();
}
