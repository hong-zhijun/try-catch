/**
 * 生成占位图：每只精灵一张，每个地点一张场景背景（天台另有夜晚的）。
 *
 * 用法：npm run gen:placeholders
 * 已存在的文件会跳过，加 --force 才覆盖。正式美术直接覆盖同名文件即可。
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { creatures } from '../src/data/creatures';
import { locations } from '../src/data/locations';
import type { FamilyId } from '../src/data/types';
import { familyColor, placeholderPalette, theme } from '../src/ui/theme';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CREATURE_DIR = join(ROOT, 'public', 'assets', 'creatures');
const BG_DIR = join(ROOT, 'public', 'assets', 'bg');
const force = process.argv.includes('--force');

const SPRITE_SIZE = 512;
const BG_WIDTH = 1600;
const BG_HEIGHT = 900;

/** 颜色和白色按比例混合，返回 #RRGGBB。 */
function mixWithWhite(hex: string, share: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (shift: number): number => {
    const c = (n >> shift) & 0xff;
    return Math.round(c * share + 255 * (1 - share));
  };
  const toHex = (v: number): string => v.toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(channel(16))}${toHex(channel(8))}${toHex(channel(0))}`;
}

/** 精灵占位图：族群色圆形、墨色描边、右下内侧阴影（同样张的 .ph），中间是白色粗体编号。 */
function creatureSvg(id: string, family: FamilyId): string {
  const fill = familyColor[family];
  const ink = theme['--c-ink'];
  const white = theme['--c-sheet'];
  const shade = placeholderPalette.shade;
  // 阴影 = 内圆 减去 向左上偏移 (-8, -10) 后的内圆，即右下角的一弯月牙
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SPRITE_SIZE}" height="${SPRITE_SIZE}" viewBox="0 0 ${SPRITE_SIZE} ${SPRITE_SIZE}">
  <defs><clipPath id="body"><circle cx="256" cy="256" r="212"/></clipPath></defs>
  <circle cx="256" cy="256" r="212" fill="${fill}"/>
  <path clip-path="url(#body)" fill="${shade}" fill-opacity="0.13" fill-rule="evenodd" d="M0 0H512V512H0Z M248 34A212 212 0 1 0 248 458A212 212 0 1 0 248 34Z"/>
  <circle cx="256" cy="256" r="216" fill="none" stroke="${ink}" stroke-width="8"/>
  <text x="256" y="298" text-anchor="middle" font-family='${theme['--font-num']}' font-weight="700" font-size="140" fill="${white}">${id}</text>
</svg>`;
}

/** 场景背景占位图：地点主族群色与白色按 15% : 85% 混合为底色，下方 38% 叠一条 6% 黑色地面带。 */
function backgroundSvg(name: string, base: string, night: boolean): string {
  const text = night ? theme['--c-sheet'] : theme['--c-ink'];
  const textOpacity = night ? 0.6 : 0.3;
  const groundY = Math.round(BG_HEIGHT * 0.62);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BG_WIDTH}" height="${BG_HEIGHT}" viewBox="0 0 ${BG_WIDTH} ${BG_HEIGHT}">
  <rect width="${BG_WIDTH}" height="${BG_HEIGHT}" fill="${base}"/>
  <rect y="${groundY}" width="${BG_WIDTH}" height="${BG_HEIGHT - groundY}" fill="${placeholderPalette.shade}" fill-opacity="0.06"/>
  <text x="${BG_WIDTH / 2}" y="400" text-anchor="middle" font-family='${theme['--font-num']}' font-weight="700" font-size="96" fill="${text}" fill-opacity="${textOpacity}">${name}</text>
  <text x="${BG_WIDTH / 2}" y="470" text-anchor="middle" font-family='${theme['--font-body']}' font-size="36" fill="${text}" fill-opacity="${textOpacity}">占位背景 ${BG_WIDTH}×${BG_HEIGHT}</text>
</svg>`;
}

interface Job {
  path: string;
  svg: string;
  width: number;
  height: number;
}

async function render(job: Job): Promise<'written' | 'skipped'> {
  if (existsSync(job.path) && !force) {
    return 'skipped';
  }
  const buffer = await sharp(Buffer.from(job.svg), { density: 72 })
    .resize(job.width, job.height)
    .webp({ quality: 90 })
    .toBuffer();
  writeFileSync(job.path, buffer);
  return 'written';
}

async function main(): Promise<void> {
  mkdirSync(CREATURE_DIR, { recursive: true });
  mkdirSync(BG_DIR, { recursive: true });

  const creatureJobs: Job[] = creatures.map((c) => ({
    path: join(CREATURE_DIR, `${c.id}.webp`),
    svg: creatureSvg(c.id, c.family),
    width: SPRITE_SIZE,
    height: SPRITE_SIZE,
  }));

  const bgJobs: Job[] = Object.values(locations).flatMap((loc) => {
    const day: Job = {
      path: join(BG_DIR, `${loc.background}.webp`),
      svg: backgroundSvg(
        loc.background,
        mixWithWhite(familyColor[loc.mainFamilies[0]], 0.15),
        false,
      ),
      width: BG_WIDTH,
      height: BG_HEIGHT,
    };
    if (!loc.nightBackground) return [day];
    const night: Job = {
      path: join(BG_DIR, `${loc.nightBackground}.webp`),
      svg: backgroundSvg(loc.nightBackground, placeholderPalette.night, true),
      width: BG_WIDTH,
      height: BG_HEIGHT,
    };
    return [day, night];
  });

  const sprites = await renderAll(creatureJobs);
  const backgrounds = await renderAll(bgJobs);

  console.log(`精灵 ${creatureJobs.length} 张：生成 ${sprites.written}，跳过 ${sprites.skipped}`);
  console.log(`背景 ${bgJobs.length} 张：生成 ${backgrounds.written}，跳过 ${backgrounds.skipped}`);
  if (!force && sprites.skipped + backgrounds.skipped > 0) {
    console.log('已存在的文件保持不变；需要覆盖时加 --force');
  }
}

async function renderAll(jobs: Job[]): Promise<{ written: number; skipped: number }> {
  const result = { written: 0, skipped: 0 };
  for (const job of jobs) {
    const outcome = await render(job);
    result[outcome] += 1;
  }
  return result;
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
