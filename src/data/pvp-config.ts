import type { LocationId } from './types';

/**
 * 异步 PvP 的画面配置（C3，4.5）：战报回放用的背景地点。数字和地点都在这里，逻辑里不写死。
 */
export const pvpConfig: { arena: LocationId } = {
  /** 回放的背景：会议室。 */
  arena: 'meeting-room',
};
