/* Reproject the final boundary, depth-test feature edges, and compare with the
 * supplied visible/hidden strokes in drawing millimetres. */
import type { Vec2 } from '@tuheng/contracts';
import type { AuditedDrawingView } from '../audit/audit-view';
import { pathEdges } from '../audit/drawing-contours';
import { cross, distance, sub } from '../vectors';
import { project2, viewAxes3 } from './solid-cell-geometry';
import type { meshSolidPanels } from './solid-mesh';
import { dot3 } from './spatial-math';

export type Mesh = ReturnType<typeof meshSolidPanels>;
type Segment = { from: Vec2; to: Vec2 };
export type Ridge = { a: number; b: number; faces: number[] };
export function meshEdges(mesh: Mesh) {
  const pairs = new Map<number, Ridge>();
  const stride = mesh.vertices.length;
  for (const [face, t] of mesh.triangles.entries())
    for (let i = 0; i < 3; i++) {
      const a = t[i],
        b = t[(i + 1) % 3],
        key = Math.min(a, b) * stride + Math.max(a, b);
      const ridge = pairs.get(key);
      if (ridge) ridge.faces.push(face);
      else pairs.set(key, { a, b, faces: [face] });
    }
  return [...pairs.values()];
}

function planeIndex<T>(bounds: NonNullable<AuditedDrawingView['bounds']>, tolerance: number) {
  const size = Math.max(
    tolerance * 4,
    (bounds.max.x - bounds.min.x) / 32,
    (bounds.max.y - bounds.min.y) / 32,
  );
  const cells = new Map<number, T[]>();
  const coord = (v: number, lower: number) => Math.floor((v - lower) / size);
  return {
    add(value: T, points: Vec2[], pad = 0) {
      const xs = points.map((p) => p.x),
        ys = points.map((p) => p.y);
      for (
        let i = coord(Math.min(...xs) - pad, bounds.min.x);
        i <= coord(Math.max(...xs) + pad, bounds.min.x);
        i++
      )
        for (
          let j = coord(Math.min(...ys) - pad, bounds.min.y);
          j <= coord(Math.max(...ys) + pad, bounds.min.y);
          j++
        ) {
          const key = i * 128 + j,
            list = cells.get(key) ?? [];
          list.push(value);
          cells.set(key, list);
        }
    },
    at(p: Vec2) {
      return cells.get(coord(p.x, bounds.min.x) * 128 + coord(p.y, bounds.min.y)) ?? [];
    },
  };
}
function nearest(p: Vec2, { from, to }: Segment) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - from.x) * dx + (p.y - from.y) * dy) / (dx * dx + dy * dy)),
  );
  return { t, gap: Math.hypot(from.x + t * dx - p.x, from.y + t * dy - p.y) };
}

export function verifyMeshProjections(mesh: Mesh, views: AuditedDrawingView[], tolerance: number) {
  const ridges = meshEdges(mesh);
  let samples = 0,
    measured = 0;
  for (const view of views) {
    const dir = view.direction!,
      depth = viewAxes3[dir][2],
      bounds = view.bounds!;
    const projected = mesh.vertices.map((p) => project2(p, dir));
    const triangles = planeIndex<number>(bounds, tolerance);
    for (const [i, face] of mesh.triangles.entries())
      if (mesh.normals[i][depth] > 1e-9)
        triangles.add(
          i,
          face.map((id) => projected[id]),
        );
    const visible = (p: Vec2, z: number) => {
      for (const i of triangles.at(p)) {
        const [a, b, c] = mesh.triangles[i],
          origin = projected[a],
          u = sub(projected[b], origin),
          v = sub(projected[c], origin),
          w = sub(p, origin);
        const det = cross(u, v),
          t = cross(w, v) / det,
          s = cross(u, w) / det;
        if (t < -1e-7 || s < -1e-7 || s + t > 1 + 1e-7) continue;
        const h = mesh.vertices[a][depth];
        if (h + t * (mesh.vertices[b][depth] - h) + s * (mesh.vertices[c][depth] - h) > z + 1e-6)
          return false;
      }
      return true;
    };
    type Feature = Segment & { lo: number; hi: number };
    const features = planeIndex<Feature>(bounds, tolerance),
      all: Feature[] = [];
    for (const {
      a,
      b,
      faces: [f, g],
    } of ridges) {
      const first = mesh.normals[f],
        second = mesh.normals[g];
      const side = (n: number) => (Math.abs(n) < 1e-8 ? 0 : Math.sign(n));
      if (side(first[depth]) === side(second[depth]) && dot3(first, second) > 0.98) continue;
      const edge = {
        from: projected[a],
        to: projected[b],
        lo: mesh.vertices[a][depth],
        hi: mesh.vertices[b][depth],
      };
      if (distance(edge.from, edge.to) < 1e-7) continue;
      features.add(edge, [edge.from, edge.to], tolerance);
      all.push(edge);
    }
    const at = (edge: Segment, t: number) => ({
      x: edge.from.x + t * (edge.to.x - edge.from.x),
      y: edge.from.y + t * (edge.to.y - edge.from.y),
    });
    const spacing = Math.max(tolerance, 1e-4);
    function probe(edge: Segment, match: (p: Vec2, t: number) => boolean) {
      const n = Math.max(1, Math.ceil(distance(edge.from, edge.to) / spacing));
      for (let i = 0; i < n; i++) {
        if (++samples > 500_000) return false;
        if (!match(at(edge, (i + 0.5) / n), (i + 0.5) / n)) return false;
      }
      return true;
    }
    const visibleInk = planeIndex<Segment>(bounds, tolerance);
    for (const [expected, paths] of [
      [true, view.boundary],
      [false, view.hidden],
    ] as const)
      for (const path of paths) {
        for (const edge of pathEdges([path])) {
          if (distance(edge.from, edge.to) < 1e-8) continue;
          if (expected) visibleInk.add(edge, [edge.from, edge.to], tolerance);
          if (
            !probe(edge, (p) =>
              features.at(p).some((f) => {
                const { t, gap } = nearest(p, f);
                return gap <= tolerance && visible(at(f, t), f.lo + (f.hi - f.lo) * t) === expected;
              }),
            )
          )
            return;
        }
        measured++;
      }
    for (const f of all)
      if (
        !probe(
          f,
          (p, t) =>
            !visible(p, f.lo + t * (f.hi - f.lo)) ||
            visibleInk.at(p).some((e) => nearest(p, e).gap <= tolerance),
        )
      )
        return;
  }
  return { measured, samples };
}
