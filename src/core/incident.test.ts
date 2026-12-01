import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { incidentBosses, incidentConfig } from '../data/incident-config';
import { applyDelivery } from './delivery';
import {
  bossForIndex,
  bossSpecs,
  fightIncident,
  findIncidentBoss,
  incidentMaxHp,
  lifeHp,
  rewardForRank,
  type IncidentDelivery,
} from './incident';
import type { Traits } from './individual';
import type { PvpEntrant } from './pvp';
import { createRng } from './rng';
import { newSave } from './save';
import { defaultLoadout, skillsKnownAt } from './stats';

const NOW = new Date(2026, 11, 1, 15, 0).getTime();
const TRAITS: Traits = { indent: 'space', schedule: 'early', editor: 'VS Code' };

function teamAt(level: number): PvpEntrant[] {
  return ['001', '009', '002'].map((creatureId, index) => ({
    member: {
      uid: `u${index}`,
      creatureId,
      level,
      stage: 'stable' as const,
      traits: TRAITS,
      skills: defaultLoadout(creatureId, level, TRAITS),
    },
    shiny: false,
  }));
}

describe('线上事故的配置', () => {
  it('名单不空，编号不重复；精灵都存在，等级在 1–60，默认技能至少一个', () => {
    expect(incidentBosses.length).toBeGreaterThan(0);
    expect(new Set(incidentBosses.map((boss) => boss.id)).size).toBe(incidentBosses.length);
    for (const boss of incidentBosses) {
      expect(creatures.some((creature) => creature.id === boss.creatureId), boss.id).toBe(true);
      expect(boss.level).toBeGreaterThanOrEqual(1);
      expect(boss.level).toBeLessThanOrEqual(60);
      expect(skillsKnownAt(boss.creatureId, boss.level, TRAITS).length).toBeGreaterThan(0);
    }
  });

  it('Boss 的命数在对战引擎的替补上限之内（1–3）', () => {
    expect(incidentConfig.lives).toBeGreaterThanOrEqual(1);
    expect(incidentConfig.lives).toBeLessThanOrEqual(3);
  });
});

describe('Boss 和血条', () => {
  it('按名单顺序轮流，超过长度从头再来', () => {
    expect(bossForIndex(0)).toBe(incidentBosses[0]);
    expect(bossForIndex(incidentBosses.length)).toBe(incidentBosses[0]);
    expect(bossForIndex(incidentBosses.length + 1)).toBe(incidentBosses[1]);
  });

  it('按编号找 Boss，找不到抛错', () => {
    expect(findIncidentBoss(incidentBosses[0].id)).toBe(incidentBosses[0]);
    expect(() => findIncidentBoss('nope')).toThrow();
  });

  it('一场里是同一只的几条命', () => {
    const boss = incidentBosses[0];
    const specs = bossSpecs(boss, TRAITS);
    expect(specs).toHaveLength(incidentConfig.lives);
    for (const spec of specs) {
      expect(spec).toEqual({
        creatureId: boss.creatureId,
        level: boss.level,
        stage: boss.stage,
        traits: TRAITS,
      });
    }
  });

  it('血条 = 一条命 × 每人几条命 × 人数，人少时按最少人数算', () => {
    const boss = incidentBosses[0];
    const life = lifeHp(boss, TRAITS);
    const per = life * incidentConfig.livesPerPlayer;
    expect(incidentMaxHp(boss, TRAITS, 10)).toBe(per * 10);
    expect(incidentMaxHp(boss, TRAITS, 0)).toBe(per * incidentConfig.minPlayers);
  });
});

describe('出战一次', () => {
  it('打掉的体力不小于 0、不超过所有命的体力之和；同一个种子结果一样', () => {
    const boss = incidentBosses[0];
    const once = fightIncident(teamAt(45), boss, TRAITS, NOW, createRng(7));
    const again = fightIncident(teamAt(45), boss, TRAITS, NOW, createRng(7));
    expect(again).toEqual(once);
    const total = once.record.defender.reduce((sum, view) => sum + view.maxHp, 0);
    expect(once.damage).toBeGreaterThan(0);
    expect(once.damage).toBeLessThanOrEqual(total);
    expect(once.record.defender).toHaveLength(incidentConfig.lives);
  });

  it('很弱的队伍也不会算成负数', () => {
    for (const boss of incidentBosses) {
      for (let seed = 1; seed <= 5; seed++) {
        const fight = fightIncident(teamAt(2), boss, TRAITS, NOW, createRng(seed));
        expect(fight.damage).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('奖励', () => {
  it('人人有参与奖，前几名另外加名次奖', () => {
    const { participant, top } = incidentConfig.rewards;
    const last = rewardForRank(top.length + 1);
    expect(last).toEqual({ blocks: participant.blocks, points: participant.points });
    const first = rewardForRank(1);
    expect(first.points).toBe(participant.points + top[0].points);
    for (const [id, amount] of Object.entries(top[0].blocks)) {
      const key = id as keyof typeof first.blocks;
      expect(first.blocks[key]).toBe((participant.blocks[key as keyof typeof participant.blocks] ?? 0) + amount);
    }
  });

  it('应用交付单：加捕获块和复用点，写一条日志，记下单号；同一张单不会应用两次', () => {
    const save = newSave(NOW, createRng(1));
    const reward = rewardForRank(1);
    const delivery: IncidentDelivery = {
      id: 'incident-1-1',
      kind: 'incident',
      at: NOW,
      incidentId: 1,
      bossId: incidentBosses[0].id,
      rank: 1,
      ...reward,
    };
    const first = applyDelivery(save, delivery, NOW, createRng(2));
    expect(first.applied).toBe(true);
    expect(first.received).toBeNull();
    expect(first.save.supplies.points).toBe(save.supplies.points + reward.points);
    expect(first.save.supplies.blocks.runtime).toBe(
      save.supplies.blocks.runtime + (reward.blocks.runtime ?? 0),
    );
    expect(first.save.supplies.blocks['catch-all']).toBe(
      save.supplies.blocks['catch-all'] + (reward.blocks['catch-all'] ?? 0),
    );
    expect(first.save.log[0]).toMatchObject({
      text: `incident: ${incidentBosses[0].title} 解决了，贡献第 1 名`,
      tone: 'ok',
    });
    expect(first.save.appliedDeliveries).toContain('incident-1-1');

    const second = applyDelivery(first.save, delivery, NOW, createRng(2));
    expect(second.applied).toBe(false);
    expect(second.save).toBe(first.save);
  });
});
