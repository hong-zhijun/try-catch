import type { RarityId } from './types';

export interface RarityDef {
  id: RarityId;
  label: string; // 显示文字
  order: number; // 排序序号，从低到高
}

export const rarities: Record<RarityId, RarityDef> = {
  debug: { id: 'debug', label: 'DEBUG', order: 0 },
  info: { id: 'info', label: 'INFO', order: 1 },
  warn: { id: 'warn', label: 'WARN', order: 2 },
  error: { id: 'error', label: 'ERROR', order: 3 },
  fatal: { id: 'fatal', label: 'FATAL', order: 4 },
};
