import { gymUsage } from '../../../core/gym';
import type { SaveV10 } from '../../../core/save';
import { gyms } from '../../../data/gyms';
import { GymBadge } from '../../components/GymBadge';
import { usageText } from '../../gym-view';
import { DeskBlock } from './DeskBlock';
import styles from './GymBlock.module.css';

export interface GymBlockProps {
  save: SaveV10;
  now: number;
  className?: string;
}

/**
 * 工作台的「道馆」（G16）：正文是今天、本周还能挑战几次，下面一排 5 枚小徽章（得到的按铜银金，没得到的灰色）。
 * 整块链接到道馆页。
 */
export function GymBlock({ save, now, className }: GymBlockProps) {
  return (
    <DeskBlock className={className} title="道馆" href="#/gym" hint="打开 →">
      <p className={styles.usage}>{usageText(gymUsage(save, now))}</p>
      <ul className={styles.medals}>
        {gyms.map((gym) => (
          <li key={gym.id}>
            <GymBadge gymId={gym.id} tier={save.gym.cleared[gym.id]} size="sm" />
          </li>
        ))}
      </ul>
    </DeskBlock>
  );
}
