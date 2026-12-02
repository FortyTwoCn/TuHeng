/* 直线与有限线段共用起点和方向参数，有限段的取值区间为 [0, 1]。 */
import type { GeometryDocument, GeometryEntity, Vec2 } from '@tuheng/contracts';
import { add, sub, scale, dot, cross, point, distance } from '../vectors';

export function lineGeometry(doc: GeometryDocument, e: GeometryEntity) {
  if (e.kind === 'line') return { a: e.anchor, d: e.direction, finite: false };
  if (e.kind === 'segment') {
    const a = point(doc, e.startPoint);
    return { a, d: sub(point(doc, e.endPoint), a), finite: true };
  }
  throw new Error('请选择线段或辅助线');
}
export type LineGeometry = ReturnType<typeof lineGeometry>;
export function foot(p: Vec2, line: LineGeometry): Vec2 {
  let t = dot(sub(p, line.a), line.d) / dot(line.d, line.d);
  if (line.finite) t = Math.max(0, Math.min(1, t));
  return add(line.a, scale(line.d, t));
}
// Imported paths can contain repeated vertices.
export function nearestOnPath(p: Vec2, path: Vec2[]) {
  let nearest = path[0],
    gap = nearest ? distance(p, nearest) : Infinity;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      d = sub(path[i], a);
    const q = dot(d, d) > 1e-16 ? foot(p, { a, d, finite: true }) : a;
    const next = distance(p, q);
    if (next < gap) {
      nearest = q;
      gap = next;
    }
  }
  return { position: nearest, gap };
}
export const distanceToPath = (p: Vec2, path: Vec2[]) => nearestOnPath(p, path).gap;

export function intersect(a: LineGeometry, b: LineGeometry): Vec2 | null {
  const denominator = cross(a.d, b.d);
  if (Math.abs(denominator) < 1e-9) return null;
  const delta = sub(b.a, a.a),
    t = cross(delta, b.d) / denominator,
    u = cross(delta, a.d) / denominator;
  if (!containsLineParameter(a, t) || !containsLineParameter(b, u)) return null;
  return add(a.a, scale(a.d, t));
}

export function containsLineParameter(line: LineGeometry, parameter: number) {
  return !line.finite || (parameter >= -1e-9 && parameter <= 1 + 1e-9);
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function clipLine(line: LineGeometry, box: Bounds): [Vec2, Vec2] | null {
  let lo = line.finite ? 0 : -Infinity,
    hi = line.finite ? 1 : Infinity;
  for (const [origin, direction, min, max] of [
    [line.a.x, line.d.x, box.x, box.x + box.width],
    [line.a.y, line.d.y, box.y, box.y + box.height],
  ]) {
    if (Math.abs(direction) < 1e-10) {
      if (origin < min || origin > max) return null;
      continue;
    }
    const a = (min - origin) / direction,
      b = (max - origin) / direction;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  return lo <= hi ? [add(line.a, scale(line.d, lo)), add(line.a, scale(line.d, hi))] : null;
}
