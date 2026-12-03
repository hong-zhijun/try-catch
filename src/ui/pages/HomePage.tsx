import { useEffect } from 'react';
import { ltsCollected } from '../../core/dex';
import { creatures } from '../../data/creatures';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { CoopBanner } from './floor/CoopBanner';
import { ArcheologyBlock } from './home/ArcheologyBlock';
import { BagBlock } from './home/BagBlock';
import { BountyBlock } from './home/BountyBlock';
import { DeskBlock } from './home/DeskBlock';
import { DispatchBlock } from './home/DispatchBlock';
import { DutyBlock } from './home/DutyBlock';
import { DexBlock } from './home/DexBlock';
import { FloorBlock } from './home/FloorBlock';
import { GymBlock } from './home/GymBlock';
import { IncidentBlock } from './home/IncidentBlock';
import { InboxBlock } from './home/InboxBlock';
import { IterationBanner } from './home/IterationBanner';
import { RefactorBlock } from './home/RefactorBlock';
import { ReviewBlock } from './home/ReviewBlock';
import { RosterBlock } from './home/RosterBlock';
import { StressBlock } from './home/StressBlock';
import { SupplyBlock } from './home/SupplyBlock';
import { TeamBlock } from './home/TeamBlock';
import { encounterCountByArea } from './home/summary';
import styles from './HomePage.module.css';

/**
 * 工作台（U1 3）：登录后的首页，各功能是这里的区块。
 * 电脑端两列：左边楼层巡查（跨七行），右边线上事故、图鉴、出战名单、花名册、道馆、派遣、值班，最下面一行领用处、背包、同事、收件箱各占四分之一；
 * 手机端单列：迭代横条、协作求助、线上事故、楼层巡查、领用处、背包、道馆（G16）、派遣（W33）、值班（v0.5）、收件箱、图鉴、出战名单、花名册、同事。
 * 协作求助横条放在最上面（楼层页也保留一份）；迭代横条（v0.4）在它下面，占满一行。工作台可见时，遭遇算已看（同楼层页）。
 */
export function HomePage() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const markEncountersViewed = useGame((s) => s.markEncountersViewed);
  const broadcasts = useSession((s) => s.broadcasts);
  const unread = useSession((s) => s.unreadBattles);
  const pendingTrades = useSession((s) => s.pendingTrades);
  const locked = useSession((s) => s.locked);
  const incident = useSession((s) => s.incident);

  // 工作台显示了每个区域的遭遇数，算已看；切到后台时不记（同楼层页）
  useEffect(() => {
    if (!document.hidden) {
      markEncountersViewed();
    }
  });

  const caughtCount = save.dex.caught.length;
  const encounters = encounterCountByArea(save.world, caughtCount);
  // 出战队伍按出场顺序取出个体；找不到的当作空位
  const members = save.team.map((uid) => save.collection.find((item) => item.uid === uid));

  return (
    <div className={styles.home}>
      <div className={styles.coop}>
        <CoopBanner />
      </div>
      <div className={styles.iteration}>
        <IterationBanner />
      </div>
      <FloorBlock
        className={styles.floor}
        caughtCount={caughtCount}
        encounters={encounters}
        broadcasts={broadcasts}
        log={save.log}
      />
      <IncidentBlock className={styles.incident} incident={incident} />
      <DexBlock
        className={styles.dex}
        caught={caughtCount}
        lts={ltsCollected(save)}
        total={creatures.length}
      />
      <TeamBlock className={styles.team} members={members} defenseCount={save.defense.length} />
      <RosterBlock className={styles.roster} save={save} locked={locked} />
      <GymBlock className={styles.gym} save={save} now={now} />
      <DispatchBlock className={styles.dispatch} save={save} now={now} />
      <DutyBlock className={styles.duty} />
      <StressBlock className={styles.stress} />
      <div className={styles.modes}>
        <BountyBlock className={styles.bounty} save={save} now={now} />
        <ReviewBlock className={styles.review} />
        <ArcheologyBlock className={styles.archeology} save={save} now={now} />
        <RefactorBlock className={styles.refactor} save={save} now={now} />
      </div>
      <div className={styles.pair}>
        <SupplyBlock className={styles.supply} save={save} now={now} />
        <BagBlock className={styles.bag} save={save} />
        <DeskBlock className={styles.colleagues} title="同事" href="#/colleagues" hint="打开 →">
          <p className={styles.note}>挑战同事 · 交换精灵 · 本周排行</p>
        </DeskBlock>
        <InboxBlock className={styles.inbox} unread={unread} pendingTrades={pendingTrades} />
      </div>
    </div>
  );
}
