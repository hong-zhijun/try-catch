import { theme } from '../../ui/theme';
import { FX_DEPTH, tweenAsync, type FxContext, type FxSpec } from './context';
import { paintOf } from './paint';
import { skillTextureKey } from './texture';

/** 压暗的遮罩：墨色，最深 0.45（K7）。 */
const OVERLAY_ALPHA = 0.45;
/**
 * 图标的边长和中心高度，都是相对画面高度。技能名在图标下面，隔一小段距离。
 * TODO(规则待定): 图标的大小、位置和技能名的间距是我目测定的，文档只写了「画面中央」「下面一行」。
 */
const ICON_RATIO = 0.36;
const ICON_Y_RATIO = 0.42;
const NAME_GAP_RATIO = 0.06;
/** 图标从 1.6 倍砸到 1 倍（K7：像盖章一样砸下来），停住时歪 −8°。 */
const SLAM_FROM = 1.6;
const TILT_DEG = -8;
/** 时长的分配（03 文档、K7）：前 25% 砸下，中间停住，最后 25% 一起淡出。 */
const SLAM_SHARE = 0.25;
const FADE_SHARE = 0.25;

/**
 * 必杀演出（K7）：画面压暗，技能图标在画面中央像盖章一样砸下（1.6 倍缩到 1 倍，歪 −8°），
 * 下面一行用手写字体写技能名；停住，最后一起淡出（默认 900ms）。图标没有贴图时只写技能名。
 * 不是粒子，不占粒子预算；低画质照播。K9 的缩短由调用方改 durationMs。
 */
export async function playCutin(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene } = ctx;
  const width = scene.scale.width;
  const height = scene.scale.height;
  const centerX = width / 2;
  const key = skillTextureKey(ctx.skill.id);
  const hasIcon = scene.textures.exists(key);
  const iconPx = height * ICON_RATIO;
  const iconY = height * ICON_Y_RATIO;
  const nameY = hasIcon ? iconY + iconPx / 2 + height * NAME_GAP_RATIO : height / 2;

  const overlay = scene.add
    // 填充不透明度给 1，整体透明度由 apply 里的 setAlpha 控制（填充给 0 的话 setAlpha 怎么调都看不见）
    .rectangle(centerX, height / 2, width, height, paintOf('ink').num, 1)
    .setAlpha(0)
    .setDepth(FX_DEPTH.cutin);
  const icon = hasIcon ? scene.add.image(centerX, iconY, key).setDepth(FX_DEPTH.cutin) : null;
  const name = scene.add
    .text(centerX, nameY, ctx.skill.name, {
      fontFamily: theme['--font-hand'],
      fontSize: theme['--fs-30'],
      color: theme['--c-sheet'],
    })
    .setOrigin(0.5)
    .setDepth(FX_DEPTH.cutin);

  const progress = { t: 0 };
  const apply = (): void => {
    const t = progress.t;
    // slam：0 → 1，前 25% 砸下；fade：中途到最后 25% 一起淡出
    const slam = Math.min(1, t / SLAM_SHARE);
    const fade = t > 1 - FADE_SHARE ? (1 - t) / FADE_SHARE : 1;
    const drop = 1 - slam;
    const size = iconPx * (1 + (SLAM_FROM - 1) * drop * drop);
    overlay.setAlpha(OVERLAY_ALPHA * slam * fade);
    icon
      ?.setDisplaySize(size, size)
      .setAngle(TILT_DEG)
      .setAlpha(slam * fade);
    name.setAlpha(slam * fade);
  };
  apply();

  await tweenAsync(
    scene,
    { targets: progress, t: 1, duration: spec.durationMs, ease: 'Linear', onUpdate: apply },
    () => {
      overlay.destroy();
      icon?.destroy();
      name.destroy();
    },
  );
}
