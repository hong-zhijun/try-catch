import type { KeyboardEvent } from 'react';
import type { CreatureDef } from '@/data/types';
import { cx } from '../cx';
import { CreatureArt } from './CreatureArt';
import { FamilyLabel } from './FamilyLabel';
import { RarityStamp } from './RarityStamp';
import { SecretStamp } from './SecretStamp';
import { Seal } from './Seal';
import styles from './FileCard.module.css';

export type FileStatus = 'caught' | 'seen' | 'unseen';

export interface FileCardProps {
  creature: CreatureDef;
  /** caught 已抓到，seen 遇到未抓（剪影），unseen 未遇到。 */
  status: FileStatus;
  shiny?: boolean;
  onClick?: () => void;
}

/** 图鉴档案卡：牛皮纸档案袋、编号标签、信纸横线白卡。 */
export function FileCard({ creature, status, shiny = false, onClick }: FileCardProps) {
  // 空指针抓到之前显示为 null，不显示名称和稀有度。
  // TODO(规则待定): 「遇到未抓」的空指针是否也显示为 null，文档只写了「抓到之前」，这里按是处理。
  const hidden = creature.special === 'null-pointer' && status !== 'caught';
  const layout = hidden ? 'null' : status === 'unseen' ? 'unseen' : 'normal';
  const fatal = layout === 'normal' && creature.rarity === 'fatal';
  const interactive = onClick !== undefined;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick();
    }
  };

  const shinyMark = shiny && layout === 'normal' && status === 'caught';

  return (
    <div
      className={cx(
        styles.file,
        layout === 'unseen' && styles.unseen,
        layout === 'null' && styles.null,
        fatal && styles.fatal,
      )}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={interactive ? onKeyDown : undefined}
    >
      <div className={styles.tab}>
        #{creature.id}
        {shinyMark && <span className={styles.shinyMark}>✦</span>}
      </div>
      <div className={styles.sheet}>
        <div className={styles.card}>
          {layout === 'null' && (
            <>
              <div className={styles.art}>null</div>
              <div className={cx(styles.nm, 'num')}>null</div>
              <div className={styles.meta}>
                <span className="hand">查无此人</span>
                <RarityStamp rarity="debug" text="undefined" />
              </div>
            </>
          )}

          {layout === 'unseen' && (
            <>
              <div className={styles.q}>？</div>
              <div className={styles.void}>未建档</div>
            </>
          )}

          {layout === 'normal' && (
            <>
              {status === 'seen' && <div className={styles.note}>照片待补</div>}
              {status === 'caught' && <Seal className={styles.seal} />}
              {creature.rarity === 'error' && (
                <SecretStamp level="error" className={styles.secret} />
              )}
              {creature.rarity === 'fatal' && (
                <SecretStamp level="fatal" className={styles.secret} />
              )}
              <div className={styles.art}>
                <CreatureArt
                  id={creature.id}
                  size={creature.size}
                  state={status === 'seen' ? 'silhouette' : 'normal'}
                  shiny={shiny && status === 'caught'}
                />
              </div>
              <div className={styles.nm}>{creature.name}</div>
              <div className={styles.meta}>
                <FamilyLabel family={creature.family} />
                <RarityStamp rarity={creature.rarity} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
