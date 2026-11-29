import { blockCount, bundleText, claimSupplies, daysToBonus, priceOf } from '../../core/supply';
import { catchBlockIcon, catchBlocks, type CatchBlockId } from '../../data/catch-blocks';
import { supplyConfig } from '../../data/supply-config';
import { useGame } from '../../state/game-store';
import { Button } from '../components/Button';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { countText } from './encounter/catch-block-view';
import { streakCells, streakText } from './supply/supply-view';
import styles from './SupplyPage.module.css';

/** 连续奖励的文字，例如「Throwable ×1」。 */
const BONUS_TEXT = bundleText(supplyConfig.streakBonus);

/**
 * 领用处（09 文档）：工作台上的弹窗。每日领用和连续进度、库存、用复用点兑换。
 * 归档在花名册和精灵履历表里（R23），这里只放一个去花名册的链接。
 */
export function SupplyPage() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const claim = useGame((s) => s.claimSupplies);
  const exchangeBlocks = useGame((s) => s.exchangeBlocks);
  const toast = useToast();

  // 现在领的话会得到什么（纯函数试算，不改存档）
  const preview = claimSupplies(save, now)?.report ?? null;
  const points = save.supplies.points;
  const streak = preview === null ? save.supplies.streak : preview.streak;

  const doClaim = () => {
    const report = claim();
    if (report === null) {
      return;
    }
    toast({
      type: 'success',
      title: '领到了',
      text:
        bundleText(report.gained) +
        (report.bonuses > 0 ? `（含连续第 ${report.streak} 天的奖励）` : ''),
    });
  };

  const doExchange = (id: CatchBlockId, name: string) => {
    try {
      exchangeBlocks(id, 1);
      toast({ type: 'success', title: `兑换了 1 个${name}` });
    } catch {
      toast({ type: 'error', title: '没有兑换成', text: '复用点不够。' });
    }
  };

  return (
    <section className={styles.page} aria-label="领用处">
      <h4 className={styles.cap}>每日领用</h4>
      <div className={styles.sheet}>
        <div className={styles.claimRow}>
          <div className={styles.claimText}>
            {preview === null ? (
              <p className={styles.done}>
                今天领过了，明天 {supplyConfig.dayStartHour}:00 以后再来
              </p>
            ) : (
              <p className={styles.ready}>
                可以领 <span className="num">{preview.days}</span> 天份：
                <span className="num">{bundleText(preview.gained)}</span>
              </p>
            )}
            <p className={styles.streak}>
              <span className={styles.cells} aria-hidden="true">
                {streakCells(streak).map((on, index) => (
                  <span key={index} className={cx(styles.cell, on && styles.on)}>
                    {on ? '☑' : '☐'}
                  </span>
                ))}
              </span>
              {preview === null
                ? streakText(streak, BONUS_TEXT)
                : preview.bonuses > 0
                  ? `领完是连续第 ${streak} 天，有连续奖励 ${BONUS_TEXT}`
                  : `领完是连续第 ${streak} 天，再来 ${daysToBonus(streak)} 天有 ${BONUS_TEXT}`}
            </p>
          </div>
          <Button variant="primary" disabled={preview === null} onClick={doClaim}>
            领用
          </Button>
        </div>
        <p className={styles.note}>
          每天一份：{bundleText(supplyConfig.daily)}。没来的日子最多补领{' '}
          {supplyConfig.maxBackfillDays} 天，补领也算连续。
        </p>
      </div>

      <h4 className={cx(styles.cap, styles.capGap)}>库存</h4>
      <div className={styles.stock}>
        {catchBlocks.map((block) => {
          const have = blockCount(save, block.id);
          return (
            <div key={block.id} className={cx(styles.stockCell, have <= 0 && styles.empty)}>
              <img className={styles.icon} src={catchBlockIcon(block.id)} alt="" />
              <span className={styles.short}>{block.short}</span>
              <span className={styles.count}>{have <= 0 ? '没货' : countText(have)}</span>
            </div>
          );
        })}
        <div className={cx(styles.stockCell, styles.points)}>
          <span className={styles.pointsNum}>{points}</span>
          <span className={styles.short}>复用点</span>
        </div>
      </div>

      <h4 className={cx(styles.cap, styles.capGap)}>兑换</h4>
      <ul className={styles.list}>
        {catchBlocks.map((block) => {
          const price = priceOf(block.id);
          if (price === null) {
            return null;
          }
          return (
            <li key={block.id} className={styles.row}>
              <img className={styles.rowIcon} src={catchBlockIcon(block.id)} alt="" />
              <span className={styles.rowName}>
                {block.name}
                <code className={styles.code}>{block.code}</code>
              </span>
              <span className={styles.price}>
                <span className="num">{price}</span> 复用点
              </span>
              <Button
                size="sm"
                disabled={points < price}
                title={points < price ? `还差 ${price - points} 复用点` : undefined}
                onClick={() => doExchange(block.id, block.name)}
              >
                兑换 1 个
              </Button>
            </li>
          );
        })}
      </ul>

      {/* 09 R23：归档在花名册里，这里只放一个去处 */}
      <p className={styles.toRoster}>
        复用点从归档重复的精灵得来，去 <a href="#/roster">花名册 →</a>
      </p>
    </section>
  );
}
