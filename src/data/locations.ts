import type { AreaId } from './areas';
import type { FamilyId, LocationId } from './types';

export interface LocationDef {
  id: LocationId;
  name: string;
  mainFamilies: readonly FamilyId[]; // 主要族群，第一个用于占位背景配色
  background: string; // 背景图名，对应 public/assets/bg/{名称}.webp
  nightBackground?: string; // 夜晚背景图名（只有天台有）
  area: AreaId; // 所在区域（07 E1），区域的定义见 areas.ts
}

export const locations: Record<LocationId, LocationDef> = {
  workspace: {
    id: 'workspace',
    name: '工位区',
    mainFamilies: ['bug', 'stack'],
    background: 'workspace',
    area: 'floor-3',
  },
  'server-room': {
    id: 'server-room',
    name: '机房',
    mainFamilies: ['stack', 'bug'],
    background: 'server-room',
    area: 'floor-3',
  },
  'meeting-room': {
    id: 'meeting-room',
    name: '会议室',
    mainFamilies: ['office'],
    background: 'meeting-room',
    area: 'floor-3',
  },
  pantry: {
    id: 'pantry',
    name: '茶水间',
    mainFamilies: ['life'],
    background: 'pantry',
    area: 'floor-3',
  },
  rooftop: {
    id: 'rooftop',
    name: '天台',
    mainFamilies: ['mystic'],
    background: 'rooftop-day',
    nightBackground: 'rooftop-night',
    area: 'floor-3',
  },
  // IDE 内部
  editor: {
    id: 'editor',
    name: '编辑区',
    mainFamilies: ['stack', 'bug'],
    background: 'editor',
    area: 'ide',
  },
  terminal: {
    id: 'terminal',
    name: '终端',
    mainFamilies: ['stack', 'mystic'],
    background: 'terminal',
    area: 'ide',
  },
  debugger: {
    id: 'debugger',
    name: '调试器',
    mainFamilies: ['bug', 'stack'],
    background: 'debugger',
    area: 'ide',
  },
  'plugin-market': {
    id: 'plugin-market',
    name: '插件市场',
    mainFamilies: ['stack', 'mystic'],
    background: 'plugin-market',
    area: 'ide',
  },
  // 浏览器
  'devtools-console': {
    id: 'devtools-console',
    name: '控制台',
    mainFamilies: ['bug', 'mystic'],
    background: 'devtools-console',
    area: 'browser',
  },
  'tab-sea': {
    id: 'tab-sea',
    name: '标签页海',
    mainFamilies: ['office', 'bug'],
    background: 'tab-sea',
    area: 'browser',
  },
  cache: {
    id: 'cache',
    name: '缓存仓库',
    mainFamilies: ['life', 'mystic'],
    background: 'cache',
    area: 'browser',
  },
  'page-404': {
    id: 'page-404',
    name: '404 荒原',
    mainFamilies: ['mystic', 'bug'],
    background: 'page-404',
    area: 'browser',
  },
  // 云上数据中心
  'container-port': {
    id: 'container-port',
    name: '容器码头',
    mainFamilies: ['stack'],
    background: 'container-port',
    area: 'cloud',
  },
  'message-queue': {
    id: 'message-queue',
    name: '消息队列',
    mainFamilies: ['office', 'mystic'],
    background: 'message-queue',
    area: 'cloud',
  },
  database: {
    id: 'database',
    name: '数据库深井',
    mainFamilies: ['stack', 'life'],
    background: 'database',
    area: 'cloud',
  },
  'load-balancer': {
    id: 'load-balancer',
    name: '负载均衡塔',
    mainFamilies: ['bug', 'mystic'],
    background: 'load-balancer',
    area: 'cloud',
  },
  // 隔壁创业公司 18F
  'open-office': {
    id: 'open-office',
    name: '开放工位',
    mainFamilies: ['office', 'life'],
    background: 'open-office',
    area: 'startup',
  },
  roadshow: {
    id: 'roadshow',
    name: '路演厅',
    mainFamilies: ['office', 'mystic'],
    background: 'roadshow',
    area: 'startup',
  },
  'nap-pod': {
    id: 'nap-pod',
    name: '午睡舱',
    mainFamilies: ['life'],
    background: 'nap-pod',
    area: 'startup',
  },
  'snack-bar': {
    id: 'snack-bar',
    name: '零食吧',
    mainFamilies: ['life', 'mystic'],
    background: 'snack-bar',
    area: 'startup',
  },
  // 祖传系统 B2
  'cobol-vault': {
    id: 'cobol-vault',
    name: 'COBOL 金库',
    mainFamilies: ['stack', 'bug'],
    background: 'cobol-vault',
    area: 'legacy',
  },
  'doc-ruins': {
    id: 'doc-ruins',
    name: '文档废墟',
    mainFamilies: ['bug', 'mystic'],
    background: 'doc-ruins',
    area: 'legacy',
  },
  'comment-graveyard': {
    id: 'comment-graveyard',
    name: '注释墓园',
    mainFamilies: ['mystic', 'bug'],
    background: 'comment-graveyard',
    area: 'legacy',
  },
  'monolith-core': {
    id: 'monolith-core',
    name: '单体核心',
    mainFamilies: ['bug', 'stack'],
    background: 'monolith-core',
    area: 'legacy',
  },
};
