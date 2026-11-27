import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { theme, toPhaserColor } from '../ui/theme';
import styles from './PhaserHost.module.css';

export interface PhaserHostProps {
  /** 要跑的场景类。 */
  scene: typeof Phaser.Scene;
  /** 传给场景 init(data) 的数据。 */
  data?: object;
  /** 场景 create 完成后回调，用来拿场景实例调方法。 */
  onReady?: (scene: Phaser.Scene) => void;
  /** 逻辑尺寸，默认 640×360。 */
  width?: number;
  height?: number;
}

/** 场景在 SceneManager 里的键。每个 PhaserHost 只挂一个场景。 */
const SCENE_KEY = 'host';

/**
 * 在 React 里挂载 Phaser 画布。卸载时销毁游戏并移除画布。
 * 在 StrictMode 下会挂载、卸载、再挂载，每次都在 effect 里创建和销毁，所以不会留下两个画布。
 */
export function PhaserHost({
  scene,
  data,
  onReady,
  width = 640,
  height = 360,
}: PhaserHostProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  // data 和 onReady 只在挂载时读一次，之后的变化不重建游戏
  const dataRef = useRef<object | undefined>(data);
  const onReadyRef = useRef<PhaserHostProps['onReady']>(onReady);

  useEffect(() => {
    dataRef.current = data;
    onReadyRef.current = onReady;
  });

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
        width,
        height,
      },
      audio: { noAudio: true },
      banner: false,
      scene: [],
    });

    /** 场景 create 完成后把实例交给调用方。 */
    const waitForCreate = (instance: Phaser.Scene): void => {
      if (instance.sys.settings.status >= Phaser.Scenes.RUNNING) {
        onReadyRef.current?.(instance);
      } else {
        instance.events.once(Phaser.Scenes.Events.CREATE, () => onReadyRef.current?.(instance));
      }
    };

    // 场景在启动之后手动加入，这样数据能传给 init(data)（启动前加入的话 Phaser 会丢数据）
    const startScene = (): void => {
      const instance = game.scene.add(SCENE_KEY, scene, true, dataRef.current ?? {});
      if (instance) {
        waitForCreate(instance);
      }
    };

    if (game.scene.isBooted) {
      startScene();
    } else {
      game.events.once(Phaser.Core.Events.READY, startScene);
    }

    return () => {
      game.events.off(Phaser.Core.Events.READY, startScene);
      game.destroy(true);
      // Phaser 的 destroy 要等下一帧才真正执行，这里先同步移除画布，卸载后页面上立刻没有残留画布
      game.canvas?.remove();
    };
  }, [scene, width, height]);

  return <div ref={hostRef} className={styles.host} />;
}
