import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { createWorld, forceSpawn, type WorldState } from '../../../core/world';
import { ToastContext } from '../../components/toast/toast-context';
import { AreaTabs } from './AreaTabs';
import styles from './AreaTabs.module.css';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

function renderTabs(world: WorldState, caughtCount: number): string {
  return renderToStaticMarkup(
    <ToastContext.Provider value={() => {}}>
      <AreaTabs world={world} caughtCount={caughtCount} current="floor-3" />
    </ToastContext.Provider>,
  );
}

describe('AreaTabs 的遭遇红点', () => {
  it('未开放的区域有遭遇也不显示红点（调试面板能在未开放的地点强刷）', () => {
    // IDE 内部要 5 种才开放，这里只有 0 种，编辑区却强行刷出了一只精灵
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    expect(renderTabs(world, 0)).not.toContain(styles.dot);
  });

  it('已开放的区域有遭遇时显示红点', () => {
    const world = forceSpawn(createWorld(NOW), 'editor', '001', NOW, createRng(1)).world;
    expect(renderTabs(world, 5)).toContain(styles.dot);
  });

  it('3F 研发部已开放，它的遭遇照常显示红点', () => {
    const world = forceSpawn(createWorld(NOW), 'workspace', '001', NOW, createRng(1)).world;
    expect(renderTabs(world, 0)).toContain(styles.dot);
  });
});
