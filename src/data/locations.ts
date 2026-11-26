import type { FamilyId, LocationId } from './types';

export interface LocationDef {
  id: LocationId;
  name: string;
  mainFamilies: readonly FamilyId[]; // 主要族群，第一个用于占位背景配色
  background: string; // 背景图名，对应 public/assets/bg/{名称}.webp
  nightBackground?: string; // 夜晚背景图名（只有天台有）
}

export const locations: Record<LocationId, LocationDef> = {
  workspace: {
    id: 'workspace',
    name: '工位区',
    mainFamilies: ['bug', 'stack'],
    background: 'workspace',
  },
  'server-room': {
    id: 'server-room',
    name: '机房',
    mainFamilies: ['stack', 'bug'],
    background: 'server-room',
  },
  'meeting-room': {
    id: 'meeting-room',
    name: '会议室',
    mainFamilies: ['office'],
    background: 'meeting-room',
  },
  pantry: {
    id: 'pantry',
    name: '茶水间',
    mainFamilies: ['life'],
    background: 'pantry',
  },
  rooftop: {
    id: 'rooftop',
    name: '天台',
    mainFamilies: ['mystic'],
    background: 'rooftop-day',
    nightBackground: 'rooftop-night',
  },
};
