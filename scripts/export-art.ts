/**
 * 美术后处理（美术线 A2）：把 art/final/ 下的定稿原图导出成游戏用的 WebP，覆盖同名占位图。
 *
 * 用法：npm run art:export
 *
 * - 精灵（含 rc、LTS）、配饰、特效、道具图标：按透明通道裁到内容边界 → 等比缩放到留白以内
 *   → 居中放进 512×512 透明画布（03 文档 4.3 第 5 步、4.5）。
 * - 场景背景：填满后居中裁切到 1600×900，不带透明通道。
 * - 运行完打印检查报告；内容贴边、四角不透明的文件单独列出，只报告不修。
 *
 * 原图（art/final/**\/*.png）不进 git，只在本机，所以这个脚本只能在有原图的机器上跑。
 */
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'art', 'final');
const TARGET = join(ROOT, 'public', 'assets');

/** 精灵、配饰、特效的输出边长。 */
const SPRITE_SIZE = 512;
/** 内容四周留出的透明边距。 */
const SPRITE_PADDING = 24;
/** 透明度大于这个值才算内容，用来忽略抠图留下的几乎透明的杂点。 */
const ALPHA_THRESHOLD = 8;
/** 内容边界离原图边缘小于这个距离时报告，可能有肢体被画面裁掉。 */
const EDGE_WARN_PX = 2;

const BG_WIDTH = 1600;
const BG_HEIGHT = 900;

const WEBP_QUALITY = 90;
const WEBP_ALPHA_QUALITY = 100;

// TODO(规则待定): 基础立绘、rc、LTS 三个阶段之间的相对显示大小。03 文档 4.6 只说升阶
// 「可以比基础立绘大一些」，没给比例；这里三者各自缩放到画布内，不保留相对大小。

/** 一个源目录怎么处理。 */
interface Group {
  dir: 'creatures' | 'acc' | 'fx' | 'items' | 'skills' | 'npc' | 'badges' | 'bg';
  kind: 'sprite' | 'background';
}

const GROUPS: Group[] = [
  { dir: 'creatures', kind: 'sprite' },
  { dir: 'acc', kind: 'sprite' },
  { dir: 'fx', kind: 'sprite' },
  // 道具图标（捕获块 catch-{编号}），和配饰一样 512×512 透明底
  { dir: 'items', kind: 'sprite' },
  // 技能图标 {技能 id}、馆主立绘 {道馆 id}、道馆徽章 {道馆 id}（10 文档），都是 512×512 透明底
  { dir: 'skills', kind: 'sprite' },
  { dir: 'npc', kind: 'sprite' },
  { dir: 'badges', kind: 'sprite' },
  { dir: 'bg', kind: 'background' },
];

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ReportLine {
  file: string;
  source: string;
  box: string;
  scale: string;
  sizeKb: number;
  warnings: string[];
}

/** 透明度超过阈值的像素的外接矩形；整张都透明时返回 null。 */
function contentBox(data: Buffer, width: number, height: number): Box | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (data[row + x * 4 + 3] > ALPHA_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) {
    return null;
  }
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function alphaAt(data: Buffer, width: number, x: number, y: number): number {
  return data[(y * width + x) * 4 + 3];
}

async function exportSprite(src: string, out: string): Promise<Omit<ReportLine, 'file'>> {
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const warnings: string[] = [];

  const corners = [
    alphaAt(data, width, 0, 0),
    alphaAt(data, width, width - 1, 0),
    alphaAt(data, width, 0, height - 1),
    alphaAt(data, width, width - 1, height - 1),
  ];
  if (corners.some((alpha) => alpha > ALPHA_THRESHOLD)) {
    warnings.push(`四角不透明（alpha ${corners.join('/')}）`);
  }

  const box = contentBox(data, width, height);
  if (box === null) {
    throw new Error(`${src} 整张都是透明的`);
  }
  const edges: string[] = [];
  if (box.left < EDGE_WARN_PX) edges.push('左');
  if (box.top < EDGE_WARN_PX) edges.push('上');
  if (width - (box.left + box.width) < EDGE_WARN_PX) edges.push('右');
  if (height - (box.top + box.height) < EDGE_WARN_PX) edges.push('下');
  if (edges.length > 0) {
    warnings.push(`内容贴边（${edges.join('、')}）`);
  }

  // 长边缩放到留白以内；只按比例缩，不拉伸
  const inner = SPRITE_SIZE - SPRITE_PADDING * 2;
  const scale = inner / Math.max(box.width, box.height);
  const w = Math.max(1, Math.round(box.width * scale));
  const h = Math.max(1, Math.round(box.height * scale));

  const content = await sharp(data, { raw: { width, height, channels: 4 } })
    .extract(box)
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();

  await sharp({
    create: {
      width: SPRITE_SIZE,
      height: SPRITE_SIZE,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      {
        input: content,
        left: Math.round((SPRITE_SIZE - w) / 2),
        top: Math.round((SPRITE_SIZE - h) / 2),
      },
    ])
    .webp({ quality: WEBP_QUALITY, alphaQuality: WEBP_ALPHA_QUALITY })
    .toFile(out);

  return {
    source: `${width}×${height}`,
    box: `${box.width}×${box.height}@${box.left},${box.top}`,
    scale: scale.toFixed(3),
    sizeKb: statSync(out).size / 1024,
    warnings,
  };
}

async function exportBackground(src: string, out: string): Promise<Omit<ReportLine, 'file'>> {
  const meta = await sharp(src).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  await sharp(src)
    .resize(BG_WIDTH, BG_HEIGHT, { fit: 'cover', position: 'centre', kernel: 'lanczos3' })
    .removeAlpha()
    .webp({ quality: WEBP_QUALITY })
    .toFile(out);
  const scale = Math.max(BG_WIDTH / width, BG_HEIGHT / height);
  return {
    source: `${width}×${height}`,
    box: '填满后居中裁切',
    scale: scale.toFixed(3),
    sizeKb: statSync(out).size / 1024,
    warnings: [],
  };
}

async function main(): Promise<void> {
  if (!existsSync(SOURCE)) {
    throw new Error(`找不到 ${SOURCE}：原图不进 git，要在有原图的机器上运行`);
  }

  const report: ReportLine[] = [];
  for (const group of GROUPS) {
    const srcDir = join(SOURCE, group.dir);
    if (!existsSync(srcDir)) {
      console.warn(`跳过 ${group.dir}：没有源目录`);
      continue;
    }
    const outDir = join(TARGET, group.dir);
    mkdirSync(outDir, { recursive: true });

    const files = readdirSync(srcDir)
      .filter((name) => extname(name).toLowerCase() === '.png')
      .sort();
    for (const name of files) {
      const src = join(srcDir, name);
      const out = join(outDir, `${basename(name, extname(name))}.webp`);
      const line =
        group.kind === 'sprite' ? await exportSprite(src, out) : await exportBackground(src, out);
      report.push({ file: `${group.dir}/${name}`, ...line });
    }
  }

  console.log('\n文件\t源尺寸\t内容边界\t缩放\t输出 KB');
  for (const line of report) {
    console.log(
      `${line.file}\t${line.source}\t${line.box}\t${line.scale}\t${line.sizeKb.toFixed(1)}`,
    );
  }

  const flagged = report.filter((line) => line.warnings.length > 0);
  console.log(`\n共导出 ${report.length} 个文件。可疑 ${flagged.length} 个：`);
  for (const line of flagged) {
    console.log(`  ${line.file}：${line.warnings.join('；')}`);
  }

  const totalKb = report.reduce((sum, line) => sum + line.sizeKb, 0);
  console.log(`\n输出总体积 ${(totalKb / 1024).toFixed(2)} MB`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
