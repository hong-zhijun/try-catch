import { useState } from 'react';
import { creatures } from '@/data/creatures';
import { families } from '@/data/families';
import { locations } from '@/data/locations';
import { rarities } from '@/data/rarities';
import type { CreatureDef } from '@/data/types';
import { PhaserHost } from '@/game/PhaserHost';
import { DemoScene } from '@/game/scenes/DemoScene';
import { Button } from '@/ui/components/Button';
import { Check } from '@/ui/components/Check';
import { FamilyLabel } from '@/ui/components/FamilyLabel';
import { FileCard } from '@/ui/components/FileCard';
import { Modal } from '@/ui/components/Modal';
import { RarityStamp } from '@/ui/components/RarityStamp';
import { SecretStamp } from '@/ui/components/SecretStamp';
import { Seal } from '@/ui/components/Seal';
import { useToast } from '@/ui/components/toast/useToast';
import { cx } from '@/ui/cx';
import styles from './AssetsPage.module.css';

/** 素材检查页用来展示各种卡片状态的示例编号。只为检查界面，不是游戏逻辑。 */
const STATE_SAMPLES = {
  seen: '027', // 照片待补
  unseen: '003', // 未建档
  nullPointer: '010', // 空指针，抓到之前
  shiny: '026', // 闪光
} as const;

const PAPER_SWATCHES = [
  { name: 'pen', cssVar: '--c-pen' },
  { name: 'seal', cssVar: '--c-seal' },
  { name: 'manila', cssVar: '--c-manila' },
  { name: 'marker', cssVar: '--c-marker' },
  { name: 'paper', cssVar: '--c-paper' },
  { name: 'ink', cssVar: '--c-ink' },
];

const FAMILY_SWATCHES = [
  { name: 'bug', cssVar: '--c-bug' },
  { name: 'stack', cssVar: '--c-stack' },
  { name: 'office', cssVar: '--c-office' },
  { name: 'life', cssVar: '--c-life' },
  { name: 'mystic', cssVar: '--c-mystic' },
];

const SORTED_RARITIES = Object.values(rarities).sort((a, b) => a.order - b.order);

const BACKGROUNDS = Object.values(locations).flatMap((loc) =>
  loc.nightBackground ? [loc.background, loc.nightBackground] : [loc.background],
);

function creatureById(id: string): CreatureDef {
  const found = creatures.find((c) => c.id === id);
  if (!found) {
    throw new Error(`素材检查页找不到精灵 ${id}`);
  }
  return found;
}

function Swatch({ name, cssVar }: { name: string; cssVar: string }) {
  return (
    <div className={styles.sw}>
      <i style={{ background: `var(${cssVar})` }} />
      {name}
    </div>
  );
}

/** 开发用的素材检查页：逐个检查公共组件、弹出层、全部档案卡、背景图和 Phaser 画布。 */
export function AssetsPage() {
  const toast = useToast();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [phaserOn, setPhaserOn] = useState(true);
  const [filters, setFilters] = useState({ bug: true, office: false, chain: true });

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <span className={styles.cap}>TRY CATCH · 素材检查（开发页）</span>
      </header>

      {/* 样张 0：样式变量与基础组件 */}
      <div className={styles.sl}>样张 0 · 样式变量与基础组件</div>
      <div className={styles.grid2}>
        <div className={cx(styles.panel, styles.typeSpec)}>
          <div>
            <span>--font-title</span>
            <span className={styles.sampleTitle}>宋体 · 标题与按钮</span>
          </div>
          <div>
            <span>--font-body</span>
            <span>仿宋 · 正文，公文用字</span>
          </div>
          <div>
            <span>--font-hand</span>
            <span className={styles.sampleHand}>楷体 · 手写批注、倒计时</span>
          </div>
          <div>
            <span>--font-num</span>
            <span className={styles.sampleNum}>Courier · #001 v1.8 06:32</span>
          </div>
        </div>
        <div className={styles.panel}>
          <div className={styles.row}>
            {PAPER_SWATCHES.map((s) => (
              <Swatch key={s.name} name={s.name} cssVar={s.cssVar} />
            ))}
          </div>
          <div className={cx(styles.row, styles.mt12)}>
            {FAMILY_SWATCHES.map((s) => (
              <Swatch key={s.name} name={s.name} cssVar={s.cssVar} />
            ))}
          </div>
        </div>
      </div>

      <div className={cx(styles.panel, styles.mt20)}>
        <div className={styles.row}>
          <Button variant="primary">捕捉</Button>
          <Button>离开</Button>
          <Button size="sm">小按钮</Button>
          <Button disabled>不可用</Button>
        </div>
        <div className={cx(styles.row, styles.mt16)}>
          {Object.values(families).map((f) => (
            <FamilyLabel key={f.id} family={f.id} />
          ))}
        </div>
        <div className={cx(styles.row, styles.mt16)}>
          {SORTED_RARITIES.map((r) => (
            <RarityStamp key={r.id} rarity={r.id} />
          ))}
          <SecretStamp level="error" />
          <SecretStamp level="fatal" />
          <Seal />
        </div>
        <div className={cx(styles.row, styles.mt16)}>
          <Check checked={filters.bug} onChange={(v) => setFilters((f) => ({ ...f, bug: v }))}>
            Bug 系
          </Check>
          <Check
            checked={filters.office}
            onChange={(v) => setFilters((f) => ({ ...f, office: v }))}
          >
            办公物件系
          </Check>
          <Check checked={filters.chain} onChange={(v) => setFilters((f) => ({ ...f, chain: v }))}>
            按进化链分组
          </Check>
        </div>
      </div>

      {/* 样张 0.1 / 0.2：轻提示和弹出层 */}
      <div className={styles.sl}>样张 0.1 · 轻提示（Toast）：便签条，3 秒后自动收起</div>
      <div className={styles.row}>
        <Button
          size="sm"
          onClick={() =>
            toast({ type: 'info', title: '工位区有动静', text: '还剩 48 分钟，去看看吧。' })
          }
        >
          信息
        </Button>
        <Button
          size="sm"
          onClick={() =>
            toast({ type: 'success', title: 'caught: 缺陷甲', text: '已归档到图鉴 #002。' })
          }
        >
          成功
        </Button>
        <Button
          size="sm"
          onClick={() =>
            toast({ type: 'warn', title: '滴答姆在变大', text: '再放 10 分钟会变成溢出姆。' })
          }
        >
          警告
        </Button>
        <Button
          size="sm"
          onClick={() =>
            toast({ type: 'error', title: '存档写入失败', text: '浏览器存储已满，清理后重试。' })
          }
        >
          错误
        </Button>
      </div>

      <div className={styles.sl}>样张 0.2 · 弹出层：普通 = 夹着回形针的纸；公告 = 红头文件</div>
      <div className={styles.row}>
        <Button size="sm" onClick={() => setSheetOpen(true)}>
          打开普通弹出层
        </Button>
        <Button size="sm" onClick={() => setNoticeOpen(true)}>
          打开红头文件
        </Button>
      </div>

      <Modal
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="放走这只缺陷甲？"
        footer={
          <>
            <Button onClick={() => setSheetOpen(false)}>再想想</Button>
            <Button variant="primary" onClick={() => setSheetOpen(false)}>
              放走
            </Button>
          </>
        }
      >
        <p>放走后这次遭遇就结束了，工位区会重新开始刷新倒计时。</p>
      </Modal>

      <Modal
        open={noticeOpen}
        onClose={() => setNoticeOpen(false)}
        variant="notice"
        title="关于重置存档的通知"
        docNo="捕字〔2026〕1 号"
        signer="捕获登记处"
        date="2026 年 11 月 26 日"
        footer={
          <>
            <Button onClick={() => setNoticeOpen(false)}>取消</Button>
            <Button variant="primary" onClick={() => setNoticeOpen(false)}>
              重置存档
            </Button>
          </>
        }
      >
        <p>重置后，图鉴、已捕获的全部精灵和捕获记录都会被清空，无法恢复。</p>
        <p>确认重置的，请点击「重置存档」。</p>
      </Modal>

      {/* 精灵档案：全部已捕获（张数读 creatures.length），另加四张状态检查 */}
      <div className={styles.sl}>精灵档案 · {creatures.length} 只，全部为已捕获</div>
      <div className={styles.files}>
        {creatures.map((c) => (
          <FileCard key={c.id} creature={c} status="caught" />
        ))}
      </div>
      <div className={styles.sn}>
        以下四张检查其他状态：照片待补（剪影）· 未建档 · 空指针未抓到（null）· 闪光（✦，色相换色）
      </div>
      <div className={styles.files}>
        <FileCard creature={creatureById(STATE_SAMPLES.seen)} status="seen" />
        <FileCard creature={creatureById(STATE_SAMPLES.unseen)} status="unseen" />
        <FileCard creature={creatureById(STATE_SAMPLES.nullPointer)} status="unseen" />
        <FileCard creature={creatureById(STATE_SAMPLES.shiny)} status="caught" shiny />
      </div>

      {/* 背景 */}
      <div className={styles.sl}>背景 · 占位图（{BACKGROUNDS.length} 张）</div>
      <div className={styles.thumbs}>
        {BACKGROUNDS.map((name) => (
          <figure key={name} className={styles.thumb}>
            <img src={`/assets/bg/${name}.webp`} alt={`背景 ${name}`} />
            <figcaption className="num">{name}</figcaption>
          </figure>
        ))}
      </div>

      {/* Phaser 测试区 */}
      <div className={styles.sl}>Phaser 测试区</div>
      <div className={styles.phaserBar}>
        <Button size="sm" onClick={() => setPhaserOn((on) => !on)}>
          {phaserOn ? '卸载 Phaser 画布' : '挂载 Phaser 画布'}
        </Button>
        <span className="muted">{phaserOn ? '当前：已挂载' : '当前：已卸载'}</span>
      </div>
      {phaserOn ? <PhaserHost scene={DemoScene} /> : <div className={styles.phaserOff}>Phaser 画布已卸载</div>}
    </main>
  );
}
