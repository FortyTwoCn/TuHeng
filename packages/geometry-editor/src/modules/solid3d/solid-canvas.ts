import type { ReconstructedSolid3D } from '@tuheng/geometry-core';
import {
  diffuse,
  shellOpacity,
  translucentHighlightOpacity,
  type SolidStyle,
  type SolidView,
} from './solid-view';
import { solidDepth, type SolidDepth } from './solid-depth';

/** The visibility mask clips a single fill of each physical surface, including its holes. */
function visibleRegions({ owners, width, height }: SolidDepth) {
  const paths = new Map<number, Path2D>();
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width;) {
      const from = x,
        id = owners[row + x++];
      while (x < width && owners[row + x] === id) x++;
      if (id < 0) continue;
      let path = paths.get(id);
      if (!path) {
        path = new Path2D();
        paths.set(id, path);
      }
      path.rect(from, y, x - from, 1);
    }
  }
  return paths;
}

export function paintSolidFallback(
  ctx: CanvasRenderingContext2D,
  solid: ReconstructedSolid3D,
  view: SolidView,
  style: SolidStyle,
  front = solidDepth(solid, view),
) {
  const colors = style.palette.solid;
  const translucent = style.transparent && !style.wireframe;
  function shell(back: boolean) {
    const mask = back ? solidDepth(solid, view, 'back') : front;
    for (const [id, visible] of visibleRegions(mask)) {
      const surface = solid.surfaces[id],
        selected = !translucent && style.highlighted.has(id);
      if (style.wireframe && !selected) continue;
      ctx.save();
      ctx.clip(visible);
      const shade = surface.normal ? diffuse(surface.normal) : 0.44;
      const alpha = shellOpacity(style, back);
      ctx.fillStyle = selected
        ? `hsl(${colors.highlight} / ${alpha})`
        : `hsl(${back ? colors.back : colors.front} ${colors.lightness + colors.lightRange * shade}% / ${alpha})`;
      if (surface.kind === 'PLANAR') {
        const outline = new Path2D();
        for (const ring of surface.boundaryLoops) {
          const a = view.points[ring[0]];
          outline.moveTo(a.x, a.y);
          for (const id of ring.slice(1)) {
            const p = view.points[id];
            outline.lineTo(p.x, p.y);
          }
          outline.closePath();
        }
        ctx.fill(outline, 'evenodd');
      } else ctx.fill(visible);
      ctx.restore();
    }
  }
  if (translucent) shell(true);
  shell(false);
  if (translucent && style.highlighted.size) {
    const covered = visibleRegions(solidDepth(solid, view, 'both', style.highlighted));
    const selection = new Path2D();
    for (const region of covered.values()) selection.addPath(region);
    ctx.fillStyle = `hsl(${colors.highlight} / ${translucentHighlightOpacity})`;
    ctx.fill(selection);
  }
  const { depths, width, height } = front;
  const visible = new Path2D(),
    hidden = new Path2D();
  for (const {
    vertices: [i, j],
  } of solid.surfaceEdges) {
    const a = view.points[i],
      b = view.points[j],
      dx = b.x - a.x,
      dy = b.y - a.y;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    let previous: Path2D | undefined;
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps,
        x = Math.floor(a.x + dx * t),
        y = Math.floor(a.y + dy * t);
      if (x < 0 || x >= width || y < 0 || y >= height) {
        previous = undefined;
        continue;
      }
      const z = a.depth + (b.depth - a.depth) * t,
        d = depths[y * width + x];
      const path = z + (view.depthExtent / Math.max(width, height)) * 1.5 >= d ? visible : hidden;
      if (path !== previous) path.moveTo(a.x + (dx * k) / steps, a.y + (dy * k) / steps);
      path.lineTo(a.x + (dx * (k + 1)) / steps, a.y + (dy * (k + 1)) / steps);
      previous = path;
    }
  }
  ctx.save();
  ctx.lineWidth = 1.15;
  ctx.strokeStyle = style.wireframe
    ? colors.wire
    : style.transparent
      ? colors.translucentEdge
      : colors.edge;
  if (style.transparent || style.wireframe) {
    ctx.globalAlpha = 0.38;
    ctx.stroke(hidden);
    ctx.globalAlpha = 1;
  }
  ctx.stroke(visible);
  ctx.restore();
}
