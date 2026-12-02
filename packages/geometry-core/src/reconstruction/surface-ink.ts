import type { Vec2 } from '@tuheng/contracts';
import type { ContourPath } from '../audit/contour-sampling';
import { cross, dot, length, scale, sub } from '../vectors';
import { measureInk, type Interval, type MeasuredInk } from './surface-linked-spans';

type Ink = { a: Vec2; b: Vec2; path: MeasuredInk; index: number; curved: boolean };
export type InkCoverage = Map<MeasuredInk, Interval[]>;

// Use the ink chord's abscissa: successive mesh ridges project their common
// vertex to the same parameter even if their tessellation differs from CAD.
function overlap(
  origin: Vec2,
  axis: Vec2,
  len: number,
  ink: Ink,
  gap: number,
): Interval | undefined {
  const e = sub(ink.b, ink.a),
    chord = length(e);
  if (chord < 1e-8) return;
  const u = scale(e, 1 / chord),
    slope = cross(axis, u);
  // Finite chords of an intersection between curved walls can differ in
  // tangent while still agreeing throughout the interval in drawing mm.
  if (Math.abs(slope) > (ink.curved ? Math.sin(Math.PI / 12) : 0.015)) return;
  const delta = sub(origin, ink.a),
    x = dot(delta, u),
    cosine = dot(axis, u);
  const endX = x + len * cosine;
  const lo = Math.max(0, Math.min(x, endX)),
    hi = Math.min(chord, Math.max(x, endX));
  if (hi - lo <= 1e-7) return;
  const transverse = (s: number) => Math.abs(cross(delta, u) + ((s - x) * slope) / cosine);
  if (Math.max(transverse(lo), transverse(hi)) > gap) return;
  const start = ink.path.offsets[ink.index],
    end = ink.path.offsets[ink.index + 1];
  if (end <= start) return;
  const at = (t: number) => (t === 1 ? end : start + t * (end - start));
  return { lo: at(lo / chord), hi: at(hi / chord) };
}

export function indexSurfaceInk(paths: ContourPath[], tolerance: number) {
  const segments: Ink[] = [];
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const contour of paths) {
    const path = measureInk(contour);
    const curved = ['circle', 'arc', 'curve', 'ellipse'].includes(path.entity.kind);
    for (let i = 1; i < contour.points.length; i++) {
      const a = contour.points[i - 1],
        b = contour.points[i];
      segments.push({ a, b, path, index: i - 1, curved });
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
    const matches: InkCoverage = new Map();
    const d = sub(b, a),
      len = length(d);
    if (len < 1e-8) return matches;
    const axis = scale(d, 1 / len),
      seen = new Set<Ink>();
    visit(a, b, gap, (key) => {
      for (const ink of buckets.get(key) ?? []) {
        if (seen.has(ink)) continue;
        seen.add(ink);
        const hit = overlap(a, axis, len, ink, gap);
        if (!hit) continue;
        const prior = matches.get(ink.path);
        if (prior) prior.push(hit);
        else matches.set(ink.path, [hit]);
      }
    });
    return matches;
  };
}
