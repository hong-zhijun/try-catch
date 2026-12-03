import { versionOf } from '../../../core/individual';
import { archeologyConfig } from '../../../data/archeology-config';
import { battleConfig } from '../../../data/battle-config';
import { bountyConfig } from '../../../data/bounty-config';
import { catchBlocks } from '../../../data/catch-blocks';
import { creatures } from '../../../data/creatures';
import { families } from '../../../data/families';
import { dutyConfig } from '../../../data/duty-config';
import { incidentConfig } from '../../../data/incident-config';
import { iterationConfig } from '../../../data/iteration-config';
import { refactorConfig } from '../../../data/refactor-config';
import { reviewConfig } from '../../../data/review-config';
import { stressConfig } from '../../../data/stress-config';
import {
  gymConfig,
  gyms,
  tierName,
  badgeName,
  type GymClear,
  type GymTier,
} from '../../../data/gyms';
import { rarities } from '../../../data/rarities';
import { skills } from '../../../data/skills';
import { spawnConfig } from '../../../data/spawn-config';
import { stageConfig } from '../../../data/stage-config';
import { supplyConfig } from '../../../data/supply-config';
import { editors, indentLabels, scheduleLabels, traitConfig } from '../../../data/traits';
import type { FamilyId, RarityId } from '../../../data/types';
import { cx } from '../../cx';
import { Button } from '../../components/Button';
import { ExpBar } from '../../components/ExpBar';
import { FamilyLabel } from '../../components/FamilyLabel';
import { FileCard, type FileStatus } from '../../components/FileCard';
import { GymBadge } from '../../components/GymBadge';
import { Modal } from '../../components/Modal';
import { NewDot } from '../../components/NewDot';
import { RarityStamp } from '../../components/RarityStamp';
import { StageStamp } from '../../components/StageStamp';
import styles from './GuideDialog.module.css';

export interface GuideDialogProps {
  open: boolean;
  onClose: () => void;
  /** 底部「更新日志」：手机顶栏放不下更新日志按钮，从这里进。不给就不显示。 */
  onOpenChangelog?: () => void;
  /** 有没看过的更新：底部「更新日志」按钮上亮红点。 */
  changelogNew?: boolean;
}

/** 克制链：从续命系开始，顺着「克制谁」走一圈回到起点（01 文档 3.3）。 */
function counterChain(): FamilyId[] {
  const start: FamilyId = 'life';
  const chain: FamilyId[] = [start];
  const beats: Record<FamilyId, FamilyId> = battleConfig.strongAgainst;
  let next = beats[start];
  while (next !== start && chain.length <= Object.keys(families).length) {
    chain.push(next);
    next = beats[next];
  }
  chain.push(start);
  return chain;
}

const RARITY_ORDER = (Object.keys(rarities) as RarityId[]).sort(
  (a, b) => rarities[a].order - rarities[b].order,
);
const WEIGHT_TOTAL = RARITY_ORDER.reduce((sum, id) => sum + spawnConfig.rarityWeights[id], 0);

/** 稀有度对应的最低一级捕获块（捕获块等级 = 稀有度序号，07 E20）。 */
function blockFor(rarity: RarityId) {
  return catchBlocks.find((block) => block.tier === rarities[rarity].order);
}

/** 图鉴示例：配置里前三只野生精灵，分别当作已抓到、遇到没抓、没遇到。 */
const DEX_SAMPLES: { status: FileStatus; label: string }[] = [
  { status: 'caught', label: '抓到了：彩色立绘' },
  { status: 'seen', label: '遇到没抓：剪影' },
  { status: 'unseen', label: '没遇到：问号' },
];
const DEX_CREATURES = creatures.filter((creature) => creature.wild).slice(0, DEX_SAMPLES.length);

/** 倍率写成「+5%」。 */
function plusPercent(multiplier: number): string {
  return `+${Math.round((multiplier - 1) * 100)}%`;
}

/** 缩进流派加成的属性名（D43）：倍率大于 1 的那几项。 */
const STAT_NAMES = { hp: '体力', atk: '攻击', def: '防御', spd: '速度' } as const;
function indentEffect(id: keyof typeof traitConfig.indent): string {
  const stats = traitConfig.indent[id];
  const boosted = (Object.keys(STAT_NAMES) as (keyof typeof STAT_NAMES)[]).filter(
    (key) => stats[key] > 1,
  );
  const multiplier = boosted.length > 0 ? stats[boosted[0]] : 1;
  return `${boosted.map((key) => STAT_NAMES[key]).join('、')} ${plusPercent(multiplier)}`;
}

/** 编辑器对应的隐藏技能名（D45），例如「Vim :wq」。 */
const EDITOR_SKILLS = editors.map((editor) => ({
  editor,
  skill: skills.find((skill) => skill.id === traitConfig.editorSkill[editor])?.name ?? '',
}));

/**
 * 有缩进经验倍率被动的精灵（D43，缩进蛇一系），按配置识别，不写死编号。
 * 倍率一样的写成一句：「缩进蛇、缩进巨蟒：空格派经验 ×1.2，Tab 派 ×0.8。」没有这类精灵时为 null。
 */
const INDENT_EXP_TEXT = (() => {
  const groups = new Map<string, string[]>();
  for (const creature of creatures) {
    for (const passive of creature.passives ?? []) {
      if (passive.kind === 'indent-exp') {
        const key = `空格派经验 ×${passive.space}，Tab 派 ×${passive.tab}`;
        groups.set(key, [...(groups.get(key) ?? []), creature.name]);
      }
    }
  }
  if (groups.size === 0) {
    return null;
  }
  return [...groups].map(([rule, names]) => `${names.join('、')}：${rule}。`).join('');
})();

const STAGES = stageConfig.order;
const GYM_TIERS: GymTier[] = [1, 2, 3];
const SAMPLE_GYM = gyms[0];
/** 迭代周期用到的星期名（配置里 0 = 周日）。 */
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/**
 * 玩法说明：顶栏「玩法」按钮打开，每个账号第一次进游戏时自动弹一次。
 * 说明里的数字都从配置里读，族群、稀有度、阶段、徽章用游戏里一样的标签和章。
 */
export function GuideDialog({ open, onClose, onOpenChangelog, changelogNew }: GuideDialogProps) {
  const chain = counterChain();
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="wide"
      title="玩法说明"
      footer={
        <>
          {onOpenChangelog !== undefined && (
            <Button className={styles.changelogButton} onClick={onOpenChangelog}>
              更新日志
              {changelogNew === true && <NewDot label="有新的更新" />}
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            知道了
          </Button>
        </>
      }
    >
      <p className={styles.lead}>
        公司楼层里藏着一群程序员梗变成的精灵：Bug、框架、咖啡、祖传代码……摸鱼的时候去各个房间转转，把它们抓进图鉴，养大了去打道馆、和同事对战。这份说明随时可以点顶栏的「玩法」再打开。
      </p>

      <section className={styles.block}>
        <h4 className={styles.sub}>怎么玩</h4>
        <ol className={styles.steps}>
          <li>
            <b>去楼层转转。</b>
            每个房间按你电脑上的真实时间刷精灵，不同时段出的不一样，当前时段写在顶栏右上角。一个房间同时只有一只，没人管就自己走掉，走了之后过一阵再刷下一只。
          </li>
          <li>
            <b>遇到了：直接抓，或者先打一架。</b>先用自己队伍里的精灵把它打残，剩的体力越少越好抓。
          </li>
          <li>
            <b>抓：时机条。</b>
            指针来回跑，点一下（或按空格）停在判定区里算「接住」，接住后还要「按住」才算抓到。每只有
            3 次机会，用完它就跑了。
          </li>
          <li>
            <b>养成。</b>
            战斗拿经验升级，到了条件会进化成另一种精灵；抓到重复的同种精灵，可以合并给它升阶。
          </li>
          <li>
            <b>工作台上的其他事。</b>
            领用处每天领捕获块；道馆挑战馆主拿徽章；派遣每天 6:00
            刷几张工单，派闲着的精灵去打工拿复用点和经验，有些精灵一起派会触发隐藏组合；悬赏令接抓捕单、用{' '}
            <code className={styles.code}>git bisect</code>{' '}
            定位野生精灵；评审台每天审几单奇葩代码；祖传考古下地库挖封存扇区；重构工坊给精灵改词条、老带新涨经验；压测演练场冲峰值
            QPS；线上事故是全楼一起打的 Boss；同事那里可以挑战别人的防守队，也能交换精灵。
          </li>
        </ol>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>族群和克制</h4>
        <p className={styles.text}>
          五个族群，同时就是战斗属性。顺着箭头前一个克制后一个：打它伤害 ×
          {battleConfig.effectiveness.strong}，反过来只有 ×{battleConfig.effectiveness.weak}。
        </p>
        <div className={styles.chain}>
          {chain.map((family, index) => (
            <span key={`${family}-${index}`} className={styles.link}>
              {index > 0 && (
                <span className={styles.arrow} aria-label="克制">
                  →
                </span>
              )}
              <FamilyLabel family={family} />
            </span>
          ))}
        </div>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>稀有度和捕获块</h4>
        <p className={styles.text}>
          稀有度按日志级别分五级，越往下越少见、越难抓（判定区更窄、指针更快）。抓的时候最好用够级别的捕获块；级别不够也能硬接，只是每差一级都很难按住；拼写捕获块也能硬接，但每差一级断点和按住概率都只剩
          3 成。用得太高级反而更容易挣脱，默认会选刚好够用的那一级。
        </p>
        <div className={styles.table}>
          <div className={styles.head}>
            <span>稀有度</span>
            <span>出现率</span>
            <span>至少要用</span>
          </div>
          {RARITY_ORDER.map((rarity) => {
            const block = blockFor(rarity);
            return (
              <div key={rarity} className={styles.row}>
                <span>
                  <RarityStamp rarity={rarity} />
                </span>
                <span className="num">
                  {Math.round((spawnConfig.rarityWeights[rarity] / WEIGHT_TOTAL) * 100)}%
                </span>
                <span>
                  {block !== undefined && (
                    <>
                      <code className={styles.code}>{block.code}</code>
                      <span className={styles.note}>{block.name}</span>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
        <p className={styles.text}>
          拼写捕获块不限量；其他的每天去工作台的领用处领（每天运行时 ×{supplyConfig.daily.runtime}
          、异常 ×{supplyConfig.daily.exception}，连续领 {supplyConfig.streakLength}{' '}
          天有额外奖励），也可以在花名册里点开一种精灵，把用不上的归档换复用点，再拿复用点兑换。重复的精灵也是合并升阶的材料，归档前想一想。抓到
          ERROR 及以上会全服广播。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>等级就是版本号</h4>
        <p className={styles.text}>
          等级写成版本号：Lv.23 显示为 <code className={styles.code}>{versionOf(23)}</code>，Lv.5
          显示为 <code className={styles.code}>{versionOf(5)}</code>
          。战斗打倒对手拿经验，经验条满了升一级。
        </p>
        <div className={styles.exp}>
          <span className="num">{versionOf(23, 'beta')}</span>
          <ExpBar exp={120} need={300} />
        </div>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>个体差异：缩进、作息、编辑器</h4>
        <p className={styles.text}>
          每只精灵抓到时随机定下这三项，同一种精灵的两只也可能不一样，在履历表里能看到。它们只在战斗里起作用，抓到重复的时候可以挑一只顺手的留下，也可以去重构工坊花复用点改。
        </p>
        <div className={styles.table}>
          <div className={styles.head}>
            <span>项目</span>
            <span>类型</span>
            <span>效果</span>
          </div>
          {(['tab', 'space'] as const).map((id) => (
            <div key={id} className={styles.row}>
              <span>缩进</span>
              <span>{indentLabels[id]}</span>
              <span>{indentEffect(id)}</span>
            </div>
          ))}
          {(['early', 'night'] as const).map((id) => {
            const rule = traitConfig.schedule[id];
            return (
              <div key={id} className={styles.row}>
                <span>作息</span>
                <span>{scheduleLabels[id]}</span>
                <span>
                  <span className="num">
                    {rule.window.start}–{rule.window.end}
                  </span>{' '}
                  开战，四项属性 {plusPercent(rule.multiplier)}
                </span>
              </div>
            );
          })}
          <div className={styles.row}>
            <span>编辑器</span>
            <span>{editors.length} 种</span>
            <span>Lv.{traitConfig.editorSkillLevel} 学会这个编辑器的专属技能</span>
          </div>
        </div>
        <p className={styles.text}>
          作息按开战那一刻的时间算，整场不变。编辑器和专属技能：
          {EDITOR_SKILLS.map(({ editor, skill }, index) => (
            <span key={editor}>
              {index > 0 && '、'}
              {editor} <code className={styles.code}>{skill}</code>
            </span>
          ))}
          。
        </p>
        {INDENT_EXP_TEXT !== null && <p className={styles.text}>{INDENT_EXP_TEXT}</p>}
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>发布阶段（升阶）</h4>
        <p className={styles.text}>
          新抓到的都是 alpha。把另一只同种精灵合并进来（被合并的那只就没了）可以升一阶，每升一阶属性
          +{Math.round(stageConfig.statBonusPerStage * 100)}%、等级上限也提高，只有 LTS
          能练到满级。升阶和进化不一样：进化变成另一种精灵，升阶还是这一只，名字和编号不变，版本号后面带上阶段。
        </p>
        <div className={cx(styles.table, styles.stages)}>
          <div className={styles.head}>
            <span>阶段</span>
            <span>等级上限</span>
            <span>升阶要合并</span>
          </div>
          {STAGES.map((stage) => {
            const cost = stage === 'lts' ? null : stageConfig.mergeCost[stage];
            return (
              <div key={stage} className={styles.row}>
                <span>
                  {stageConfig.stampText[stage] === null ? (
                    <span className={styles.plain}>stable（不盖章）</span>
                  ) : (
                    <StageStamp stage={stage} />
                  )}
                </span>
                <span>
                  Lv.{stageConfig.levelCap[stage]}
                  <span className={styles.note}>
                    <code className={styles.code}>
                      {versionOf(stageConfig.levelCap[stage], stage)}
                    </code>
                  </span>
                </span>
                <span>{cost === null ? '已经到顶' : `${cost} 只同种`}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>图鉴</h4>
        <p className={styles.text}>每种精灵一张档案卡，按进化链排在一起。</p>
        <div className={styles.files}>
          {DEX_CREATURES.map((creature, index) => (
            <figure key={creature.id} className={styles.file}>
              <FileCard creature={creature} status={DEX_SAMPLES[index].status} />
              <figcaption className={styles.caption}>{DEX_SAMPLES[index].label}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>道馆</h4>
        <p className={styles.text}>
          {gyms.length} 位馆主各守一个族群，3 对 3
          你自己操作。每座分一面、二面、终面三轮，过了前一轮才能挑战下一轮，徽章跟着从铜升到银、金。所有道馆一共每天{' '}
          {gymConfig.dailyLimit} 次、每周 {gymConfig.weeklyLimit} 次，点开打就算一次。
        </p>
        <div className={styles.medals}>
          {GYM_TIERS.map((tier) => (
            <figure key={tier} className={styles.medal}>
              <GymBadge gymId={SAMPLE_GYM.id} tier={tier as GymClear} size="md" />
              <figcaption className={styles.caption}>
                {tierName(tier)} · {badgeName(tier)}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>线上事故</h4>
        <p className={styles.text}>
          隔几天楼里会出一次线上事故：一只大 Boss，{incidentConfig.lives}{' '}
          条命，全楼共用一条血条。每人每天能用出战队伍打 {incidentConfig.dailyAttacks}{' '}
          次，自动开打，打掉多少血就记多少贡献。{incidentConfig.durationMs / (24 * 60 * 60_000)}{' '}
          天内把血条打空就算解决了，出过战的人都有捕获块和复用点，贡献前{' '}
          {incidentConfig.rewards.top.length} 名多拿一份；没打空就什么也没有。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>版本迭代</h4>
        <p className={styles.text}>
          每周{WEEKDAYS[iterationConfig.startWeekday]} {iterationConfig.startHour}:00 开一次迭代：
          全楼一个目标，抓精灵、赢 PvP、出事故都折算成提交，{WEEKDAYS[iterationConfig.endWeekday]}{' '}
          {iterationConfig.endHour}:00 结算。抓一只算 {iterationConfig.sources.catch} 次，PvP
          赢一场算 {iterationConfig.sources.pvpWin} 次，事故出战一次算{' '}
          {iterationConfig.sources.incident} 次。打满目标全楼都有奖励，贡献前三多拿一份；
          没打满只发参与奖，不扣东西。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>值班室</h4>
        <p className={styles.text}>
          拿到任意一座道馆的金徽章后开放。每周 {dutyConfig.weeklyRuns} 次，从收藏里挑{' '}
          {dutyConfig.lineupMin}–{dutyConfig.lineupMax} 只当值班名单，一口气处理{' '}
          {dutyConfig.alerts.length} 个告警：体力打完不恢复，倒下的换下一只顶上。每赢一关抽三张处理方案选一张
          （热修复回血、回滚复活、加急/扩容/咖啡下一场加成），全灭或提前下班就结算。按过了几关发复用点和首通捕获块，
          本周最好的一局上周榜。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>压测演练场</h4>
        <p className={styles.text}>
          没有徽章门槛，每天能测 {stressConfig.dailyRuns} 次，挑 {stressConfig.lineupMin}–
          {stressConfig.lineupMax} 只上阵，从低并发一路往 {stressConfig.maxWaves}{' '}
          波洪峰硬扛。每过一波存活队员通过连接池回收回复{' '}
          {Math.round(stressConfig.healRatio * 100)}% 体力上限，每 {stressConfig.spikeEvery}{' '}
          波遇上一次流量尖峰。全灭熔断或主动收工都按已扛波数发复用点，首次冲过指定里程碑送捕获块，本周最高峰值上全楼压测榜。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>悬赏令与 git bisect</h4>
        <p className={styles.text}>
          每天 6:00 刷 {bountyConfig.dailySlots.length}{' '}
          张通缉单：抓到指定条件的精灵直接领赏，样本征集单可以把闲着的精灵移交出去换高额复用点和捕获块（移交后这只精灵就消失了）。旁边的{' '}
          <code className={styles.code}>git bisect</code> 追踪雷达每天最多用{' '}
          {bountyConfig.dailyBisects} 次（前 {bountyConfig.freeBisects} 次免费，之后每次{' '}
          {bountyConfig.bisectCost} 复用点），当场在已开放的空闲房间揪出一只野生精灵，图鉴还没抓过的种类出现权重{' '}
          ×{bountyConfig.unseenWeightMultiplier}。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>评审台</h4>
        <p className={styles.text}>
          每天 {reviewConfig.dailyCount} 张代码变更单等你 Code Review，每张有 {reviewConfig.maxTries}{' '}
          次机会：点出藏着 Bug 的那一行盖章打回，或者判断代码没毛病点 LGTM 合入。一次审对拿{' '}
          {reviewConfig.firstTryPoints} 复用点，二次审对拿 {reviewConfig.secondTryPoints}{' '}
          复用点；当天 {reviewConfig.dailyCount} 张全过额外多拿 {reviewConfig.allPassedPoints}{' '}
          复用点和异常捕获块，审过的单数计入本周首席 Reviewer 榜。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>祖传考古</h4>
        <p className={styles.text}>
          每天免费开一张 {archeologyConfig.gridSize}×{archeologyConfig.gridSize} 的封存提交扇区，配{' '}
          {archeologyConfig.initialProbes} 根探针（每天还能花 {archeologyConfig.extraBoardCost}{' '}
          复用点额外多开 {archeologyConfig.maxExtraBoards} 层）。扇区里埋着{' '}
          {archeologyConfig.counts.points +
            archeologyConfig.counts.block +
            archeologyConfig.counts.fossil}{' '}
          处前辈遗产（复用点、捕获块、远古精灵胶囊）和 {archeologyConfig.counts.trap}{' '}
          处屎山陷阱：翻开任意一格都会标出周围八格有几处遗产、几处屎山，踩中屎山多扣{' '}
          {archeologyConfig.trapExtraCost}{' '}
          根探针；怀疑是屎山的格子可以先插旗标「勿动」，把整层遗产全挖出来还有额外全清奖。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>重构工坊</h4>
        <p className={styles.text}>
          空闲的精灵可以花复用点做 Prettier 格式化改缩进（{refactorConfig.costs.formatIndent}{' '}
          点）、倒时差改作息（{refactorConfig.costs.flipSchedule} 点）、随机或指定重装编辑器（
          {refactorConfig.costs.reinstallRandom} / {refactorConfig.costs.reinstallTarget}{' '}
          点，满 Lv.20 会一并学会新编辑器的专属技能）。每天还能免费做 {refactorConfig.dailyPairs}{' '}
          次结对走查：让高等级导师带低等级新人直接涨经验，同族群技术栈对齐经验 ×
          {refactorConfig.sameFamilyMultiplier}。
        </p>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>摸鱼保命</h4>
        <ul className={styles.tips}>
          <li>
            <kbd className={styles.key}>Esc</kbd>{' '}
            老板键（电脑上）：一秒切成假表格，游戏暂停，再按一次回来。有弹窗开着时先关弹窗。
          </li>
          <li>切到别的标签页游戏自动暂停；有新遭遇时只改标签页标题，不弹窗、不出声。</li>
        </ul>
      </section>
    </Modal>
  );
}
