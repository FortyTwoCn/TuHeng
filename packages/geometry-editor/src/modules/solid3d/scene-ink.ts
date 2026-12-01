import type { ScreenPoint } from './scene-camera';
import type { LinkedFace } from './useSolidPreview';
export type Source = { viewId: string; entityId?: string };
export type Target = {
  points: ScreenPoint[];
  sources: Source[];
  surfaceIds?: number[];
  shape: 'point' | 'segment' | 'face';
};
export const meanDepth = (points: ScreenPoint[]) =>
  points.reduce((sum, p) => sum + p.depth, 0) / points.length;

export function sceneInk(ctx: CanvasRenderingContext2D, halo: string) {
  function path(points: ScreenPoint[], fill: string | undefined, stroke: string, size: number) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = size;
    ctx.stroke();
  }
  function label(point: ScreenPoint, text: string, color: string, size: number, dx = 0, dy = 0) {
    ctx.font = '600 ' + size + 'px system-ui, sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = halo;
    ctx.strokeText(text, point.x + dx, point.y + dy);
    ctx.fillStyle = color;
    ctx.fillText(text, point.x + dx, point.y + dy);
  }
  function dot(point: ScreenPoint, color: string, size: number) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, size, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = halo;
    ctx.lineWidth = 1.35;
    ctx.stroke();
  }
  return { path, label, dot };
}
function hit(target: Target, x: number, y: number) {
  const [a, b] = target.points;
  if (target.shape === 'point') {
    const distance = Math.hypot(a.x - x, a.y - y);
    if (distance <= 9) return { rank: 2, distance, depth: a.depth };
    return;
  }
  if (target.shape === 'segment') {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 0;
    const distance = Math.hypot(a.x + t * dx - x, a.y + t * dy - y);
    if (distance <= 6) return { rank: 1, distance, depth: a.depth + t * (b.depth - a.depth) };
    return;
  }
  let inside = false;
  for (const [i, p] of target.points.entries()) {
    const q = target.points[(i + 1) % target.points.length];
    if (p.y > y !== q.y > y && x < p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y)) inside = !inside;
  }
  if (!inside) return;
  for (const c of target.points.slice(2)) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y,
      det = dx * cy - dy * cx;
    if (Math.abs(det) < 1e-8) continue;
    const u = ((x - a.x) * cy - (y - a.y) * cx) / det,
      v = (dx * (y - a.y) - dy * (x - a.x)) / det;
    return {
      rank: 0,
      distance: 0,
      depth: a.depth + u * (b.depth - a.depth) + v * (c.depth - a.depth),
    };
  }
}

/** A labeled point can be picked on its supporting surface. Coincident features
 * of the same dimension are resolved at the actual pointer depth. */
export function pickSpatialFeature(
  targets: Target[],
  x: number,
  y: number,
): LinkedFace | undefined {
  let best: ReturnType<typeof hit>, picked: Target | undefined;
  for (const target of targets) {
    if (!target.sources.length) continue;
    const h = hit(target, x, y);
    if (!h) continue;
    if (
      !best ||
      h.rank > best.rank ||
      (h.rank === best.rank &&
        (h.distance < best.distance - 0.25 ||
          (Math.abs(h.distance - best.distance) <= 0.25 && h.depth >= best.depth)))
    ) {
      best = h;
      picked = target;
    }
  }
  if (!picked) return;
  const [source] = picked.sources;
  const entityIds = [...new Set(picked.sources.flatMap((s) => (s.entityId ? [s.entityId] : [])))];
  return entityIds.length ? { ...source, entityIds, surfaceIds: picked.surfaceIds } : source;
}
