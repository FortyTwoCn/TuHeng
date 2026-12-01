import type { AuxiliaryPlane } from '@tuheng/geometry-core';
import type { SolidDepth } from './solid-depth';
import type { Point3, ScreenPoint } from './scene-camera';
import type { SceneColors } from './scene-theme';
import { sceneInk, type Source } from './scene-ink';

/** A projector leaves its auxiliary plane. Compare its own interpolated depth with the shell. */
export function paintSolidProjectors(
  ctx: CanvasRenderingContext2D,
  planes: AuxiliaryPlane[],
  at: (p: Point3) => ScreenPoint,
  palette: SceneColors,
  highlighted: (sources: Source[]) => boolean,
  mask: SolidDepth,
  front: boolean,
) {
  const { dot, label } = sceneInk(ctx, palette.spatial.halo);
  const visible = (x: number, y: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    return (
      i >= 0 &&
      j >= 0 &&
      i < mask.width &&
      j < mask.height &&
      z + 1e-6 >= mask.depths[j * mask.width + i]
    );
  };
  ctx.save();
  for (const plane of planes)
    for (const foot of plane.feet) {
      const a = at(foot.point),
        b = at(foot.foot),
        active = highlighted(foot.sources);
      const dx = b.x - a.x,
        dy = b.y - a.y,
        dz = b.depth - a.depth;
      const length = Math.hypot(dx, dy),
        steps = Math.max(1, Math.ceil(length));
      ctx.strokeStyle = active ? palette.spatial.linked : palette.spatial.auxiliary;
      ctx.lineWidth = active ? 2 : 1.2;
      ctx.setLineDash([4, 4]);
      let start = -1;
      for (let i = 0; i <= steps; i++) {
        const t = (i + 0.5) / steps;
        const drawn = i < steps && visible(a.x + dx * t, a.y + dy * t, a.depth + dz * t) === front;
        if (drawn && start < 0) start = i;
        if (!drawn && start >= 0) {
          ctx.lineDashOffset = (length * start) / steps;
          ctx.beginPath();
          ctx.moveTo(a.x + (dx * start) / steps, a.y + (dy * start) / steps);
          ctx.lineTo(a.x + (dx * i) / steps, a.y + (dy * i) / steps);
          ctx.stroke();
          start = -1;
        }
      }
      if (foot.name && visible(a.x, a.y, a.depth) === front) {
        ctx.setLineDash([]);
        const color = active ? palette.spatial.linked : palette.spatial.projected;
        dot(a, color, 4);
        label(a, foot.name, color, 13, 6, -6);
      }
    }
  ctx.restore();
}
