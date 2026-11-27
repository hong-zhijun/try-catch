import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { usePaused } from '../ui/pause';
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
  const gameRef = useRef<Phaser.Game | null>(null);
  const paused = usePaused();
  // data、onReady 和暂停状态只在挂载或变化时读取，之后的变化不重建游戏
  const dataRef = useRef<object | undefined>(data);
  const onReadyRef = useRef<PhaserHostProps['onReady']>(onReady);
  const pausedRef = useRef(paused);

  useEffect(() => {
    dataRef.current = data;
    onReadyRef.current = onReady;
    pausedRef.current = paused;
  });

  // 暂停总线：暂停时让 Phaser 的主循环睡下，恢复时唤醒。
  // 还没启动的情况（刚创建、正在 boot）等第一帧再睡，免得 sleep() 打在启动之前。
  useEffect(() => {
    const game = gameRef.current;
    if (game === null) {
      return;
    }
    if (!paused) {
      if (game.isRunning) {
        game.loop.wake();
      }
      return;
    }
    if (game.loop.running) {
      game.loop.sleep();
      return;
    }
    const sleep = (): void => {
      if (pausedRef.current) {
        game.loop.sleep();
      }
    };
    game.events.once(Phaser.Core.Events.PRE_STEP, sleep);
  }, [paused]);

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
    gameRef.current = game;

    // 挂载时就已经暂停（例如在后台标签页里直接打开遭遇页）：等主循环跑起第一帧再睡
    const sleepBeforeFirstFrame = (): void => {
      if (pausedRef.current) {
        game.loop.sleep();
      }
    };
    game.events.once(Phaser.Core.Events.PRE_STEP, sleepBeforeFirstFrame);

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
      game.events.off(Phaser.Core.Events.PRE_STEP, sleepBeforeFirstFrame);
      game.destroy(true);
      // Phaser 的 destroy 要等下一帧才真正执行，这里先同步移除画布，卸载后页面上立刻没有残留画布
      game.canvas?.remove();
      gameRef.current = null;
    };
  }, [scene, width, height]);

  return <div ref={hostRef} className={styles.host} />;
}
