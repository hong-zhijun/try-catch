import type { ReactNode } from 'react';
import type { LocationId } from '../../../data/types';
import { cx } from '../../cx';
import styles from './FloorPlan.module.css';
import type { PlanBox } from './plan-geometry';

/*
 * 通用平面图里每个地点的线描小物件（E1 第 4.2 节：按地点主题，直线、矩形、圆、路径为主，不用图片和文字）。
 * 坐标是房间里的局部坐标：原点在房间左上角，房间宽 370、高 200–210。要避开：
 *   房间名（左上角，y < 42）、状态文字（左下角，y > 170）、红笔圈（右侧中间，x 244–340、y 64–140）。
 * 所以物件大多画在 x 16–232、y 48–158 的左边区域。
 * 整组包在 .furn 里（墨线）；细线用 .thin，虚线用 .dash，实心块用 .solid，淡色块用 .solidSoft。
 */

type Sketch = () => ReactNode;

/** 椭圆（午睡舱用）：两段半圆弧拼成的 path。 */
function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
}

/** 墓碑（注释墓园用）：宽 32 的圆顶矩形，底边在 base，顶端高出底边 height。 */
function tomb(x: number, base: number, height: number): string {
  const shoulder = base - height + 16;
  return `M${x} ${base}V${shoulder}A16 16 0 0 1 ${x + 32} ${shoulder}V${base}Z`;
}

/** 拼图块（插件市场的摊位）：40 × 30，上边和右边各凸一个圆头，原点在左上角。 */
const PUZZLE = 'M0 0H14A6 6 0 0 1 26 0H40V11A4 4 0 0 1 40 19V30H0Z';

/** 每个地点的画法，按地点编号查表。没有写的地点不画小物件。 */
const SKETCHES: Partial<Record<LocationId, Sketch>> = {
  // 编辑区：几行代码加一根竖光标
  editor: () => (
    <>
      <path className={styles.thin} d="M34 62H150 M50 80H170 M50 98H120 M34 116H96 M50 134H140" />
      <path className={styles.thin} d="M24 52V144" />
      <rect className={styles.solid} x="177" y="70" width="3" height="20" />
    </>
  ),

  // 终端：窗口框，两道提示符折线（> 加下划线、> 加方块光标）
  terminal: () => (
    <>
      <rect x="18" y="48" width="212" height="108" rx="6" />
      <path className={styles.thin} d="M18 64H230" />
      <circle className={styles.solid} cx="30" cy="56" r="2.5" />
      <circle className={styles.solid} cx="39" cy="56" r="2.5" />
      <circle className={styles.solid} cx="48" cy="56" r="2.5" />
      <path d="M38 86L48 94L38 102" />
      <path className={styles.thin} d="M56 102H100" />
      <path d="M38 118L48 126L38 134" />
      <rect className={styles.solid} x="56" y="118" width="10" height="16" />
    </>
  ),

  // 调试器：三个断点圆点、停在中间那行的高亮、一条走向的箭头路径
  debugger: () => (
    <>
      <rect className={styles.solidSoft} x="44" y="92" width="142" height="16" />
      <path className={styles.thin} d="M46 70H150 M46 100H170 M46 130H128" />
      <circle className={styles.solid} cx="30" cy="70" r="5" />
      <circle className={styles.solid} cx="30" cy="100" r="5" />
      <circle className={styles.solid} cx="30" cy="130" r="5" />
      <path className={cx(styles.thin, styles.dash)} d="M196 64H216V140H200" />
      <path className={styles.thin} d="M206 134L199 140L206 146" />
    </>
  ),

  // 插件市场：三个拼图块形的摊位，挂一串彩旗
  'plugin-market': () => (
    <>
      <path className={styles.thin} d="M24 70Q104 92 184 70" />
      <path d="M58 78H70L64 89Z M98 81H110L104 92Z M138 78H150L144 89Z" />
      <path className={styles.solidSoft} d={PUZZLE} transform="translate(30 112)" />
      <path d={PUZZLE} transform="translate(84 112)" />
      <path className={styles.solidSoft} d={PUZZLE} transform="translate(138 112)" />
    </>
  ),

  // 控制台：一层层日志横条，实心是报错、淡色是警告、空心是信息；右边一条滚动条
  'devtools-console': () => (
    <>
      <rect className={styles.solid} x="30" y="56" width="120" height="8" rx="2" />
      <rect className={styles.solidSoft} x="30" y="72" width="150" height="8" rx="2" />
      <rect x="30" y="88" width="96" height="8" rx="2" />
      <rect className={styles.solid} x="30" y="104" width="136" height="8" rx="2" />
      <rect className={styles.solidSoft} x="30" y="120" width="110" height="8" rx="2" />
      <rect x="30" y="136" width="158" height="8" rx="2" />
      <path className={styles.thin} d="M224 50V158" />
      <rect className={styles.solid} x="221" y="92" width="6" height="30" rx="3" />
    </>
  ),

  // 标签页海：一串梯形标签漂在水面上，下面两道波浪线
  'tab-sea': () => (
    <>
      {[26, 78, 130, 182].map((x, i) => (
        <path
          key={x}
          className={i % 2 === 0 ? styles.solidSoft : undefined}
          d="M0 20L8 0H36L44 20Z"
          transform={`translate(${x} 72)`}
        />
      ))}
      <path className={styles.thin} d="M18 112q12-8 24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0" />
      <path className={styles.thin} d="M30 126q12-8 24 0t24 0t24 0t24 0t24 0t24 0t24 0" />
    </>
  ),

  // 缓存仓库：三层货架，上面摆着缓存方块，还有一只曲奇罐
  cache: () => (
    <>
      <path d="M24 58V152M200 58V152M24 84H200M24 118H200M24 152H200" />
      <rect className={styles.solidSoft} x="30" y="58" width="22" height="26" rx="2" />
      <rect x="60" y="62" width="20" height="22" rx="2" />
      <rect className={styles.solidSoft} x="88" y="58" width="24" height="26" rx="2" />
      <rect className={styles.solidSoft} x="30" y="92" width="22" height="26" rx="2" />
      <rect x="60" y="96" width="20" height="22" rx="2" />
      <rect className={styles.solidSoft} x="146" y="94" width="36" height="24" rx="2" />
      <rect className={styles.solidSoft} x="30" y="126" width="52" height="26" rx="2" />
      <rect x="96" y="132" width="20" height="20" rx="2" />
      <rect x="150" y="62" width="18" height="22" rx="3" />
      <rect x="147" y="58" width="24" height="5" rx="2" />
    </>
  ),

  // 404 荒原：几道裂缝折线，一座断掉的桥，桥下垂着断链，半空里还飘着一截桥面
  'page-404': () => (
    <>
      <path className={styles.thin} d="M36 52L46 68L36 80L50 96L42 104" />
      <path className={styles.thin} d="M140 52L150 66L140 78L152 92" />
      <path className={styles.thin} d="M176 150L188 142L198 148L210 140" />
      <rect x="24" y="118" width="80" height="10" />
      <rect x="150" y="118" width="70" height="10" />
      <path className={styles.thin} d="M104 128V140M150 128V140" />
      <path className={cx(styles.thin, styles.dash)} d="M104 123Q127 146 150 123" />
      <rect x="176" y="76" width="30" height="8" transform="rotate(-18 191 80)" />
    </>
  ),

  // 容器码头：一摞集装箱，右边一台吊臂（吊着一只箱子）
  'container-port': () => (
    <>
      <rect className={styles.solidSoft} x="28" y="124" width="48" height="26" />
      <rect x="80" y="124" width="48" height="26" />
      <path className={styles.thin} d="M92 124V150M104 124V150M116 124V150" />
      <rect x="28" y="98" width="48" height="26" />
      <path className={styles.thin} d="M40 98V124M52 98V124M64 98V124" />
      <rect className={styles.solid} x="54" y="72" width="48" height="26" />
      <path d="M186 150V52M146 52H212 M146 52V88" />
      <rect className={styles.solid} x="178" y="144" width="16" height="12" />
      <rect className={styles.solidSoft} x="134" y="96" width="24" height="14" />
    </>
  ),

  // 消息队列：一条传送带，上面排着几个信封
  'message-queue': () => (
    <>
      <rect x="24" y="124" width="200" height="24" rx="12" />
      <circle cx="36" cy="136" r="7" />
      <circle cx="212" cy="136" r="7" />
      {[56, 108, 160].map((x) => (
        <g key={x}>
          <rect className={styles.solidSoft} x={x} y="106" width="30" height="18" rx="2" />
          <path className={styles.thin} d={`M${x} 106L${x + 15} 116L${x + 30} 106`} />
        </g>
      ))}
    </>
  ),

  // 数据库深井：同心圆的井口，旁边两个数据块用一根线连着
  database: () => (
    <>
      <circle cx="126" cy="108" r="48" />
      <circle className={styles.thin} cx="126" cy="108" r="34" />
      <circle className={styles.solidSoft} cx="126" cy="108" r="20" />
      <circle className={styles.solid} cx="126" cy="108" r="5" />
      <rect className={styles.solidSoft} x="190" y="72" width="14" height="14" rx="2" />
      <rect x="190" y="126" width="14" height="14" rx="2" />
      <path className={styles.thin} d="M197 86V126" />
    </>
  ),

  // 负载均衡塔：一座格架塔，塔顶几道虚线放射到四台服务器
  'load-balancer': () => (
    <>
      <path d="M110 58L92 150H128Z" />
      <path className={styles.thin} d="M101 112H119 M98 128H122 M104 96H116" />
      <circle className={styles.solid} cx="110" cy="50" r="4" />
      <path
        className={cx(styles.thin, styles.dash)}
        d="M110 54L58 58M110 54L162 58M110 54L62 112M110 54L158 112"
      />
      <circle cx="56" cy="58" r="7" />
      <circle cx="164" cy="58" r="7" />
      <circle cx="60" cy="112" r="7" />
      <circle cx="160" cy="112" r="7" />
    </>
  ),

  // 开放工位：一张长桌配八把椅子，圆形绿植，墙上几张便利贴
  'open-office': () => (
    <>
      <rect x="40" y="96" width="150" height="26" />
      <path className={styles.thin} d="M52 122V132M178 122V132" />
      {[64, 104, 144, 184].map((x) => (
        <g key={x}>
          <circle cx={x} cy="84" r="7" />
          <circle cx={x} cy="134" r="7" />
        </g>
      ))}
      <circle className={styles.solidSoft} cx="214" cy="76" r="12" />
      <rect x="206" y="88" width="16" height="12" rx="2" />
      <rect className={styles.solidSoft} x="126" y="52" width="16" height="16" />
      <rect className={styles.solidSoft} x="150" y="50" width="16" height="16" />
      <rect className={styles.solidSoft} x="172" y="54" width="16" height="16" />
    </>
  ),

  // 路演厅：一块发光的幕布，两侧的聚光灯，小舞台前两排空椅子
  roadshow: () => (
    <>
      <rect className={styles.solidSoft} x="56" y="50" width="130" height="50" />
      <circle className={styles.solid} cx="40" cy="52" r="4" />
      <circle className={styles.solid} cx="202" cy="52" r="4" />
      <path className={cx(styles.thin, styles.dash)} d="M40 56L56 104M202 56L186 104" />
      <rect x="44" y="106" width="154" height="12" />
      {[40, 62, 84, 106, 128, 150, 172].map((x) => (
        <g key={x}>
          <rect x={x} y="128" width="14" height="10" rx="2" />
          <rect x={x} y="146" width="14" height="10" rx="2" />
        </g>
      ))}
    </>
  ),

  // 午睡舱：三个蛋形舱排成一排，舱顶各一盏小灯，中间那个有人在睡
  'nap-pod': () => (
    <>
      <path d={ellipse(62, 110, 24, 42)} />
      <path className={styles.solidSoft} d={ellipse(122, 110, 24, 42)} />
      <path d={ellipse(182, 110, 24, 42)} />
      <circle className={styles.solid} cx="62" cy="56" r="3" />
      <circle className={styles.solid} cx="122" cy="56" r="3" />
      <circle className={styles.solid} cx="182" cy="56" r="3" />
    </>
  ),

  // 零食吧：一条吧台，台面上一台咖啡机和一个果盘，前面三把圆凳
  'snack-bar': () => (
    <>
      <rect className={styles.solid} x="36" y="92" width="158" height="8" />
      <rect x="44" y="100" width="142" height="22" />
      <path className={styles.thin} d="M80 100V122M116 100V122M152 100V122" />
      <rect x="60" y="70" width="22" height="22" rx="3" />
      <path className={styles.thin} d="M71 92V98" />
      <circle className={styles.solid} cx="71" cy="78" r="2.5" />
      <path d="M146 76H180Q176 92 163 92Q150 92 146 76Z" />
      <circle className={styles.solidSoft} cx="156" cy="72" r="6" />
      <circle className={styles.solidSoft} cx="170" cy="70" r="6" />
      {[62, 112, 162].map((x) => (
        <g key={x}>
          <circle cx={x} cy="144" r="9" />
          <path className={styles.thin} d={`M${x} 153V158`} />
        </g>
      ))}
    </>
  ),

  // COBOL 金库：圆形金库门（轮盘、四根辐条），右边一排机柜，柜门上有指示灯
  'cobol-vault': () => (
    <>
      <circle cx="72" cy="112" r="38" />
      <circle className={styles.thin} cx="72" cy="112" r="26" />
      <circle className={styles.solid} cx="72" cy="112" r="6" />
      <path className={styles.thin} d="M72 86V98M72 126V138M46 112H58M86 112H98" />
      {[132, 160, 188].map((x) => (
        <g key={x}>
          <rect x={x} y="84" width="22" height="58" rx="2" />
          <circle className={styles.solid} cx={x + 11} cy="94" r="2.5" />
          <path
            className={styles.thin}
            d={`M${x + 5} 106H${x + 17}M${x + 5} 114H${x + 17}M${x + 5} 122H${x + 17}`}
          />
        </g>
      ))}
    </>
  ),

  // 文档废墟：倒下的书架（书脊朝上），地上散着几张纸
  'doc-ruins': () => (
    <>
      <g transform="rotate(-12 90 118)">
        <rect x="30" y="108" width="124" height="18" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <rect
            key={i}
            className={styles.solidSoft}
            x={36 + i * 15}
            y="111"
            width="9"
            height={i % 2 === 0 ? 12 : 14}
          />
        ))}
      </g>
      {[
        { x: 136, y: 128, a: 14 },
        { x: 166, y: 134, a: -10 },
        { x: 188, y: 120, a: 22 },
      ].map(({ x, y, a }) => (
        <g key={x} transform={`translate(${x} ${y}) rotate(${a})`}>
          <rect className={styles.solidSoft} width="20" height="24" />
          <path className={styles.thin} d="M4 7H16M4 13H16M4 19H12" />
        </g>
      ))}
    </>
  ),

  // 注释墓园：三块墓碑（圆顶矩形，上面刻着几道字线），天上一弯月亮
  'comment-graveyard': () => (
    <>
      <path className={styles.solidSoft} d={tomb(40, 150, 56)} />
      <path d={tomb(92, 150, 44)} />
      <path d={tomb(144, 150, 60)} />
      <path className={styles.thin} d="M48 118H64M48 126H64M100 116H116M152 112H168M152 120H168" />
      <path className={styles.thin} d="M24 150H220" />
      <path className={styles.solidSoft} d="M214 48A14 14 0 0 0 214 76A20 20 0 0 1 214 48Z" />
    </>
  ),

  // 单体核心：中间一块大方碑，几根线缆从它身上伸出去，连到四个接口
  'monolith-core': () => (
    <>
      <rect className={styles.solidSoft} x="84" y="58" width="48" height="100" />
      <path className={styles.thin} d="M84 80H132M84 138H132" />
      <path
        className={styles.thin}
        d="M132 82C160 82 166 112 202 112M84 96C64 96 56 120 30 120M132 128C168 128 172 146 214 146M84 122C72 122 66 146 44 150"
      />
      <circle className={styles.solid} cx="202" cy="112" r="4" />
      <circle className={styles.solid} cx="30" cy="120" r="4" />
      <circle className={styles.solid} cx="214" cy="146" r="4" />
      <circle className={styles.solid} cx="44" cy="150" r="4" />
    </>
  ),
};

/**
 * 通用平面图里一个房间的线描小物件：按地点编号查表，平移到房间的左上角。
 * 没有画法的地点不画，房间的框、名字、状态和红笔圈仍由 AreaPlan 负责。
 */
export function RoomSketch({ location, box }: { location: LocationId; box: PlanBox }) {
  const draw = SKETCHES[location];
  if (draw === undefined) {
    return null;
  }
  return (
    <g className={styles.furn} transform={`translate(${box.x} ${box.y})`}>
      {draw()}
    </g>
  );
}
