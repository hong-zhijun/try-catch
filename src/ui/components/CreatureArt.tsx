import { useState, type CSSProperties } from 'react';
import { sizeScale } from '@/data/sizes';
import type { SizeId, StageId } from '@/data/types';
import { findCreature } from '../../core/spawn';
import { cx } from '../cx';
import { artCandidates, headOf } from '../stage-art';
import { familyColor } from '../theme';
import styles from './CreatureArt.module.css';

/** 「施工中」锥桶（B5，03 文档 4.5）。 */
const CONE_SRC = '/assets/acc/cone.webp';

/** 各阶段的特效类（lts 只有光环，不加 filter）。 */
const stageClass: Partial<Record<StageId, string>> = {
  alpha: styles.alpha,
  rc: styles.rc,
  stable: styles.stable,
};

export interface CreatureArtProps {
  /** 精灵编号，例如 '001'。 */
  id: string;
  size: SizeId;
  state: 'normal' | 'silhouette';
  shiny?: boolean;
  /** 默认按体型缩放（遭遇画面、履历表照片格）；false 时撑满外层，图鉴卡片用，所有精灵一样大。 */
  scaleBySize?: boolean;
  /**
   * 发布阶段（B5）：按阶段挑立绘，并加上阶段特效（剪影不加）。不传就是基础立绘、没有特效，
   * 图鉴卡片和野生精灵不传。
   */
  stage?: StageId;
}

/**
 * 精灵立绘：默认按体型缩放，支持剪影、闪光和发布阶段（B5），缺图时显示红色「缺图 {编号}」。
 * 立绘文件按 artCandidates 依次尝试，加载失败换下一张，全部失败才显示缺图。
 */
export function CreatureArt({
  id,
  size,
  state,
  shiny = false,
  scaleBySize = true,
  stage,
}: CreatureArtProps) {
  /** 加载失败的图片地址。 */
  const [failed, setFailed] = useState<string[]>([]);
  const scale = scaleBySize ? sizeScale[size] : 1;
  const widthStyle = { width: `${scale * 100}%` };
  // 没有阶段的（图鉴卡片、野生精灵）按基础立绘；alpha 的候选也只有基础立绘
  const candidates = artCandidates(id, stage ?? 'alpha');
  const src = candidates.find((url) => !failed.includes(url));

  if (src === undefined) {
    return (
      <div className={styles.missing} style={widthStyle} role="img" aria-label={`缺图 ${id}`}>
        缺图 {id}
      </div>
    );
  }

  const staged = stage !== undefined && state === 'normal';
  const artStyle =
    staged && stage === 'stable'
      ? ({ '--fam': familyColor[findCreature(id).family] } as CSSProperties)
      : undefined;
  const head = staged && stage === 'alpha' ? headOf(findCreature(id)) : null;

  return (
    <div className={styles.frame} style={widthStyle}>
      {staged && stage === 'lts' && <span className={styles.halo} aria-hidden="true" />}
      <img
        className={cx(
          styles.art,
          state === 'silhouette' && styles.sil,
          shiny && styles.shiny,
          staged && stage !== undefined && stageClass[stage],
        )}
        style={artStyle}
        src={src}
        alt={`精灵 ${id}`}
        draggable={false}
        loading="lazy"
        onError={() => setFailed((prev) => [...prev, src])}
      />
      {head !== null && (
        <img
          className={styles.cone}
          style={{ left: `${head.x * 100}%`, top: `${head.y * 100}%` }}
          src={CONE_SRC}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      )}
    </div>
  );
}
