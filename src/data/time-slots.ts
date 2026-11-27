/** 时段表，照 docs/01-requirements.md 3.1。时段左闭右开，标签显示在楼层图签和顶栏。 */
export interface TimeSlotDef {
  id: string;
  start: string; // 'HH:MM'
  end: string; // 'HH:MM'，24:00 表示午夜
  label: string;
  /** 周五这一段显示的标签，没有则沿用 label。 */
  fridayLabel?: string;
}

export const timeSlots: TimeSlotDef[] = [
  { id: 'midnight', start: '00:00', end: '06:00', label: '通宵时段' },
  { id: 'before-work', start: '06:00', end: '09:00', label: '还没上班' },
  { id: 'morning-coffee', start: '09:00', end: '10:00', label: '早高峰咖啡时段' },
  { id: 'morning-work', start: '10:00', end: '12:00', label: '上午搬砖时段' },
  { id: 'lunch-break', start: '12:00', end: '14:00', label: '午休摸鱼时段' },
  { id: 'afternoon-sleepy', start: '14:00', end: '16:00', label: '下午犯困时段' },
  {
    id: 'off-work-countdown',
    start: '16:00',
    end: '19:00',
    label: '下班倒计时',
    fridayLabel: '周五上线高危时段',
  },
  { id: 'overtime', start: '19:00', end: '24:00', label: '加班时段' },
];
