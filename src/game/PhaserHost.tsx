import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { theme, toPhaserColor } from '../ui/theme';
import { DemoScene, LOGICAL_HEIGHT, LOGICAL_WIDTH } from './scenes/DemoScene';
import styles from './PhaserHost.module.css';

/**
 * 在 React 里挂载 Phaser 画布。卸载时销毁游戏并移除画布。
 * 在 StrictMode 下会挂载、卸载、再挂载，每次都在 effect 里创建和销毁，所以不会留下两个画布。
 */
export function PhaserHost() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      backgroundColor: toPhaserColor(theme['--c-paper']),
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: LOGICAL_WIDTH,
        height: LOGICAL_HEIGHT,
      },
      audio: { noAudio: true },
      banner: false,
      scene: [DemoScene],
    });

    return () => {
      game.destroy(true);
      // Phaser 的 destroy 要等下一帧才真正执行，这里先同步移除画布，卸载后页面上立刻没有残留画布
      game.canvas?.remove();
    };
  }, []);

  return <div ref={hostRef} className={styles.host} />;
}
