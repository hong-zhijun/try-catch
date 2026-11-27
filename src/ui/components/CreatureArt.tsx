import { useState } from 'react';
import { sizeScale } from '@/data/sizes';
import type { SizeId } from '@/data/types';
import { cx } from '../cx';
import styles from './CreatureArt.module.css';

export interface CreatureArtProps {
  /** 精灵编号，例如 '001'。 */
  id: string;
  size: SizeId;
  state: 'normal' | 'silhouette';
  shiny?: boolean;
  /** 默认按体型缩放（遭遇画面、履历表照片格）；false 时撑满外层，图鉴卡片用，所有精灵一样大。 */
  scaleBySize?: boolean;
}

/** 精灵立绘：默认按体型缩放，支持剪影和闪光，缺图时显示红色「缺图 {编号}」。 */
export function CreatureArt({
  id,
  size,
  state,
  shiny = false,
  scaleBySize = true,
}: CreatureArtProps) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const scale = scaleBySize ? sizeScale[size] : 1;
  const widthStyle = { width: `${scale * 100}%` };

  if (failedId === id) {
    return (
      <div className={styles.missing} style={widthStyle} role="img" aria-label={`缺图 ${id}`}>
        缺图 {id}
      </div>
    );
  }

  return (
    <img
      className={cx(styles.art, state === 'silhouette' && styles.sil, shiny && styles.shiny)}
      style={widthStyle}
      src={`/assets/creatures/${id}.webp`}
      alt={`精灵 ${id}`}
      draggable={false}
      onError={() => setFailedId(id)}
    />
  );
}
