import type { BlockPiece, CaptureKit } from '../kit';

/** 一个点。 */
export interface Point {
  x: number;
  y: number;
}

/** 出手的起点和终点。 */
export interface FlightPath {
  from: Point;
  to: Point;
}

/**
 * 一种捕获块的演出（U3 B3）：共用骨架（show.ts）在各段调用这些钩子，时长由 plan.ts 给。
 * 钩子只管捕获块自己和它的零件；精灵的缩小、弹回、公章、红字由骨架负责。
 */
export interface BlockStyle {
  /** 抓到时公章的大小（纸板最寒酸，用小号）。 */
  readonly sealScale: number;
  /** 出手：块已经建好（两半合着），从 path.from 飞到 path.to。 */
  throwIn(kit: CaptureKit, piece: BlockPiece, path: FlightPath, ms: number): Promise<void>;
  /** 合上：两半从张开的位置合拢，加上这个块的料（折纸、啵、拧螺丝、上锁、闪光）。 */
  close(kit: CaptureKit, piece: BlockPiece, ms: number): Promise<void>;
  /** 晃一下（第 index 次，从 0 数）。 */
  wobble(kit: CaptureKit, piece: BlockPiece, index: number, ms: number): Promise<void>;
  /** 抓到：公章之前这个块自己的那一下。 */
  celebrate(kit: CaptureKit, piece: BlockPiece, ms: number): Promise<void>;
  /** 挣脱 / 接不住：块怎么坏掉（同时精灵弹回来、红字，由骨架负责）。 */
  breakOut(kit: CaptureKit, piece: BlockPiece, ms: number): Promise<void>;
}
