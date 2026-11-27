import { cx } from '../cx';
import styles from './BossSheet.module.css';

/** 老板模式的标签页标题，也是假表格的文件名。 */
export const BOSS_TITLE = 'Q4 预算.xlsx';

const COLUMN_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** 表格显示 30 行；表头在第 2 行，数据落在 3–14 行，和公式 =SUM(C3:C14) 对应。 */
const ROW_COUNT = 30;
const FIRST_DATA_ROW = 3;
const LAST_DATA_ROW = 14;

/** 假数据：部门、项目、四个季度的金额和备注。 */
const BUDGET_ROWS = [
  { dept: '研发一部', project: '招聘预算', quarters: [120000, 96000, 135000, 150000], note: '已批' },
  { dept: '研发二部', project: '外包服务', quarters: [86000, 92000, 88000, 105000], note: '已批' },
  { dept: '测试部', project: '测试设备', quarters: [45000, 52000, 48000, 61000], note: '待批' },
  { dept: '运维部', project: '机房扩容', quarters: [210000, 180000, 260000, 240000], note: '已批' },
  { dept: '产品部', project: '用户调研', quarters: [32000, 28000, 36000, 40000], note: '已批' },
  { dept: '设计部', project: '素材采购', quarters: [18000, 22000, 16000, 26000], note: '待批' },
  { dept: '市场部', project: '展会活动', quarters: [76000, 68000, 94000, 88000], note: '已批' },
  { dept: '市场部', project: '宣传物料', quarters: [24000, 30000, 27000, 33000], note: '—' },
  { dept: '行政部', project: '办公用品', quarters: [15000, 14000, 17000, 21000], note: '已批' },
  { dept: '行政部', project: '团建经费', quarters: [30000, 30000, 42000, 46000], note: '待批' },
  { dept: '人事部', project: '培训课程', quarters: [26000, 31000, 24000, 29000], note: '已批' },
  { dept: '财务部', project: '审计费用', quarters: [50000, 0, 0, 58000], note: '已批' },
] as const;

/** 表头，8 列对应 A–H。 */
const HEADERS = ['部门', '项目', 'Q1', 'Q2', 'Q3', 'Q4', '合计', '备注'] as const;

/** 金额加千分位。假表格里的数字都是整数。 */
function formatAmount(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function rowTotal(quarters: readonly [number, number, number, number]): number {
  return quarters.reduce((sum, value) => sum + value, 0);
}

/** 第 row 行、第 col 列显示的文字。空字符串表示空单元格。 */
function cellText(row: number, col: number): string {
  if (row === 1) {
    return col === 0 ? '2026 年 Q4 部门预算' : '';
  }
  if (row === 2) {
    return HEADERS[col];
  }
  if (row >= FIRST_DATA_ROW && row <= LAST_DATA_ROW) {
    const data = BUDGET_ROWS[row - FIRST_DATA_ROW];
    if (col === 0) return data.dept;
    if (col === 1) return data.project;
    if (col >= 6) return col === 6 ? formatAmount(rowTotal(data.quarters)) : data.note;
    return formatAmount(data.quarters[col - 2]);
  }
  return '';
}

/**
 * 老板键页面（03 文档 2.5）：全屏仿表格软件，内容是无害的假数据。
 * 只用灰色系和系统无衬线字体，不出现任何真实产品名称或 logo。
 */
export function BossSheet() {
  return (
    <div className={styles.boss} role="presentation">
      <div className={styles.titlebar}>
        <span className={styles.appName}>表格</span>
        <span className={styles.fileTab}>{BOSS_TITLE}</span>
        <span className={styles.readonly}>只读</span>
        <span className={styles.winBtns} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>

      <div className={styles.menu} aria-hidden="true">
        {['文件', '编辑', '视图', '插入', '格式', '数据', '工具', '帮助'].map((item) => (
          <span key={item}>{item}</span>
        ))}
      </div>

      <div className={styles.tools} aria-hidden="true">
        {['新建', '打开', '保存', '打印'].map((item) => (
          <span key={item} className={styles.tool}>
            {item}
          </span>
        ))}
        <span className={styles.sep} />
        {['撤销', '重做'].map((item) => (
          <span key={item} className={styles.tool}>
            {item}
          </span>
        ))}
        <span className={styles.sep} />
        {['加粗', '倾斜', '对齐'].map((item) => (
          <span key={item} className={styles.tool}>
            {item}
          </span>
        ))}
      </div>

      <div className={styles.formula}>
        <span className={styles.nameBox}>C3</span>
        <span className={styles.fx}>fx</span>
        <span className={styles.formulaText}>=SUM(C3:C14)</span>
      </div>

      <div className={styles.scroll}>
        <div className={styles.grid} aria-label={BOSS_TITLE}>
          <div className={cx(styles.cell, styles.corner)} />
          {COLUMN_LETTERS.map((letter) => (
            <div key={letter} className={cx(styles.cell, styles.colHead)}>
              {letter}
            </div>
          ))}

          {Array.from({ length: ROW_COUNT }, (_, index) => index + 1).map((row) => (
            <div key={row} className={styles.rowGroup}>
              <div className={cx(styles.cell, styles.rowHead)}>{row}</div>
              {COLUMN_LETTERS.map((_, col) => {
                const text = cellText(row, col);
                const isTitle = row === 1 && col === 0;
                const isNumber = row >= FIRST_DATA_ROW && row <= LAST_DATA_ROW && col >= 2 && col <= 6;
                return (
                  <div
                    key={col}
                    className={cx(
                      styles.cell,
                      isTitle && styles.titleCell,
                      isNumber && styles.numCell,
                      row === 3 && col === 2 && styles.active,
                    )}
                  >
                    {text}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className={styles.status}>
        <span className={styles.sheetTabs}>
          <b>汇总</b>
          <span>部门</span>
          <span>项目</span>
          <span className={styles.addTab}>+</span>
        </span>
        <span className={styles.statusRight}>
          就绪 · 平均值: 0 · 计数: {BUDGET_ROWS.length} · 求和:{' '}
          {formatAmount(BUDGET_ROWS.reduce((sum, row) => sum + rowTotal(row.quarters), 0))}
        </span>
      </div>
    </div>
  );
}
