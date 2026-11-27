import { useEffect, useRef } from 'react';
import { locations } from '../../data/locations';
import type { LocationId } from '../../data/types';
import { useGame } from '../../state/game-store';
import { useToast } from '../components/toast/useToast';
import { navigate } from '../router';
import styles from './EncounterPage.module.css';

export interface EncounterPageProps {
  location: LocationId;
}

/**
 * 遭遇画面的占位页：地点名、遭遇精灵编号，捕捉在 M2 开放。
 * 这里没有遭遇时跳回楼层并提示。
 */
export function EncounterPage({ location }: EncounterPageProps) {
  const encounter = useGame((s) => s.world.locations[location].encounter);
  const toast = useToast();
  const redirected = useRef(false);

  useEffect(() => {
    // 严格模式下 effect 会执行两次，用 ref 保证只提示和跳转一次
    if (encounter !== null || redirected.current) {
      return;
    }
    redirected.current = true;
    toast({ type: 'info', title: '这里已经没有动静了' });
    navigate('/');
  }, [encounter, toast]);

  if (encounter === null) {
    return null;
  }

  return (
    <section>
      <div className={styles.head}>
        <a className={styles.back} href="#/">
          ← 返回楼层
        </a>
        <span className="hand">{locations[location].name}</span>
      </div>
      <div className={styles.stage}>
        <p className={styles.code}>#{encounter.creatureId}</p>
        <p className="hand">捕捉将在 M2 开放</p>
      </div>
    </section>
  );
}
