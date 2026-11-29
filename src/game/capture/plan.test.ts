import { describe, expect, it } from 'vitest';
import type { CatchResult } from '../../core/catch-block';
import { catchBlocks } from '../../data/catch-blocks';
import { CAPTURE_LIMITS, captureShowPlan, SEAL_MS, WOBBLE_COUNT } from './plan';

const RESULTS: CatchResult[] = ['caught', 'broke-free', 'too-small', 'zone-miss'];

function sumOf(plan: ReturnType<typeof captureShowPlan>, phase: string): number {
  return plan.steps.filter((step) => step.phase === phase).reduce((sum, step) => sum + step.ms, 0);
}

describe('captureShowPlan', () => {
  for (const block of catchBlocks) {
    describe(block.id, () => {
      it('抓到：出手 → 分开 → 合上 → 晃三下 → 庆祝 → 公章，每段不超过上限', () => {
        const plan = captureShowPlan(block.id, 'caught', false);
        expect(plan.steps.map((step) => step.phase)).toEqual([
          'throw',
          'open',
          'close',
          ...Array.from({ length: WOBBLE_COUNT }, () => 'wobble'),
          'celebrate',
          'seal',
        ]);
        expect(sumOf(plan, 'throw')).toBeLessThanOrEqual(CAPTURE_LIMITS.throw);
        expect(sumOf(plan, 'open') + sumOf(plan, 'close')).toBeLessThanOrEqual(CAPTURE_LIMITS.take);
        for (const step of plan.steps.filter((item) => item.phase === 'wobble')) {
          expect(step.ms).toBeLessThanOrEqual(CAPTURE_LIMITS.wobble);
        }
        expect(sumOf(plan, 'celebrate') + SEAL_MS).toBeLessThanOrEqual(CAPTURE_LIMITS.caught);
      });

      it('挣脱和接不住：最后一段是 break，不超过上限', () => {
        for (const result of ['broke-free', 'too-small'] as const) {
          const plan = captureShowPlan(block.id, result, false);
          expect(plan.steps.at(-1)?.phase).toBe('break');
          expect(plan.steps.some((step) => step.phase === 'seal')).toBe(false);
          expect(sumOf(plan, 'break')).toBeLessThanOrEqual(CAPTURE_LIMITS.broke);
        }
      });

      it('断错行只有一段 miss', () => {
        const plan = captureShowPlan(block.id, 'zone-miss', false);
        expect(plan.steps).toHaveLength(1);
        expect(plan.steps[0].phase).toBe('miss');
        expect(plan.totalMs).toBeLessThanOrEqual(CAPTURE_LIMITS.miss);
      });

      it('减少动态：淡入 → 结果，总时长不超过 1 秒', () => {
        for (const result of RESULTS) {
          const plan = captureShowPlan(block.id, result, true);
          expect(plan.steps.map((step) => step.phase)).toEqual(['fade-in', 'result']);
          expect(plan.totalMs).toBeLessThanOrEqual(CAPTURE_LIMITS.reduced);
        }
      });

      it('总时长等于各段之和', () => {
        const plan = captureShowPlan(block.id, 'caught', false);
        expect(plan.totalMs).toBe(plan.steps.reduce((sum, step) => sum + step.ms, 0));
      });
    });
  }
});
