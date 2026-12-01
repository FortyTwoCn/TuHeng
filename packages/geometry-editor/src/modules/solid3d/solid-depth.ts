import type { ReconstructedSolid3D } from '@tuheng/geometry-core';
import type { SolidView } from './solid-view';
import { dot } from './scene-camera';

export type SolidDepth = ReturnType<typeof solidDepth>;
/** Depth at pixel centers in CSS coordinates, shared by fallback painting and annotations. */
export function solidDepth(
  solid: ReconstructedSolid3D,
  view: SolidView,
  side: 'front' | 'back' | 'both' = 'front',
  selected?: ReadonlySet<number>,
) {
  const width = Math.ceil(view.width),
    height = Math.ceil(view.height);
  const depths = new Float64Array(width * height).fill(-Infinity);
  const owners = new Int32Array(width * height).fill(-1);
  for (const [i, t] of solid.triangles.entries()) {
    if (selected && !selected.has(solid.triangleSurfaceIds[i])) continue;
    const facing = dot(solid.normals[i], view.toward);
    if ((side === 'front' && facing <= 1e-9) || (side === 'back' && facing >= -1e-9)) continue;
    const [a, b, c] = t.map((id) => view.points[id]);
    const bx = b.x - a.x,
      by = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y,
      det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-9) continue;
    const low = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - 0.5));
    const high = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y) - 0.5));
    const dzdx = ((b.depth - a.depth) * cy - (c.depth - a.depth) * by) / det;
    const dzdy = (bx * (c.depth - a.depth) - cx * (b.depth - a.depth)) / det;
    for (let row = low; row <= high; row++) {
      const y = row + 0.5;
      let lo = Infinity,
        hi = -Infinity;
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        if (p.y > y === q.y > y) continue;
        const x = p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
      const start = Math.max(0, Math.ceil(lo - 0.50000001)),
        end = Math.min(width - 1, Math.floor(hi - 0.49999999));
      let z = a.depth + (start + 0.5 - a.x) * dzdx + (y - a.y) * dzdy;
      for (let x = start; x <= end; x++, z += dzdx) {
        const k = row * width + x;
        if (z > depths[k]) {
          depths[k] = z;
          owners[k] = solid.triangleSurfaceIds[i];
        }
      }
    }
  }
  return { depths, owners, width, height };
}
