import { findIncidentBoss } from '../../../core/incident';
import type { SaveV10 } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { findSkill } from '../../../core/stats';
import { battleConfig } from '../../../data/battle-config';
import { families } from '../../../data/families';
import type { FamilyId } from '../../../data/types';
import { CreatureArt } from '../../components/CreatureArt';
import { FamilyLabel } from '../../components/FamilyLabel';
import { SkillIcon } from '../../components/SkillIcon';
import {
  counterOf,
  recommendPicks,
  resistedBy,
  sturdyAgainst,
  threatenedBy,
} from './incident-hints';
import styles from './IncidentHints.module.css';

/** 推荐上阵最多列几只（和出战队伍一样多）。 */
const PICKS = 3;

export interface IncidentHintsProps {
  bossId: string;
  /** Boss 这次出战带的技能（服务器按它的个体差异算好）。 */
  skills: readonly string[];
  save: SaveV10;
}

/**
 * 事故卡里的攻略：弱点（用哪系的技能打、别用哪系）、它的招、哪系的精灵怕它 / 扛得住、它的特性，
 * 以及从自己收藏里挑的推荐上阵（带着克制技能的，旁边一个去调整队伍的链接）。倍率都写在标签旁边。
 */
export function IncidentHints({ bossId, skills, save }: IncidentHintsProps) {
  const boss = findIncidentBoss(bossId);
  const creature = findCreature(boss.creatureId);
  const counter = counterOf(creature.family);
  const resisted = resistedBy(creature.family);
  const threatened = threatenedBy(skills);
  const sturdy = sturdyAgainst(skills);
  const picks = recommendPicks(save, creature.family, skills, PICKS);
  const strong = `×${battleConfig.effectiveness.strong}`;
  const weak = `×${battleConfig.effectiveness.weak}`;

  return (
    <dl className={styles.hints}>
      <div className={styles.row}>
        <dt className={styles.key}>弱点</dt>
        <dd className={styles.value}>
          {counter !== null && (
            <span className={styles.pair}>
              <FamilyLabel family={counter} />
              <span className={styles.good}>技能 {strong}</span>
            </span>
          )}
          <span className={styles.pair}>
            <span className={styles.lead}>别用</span>
            <FamilyLabel family={resisted} />
            <span className={styles.bad}>技能 {weak}</span>
          </span>
        </dd>
      </div>

      {skills.length > 0 && (
        <div className={styles.row}>
          <dt className={styles.key}>它的招</dt>
          <dd className={styles.value}>
            {skills.map((id) => {
              const skill = findSkill(id);
              return (
                <span key={id} className={styles.skill}>
                  <SkillIcon skill={skill} />
                  {skill.name}
                  {skill.family !== null && (
                    <span className={styles.fam}>{families[skill.family].name}</span>
                  )}
                </span>
              );
            })}
          </dd>
        </div>
      )}

      {(threatened.length > 0 || sturdy.length > 0) && (
        <div className={styles.row}>
          <dt className={styles.key}>挨打</dt>
          <dd className={styles.value}>
            {threatened.length > 0 && (
              <FamilyGroup lead="怕它" families={threatened} mark={strong} tone="bad" />
            )}
            {sturdy.length > 0 && (
              <FamilyGroup lead="扛得住" families={sturdy} mark={weak} tone="good" />
            )}
          </dd>
        </div>
      )}

      {creature.mechanicNote !== undefined && (
        <div className={styles.row}>
          <dt className={styles.key}>特性</dt>
          <dd className={styles.value}>{creature.mechanicNote}</dd>
        </div>
      )}

      <div className={styles.row}>
        <dt className={styles.key}>推荐上阵</dt>
        <dd className={styles.value}>
          {picks.length === 0 ? (
            <span className={styles.none}>
              收藏里还没有带{counter === null ? '克制' : families[counter].name}技能的
            </span>
          ) : (
            <ul className={styles.picks}>
              {picks.map((pick) => {
                const pickCreature = findCreature(pick.individual.creatureId);
                return (
                  <li key={pick.individual.uid} className={styles.pick}>
                    <span className={styles.thumb}>
                      <CreatureArt
                        id={pick.individual.creatureId}
                        size={pickCreature.size}
                        state="normal"
                        shiny={pick.individual.shiny}
                        stage={pick.individual.stage}
                        scaleBySize={false}
                      />
                    </span>
                    <span className={styles.pickText}>
                      <span className={styles.pickName}>
                        {pickCreature.name} Lv.{pick.individual.level}
                      </span>
                      <span className={styles.pickSkill}>
                        {pick.skill}
                        {pick.inTeam && <span className={styles.inTeam}>已上阵</span>}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <a className={styles.teamLink} href="#/team">
            调整队伍 →
          </a>
        </dd>
      </div>
    </dl>
  );
}

function FamilyGroup({
  lead,
  families: list,
  mark,
  tone,
}: {
  lead: string;
  families: readonly FamilyId[];
  mark: string;
  tone: 'good' | 'bad';
}) {
  return (
    <span className={styles.pair}>
      <span className={styles.lead}>{lead}</span>
      {list.map((family) => (
        <FamilyLabel key={family} family={family} />
      ))}
      <span className={tone === 'good' ? styles.good : styles.bad}>{mark}</span>
    </span>
  );
}
