import type { Vec2 } from '@tuheng/contracts';
import type { ContourPath } from '../audit/contour-sampling';
import { foot } from '../primitives/line-geometry';
import { cross, distance, dot, length, scale, sub } from '../vectors';
import { dot3, sub3, type SolidPoint } from './spatial-math';
import type { Mesh, Ridge } from './solid-reprojection';
import type { SolidSurface } from './solid-surfaces';

type Ink = { a: Vec2; b: Vec2; id: string; curved: boolean };
export type SurfaceView = {
  viewId: string;
  normal: SolidPoint;
  project: (p: SolidPoint) => Vec2;
  paths: ContourPath[];
};

// A positive common interval is required. Intersections and touching endpoints alone
// cannot establish that a drawing entity is the projection of a physical edge.
function overlaps(a: Vec2, b: Vec2, ink: Ink, tolerance: number) {
  const d = sub(b, a),
    len = length(d);
  const e = sub(ink.b, ink.a),
    span = length(e);
  if (len < 1e-8 || span < 1e-8) return false;
  const u = scale(d, 1 / len),
    v = scale(e, 1 / span);
  if (Math.abs(cross(u, v)) > (ink.curved ? 0.2 : 0.015)) return false;
  const x = dot(sub(ink.a, a), u),
    y = dot(sub(ink.b, a), u);
  const lo = Math.max(0, Math.min(x, y)),
    hi = Math.min(len, Math.max(x, y));
  if (hi - lo <= 1e-7) return false;
  const gap = cross(sub(a, ink.a), v),
    slope = cross(u, v);
  return Math.max(Math.abs(gap + lo * slope), Math.abs(gap + hi * slope)) <= tolerance;
}

export function indexSurfaceInk(paths: ContourPath[], tolerance: number) {
  const segments: Ink[] = [];
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const { entity, points } of paths) {
    const curved = ['circle', 'arc', 'curve', 'ellipse'].includes(entity.kind);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      segments.push({ a, b, id: entity.id, curved });
      left = Math.min(left, a.x, b.x);
      right = Math.max(right, a.x, b.x);
      bottom = Math.min(bottom, a.y, b.y);
      top = Math.max(top, a.y, b.y);
    }
  }
  const step = Math.max(tolerance, (right - left) / 32, (top - bottom) / 32);
  const buckets = new Map<number, Ink[]>();
  function visit(a: Vec2, b: Vec2, pad: number, fn: (key: number) => void) {
    const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - pad - left) / step));
    const x1 = Math.min(32, Math.floor((Math.max(a.x, b.x) + pad - left) / step));
    const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - pad - bottom) / step));
    const y1 = Math.min(32, Math.floor((Math.max(a.y, b.y) + pad - bottom) / step));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) fn(x * 33 + y);
  }
  for (const ink of segments)
    visit(ink.a, ink.b, 0, (key) => {
      const bucket = buckets.get(key);
      if (bucket) bucket.push(ink);
      else buckets.set(key, [ink]);
    });
  return (a: Vec2, b: Vec2, gap = tolerance) => {
    const ids = new Set<string>(),
      seen = new Set<Ink>();
    visit(a, b, gap, (key) => {
      for (const ink of buckets.get(key) ?? []) {
        if (seen.has(ink) || ids.has(ink.id)) continue;
        seen.add(ink);
        if (overlaps(a, b, ink, gap)) ids.add(ink.id);
      }
    });
    return ids;
  };
}

export function linkSurfaceProjections(
  mesh: Mesh,
  ridges: Ridge[],
  surfaces: SolidSurface[],
  owners: number[],
  views: SurfaceView[],
  tolerance: number,
) {
  const inverse: Record<string, number[]> = Object.create(null);
  for (const view of views) {
    const points = mesh.vertices.map(view.project),
      ink = indexSurfaceInk(view.paths, tolerance);
    const endpoints = new Map<string, { id: string; position: Vec2 }[]>();
    for (const { entity, points } of view.paths) {
      if (entity.kind !== 'segment' || points.length < 2) continue;
      endpoints.set(entity.id, [
        { id: entity.startPoint, position: points[0] },
        { id: entity.endPoint, position: points.at(-1)! },
      ]);
    }
    const linked = surfaces.map(() => new Set<string>());
    const facing = mesh.normals.map((n) => dot3(n, view.normal));
    for (const {
      a,
      b,
      faces: [first, second],
    } of ridges) {
      const f = owners[first],
        g = owners[second];
      const silhouette = facing[first] > 1e-8 !== facing[second] > 1e-8;
      if (f === g && !silhouette) continue;
      const ids = ink(points[a], points[b]);
      if (!ids.size) continue;
      // A long drawing segment may cover several surfaces. Its endpoint belongs
      // only to surfaces whose projected physical boundary actually reaches it.
      const matched = new Set(ids),
        line = { a: points[a], d: sub(points[b], points[a]), finite: true };
      for (const id of ids)
        for (const node of endpoints.get(id) ?? [])
          if (distance(node.position, foot(node.position, line)) <= tolerance) matched.add(node.id);
      for (const owner of new Set([f, g])) {
        const axis = surfaces[owner].cylinder?.direction;
        if (axis && Math.abs(dot3(axis, view.normal)) < 1e-7) {
          // Seen from the side, the two generators describe the wall. A flattened rim
          // belongs to the adjoining end face and can span other, unrelated bores.
          const d = sub3(mesh.vertices[b], mesh.vertices[a]);
          if (Math.abs(dot3(d, axis)) < 1e-7) continue;
        }
        for (const id of matched) linked[owner].add(id);
      }
    }
    for (const [i, ids] of linked.entries()) {
      if (!ids.size) continue;
      surfaces[i].linkedByView[view.viewId] = [...ids];
      surfaces[i].linkedEntityIds.push(...ids);
      for (const id of ids) (inverse[id] ??= []).push(i);
    }
  }
  return inverse;
}
