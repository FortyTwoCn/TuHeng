import type { GeometryDocument, GeometryEntity, Vec2 } from '@tuheng/contracts';
import { spanPoints } from '../cad/cad-faces';
import { shapeIntersections } from '../primitives/boundary-intersections';
import { shapeBounds } from '../primitives/boundary-bounds';
import { diffPoly, distinct, polynomialRoots } from '../primitives/curve-roots';
import {
  boundaryAt,
  boundaryShape,
  conicExtrema,
  nearestOnShape,
  type BoundaryShape,
  type Conic,
} from '../primitives/parametric-geometry';
import { distance, sub } from '../vectors';

export type ContourPath = {
  entity: GeometryEntity;
  points: Vec2[];
  keyPoints: Vec2[];
  /** CAD samples before welding or aligning views, with the same indices as points. */
  sourcePoints?: Vec2[];
};
export const CONTOUR_SEGMENT_LIMIT = 6000;
type Span = {
  shape: BoundaryShape;
  knots: number[];
  ends: number[];
  contacts: Map<number, { position: Vec2; gap: number }>;
  bounds: NonNullable<ReturnType<typeof shapeBounds>>;
};

function span(shape: BoundaryShape, ends = [0, 1]): Span {
  const knots = [...ends];
  if (shape.kind === 'parametric') {
    if (shape.conic) knots.push(...conicExtrema(shape.conic));
    else
      for (const piece of shape.pieces)
        for (const poly of [piece.x, piece.y])
          knots.push(
            ...polynomialRoots(diffPoly(poly), piece.lo, piece.hi)
              .filter((t) => t > piece.lo && t < piece.hi)
              .map(piece.parameter),
          );
    // An interpolated extremum may be exactly at the join between two pieces.
    if (!shape.conic)
      for (let i = 1; i < shape.pieces.length; i++) {
        const a = shape.pieces[i - 1],
          b = shape.pieces[i];
        const t = b.parameter(b.lo),
          p = boundaryAt(shape, t);
        const before = boundaryAt(shape, (t + a.parameter(a.lo)) / 2),
          after = boundaryAt(shape, (t + b.parameter(b.hi)) / 2);
        if ((p.x - before.x) * (p.x - after.x) > 0 || (p.y - before.y) * (p.y - after.y) > 0)
          knots.push(t);
      }
  }
  return { shape, ends, knots, contacts: new Map(), bounds: shapeBounds(shape)! };
}

function collectContacts(a: Span, b: Span, tolerance: number) {
  const [x, y, r, t] = a.bounds,
    [u, v, s, w] = b.bounds;
  if (r < u - tolerance || s < x - tolerance || t < v - tolerance || w < y - tolerance) return;
  for (const hit of shapeIntersections(a.shape, b.shape)) {
    a.knots.push(hit.a);
    b.knots.push(hit.b);
  }
  for (const [curve, other] of [
    [a, b],
    [b, a],
  ]) {
    if (curve.shape.kind === 'line' && other.shape.kind === 'parametric') continue;
    for (const t of other.ends) {
      const p = boundaryAt(other.shape, t),
        nearest = nearestOnShape(curve.shape, p);
      const gap = distance(p, nearest.position);
      if (gap <= tolerance && (curve.shape.kind !== 'line' || (nearest.t > 0 && nearest.t < 1))) {
        curve.knots.push(nearest.t);
        if (gap < (other.contacts.get(t)?.gap ?? Infinity))
          other.contacts.set(t, { position: nearest.position, gap });
      }
    }
  }
}

// Weld only geometric contacts. Tessellation vertices may be much closer together
// than the drawing tolerance, especially around small holes and tangencies.
function contactIndex(tolerance: number) {
  const buckets = new Map<string, Vec2[]>();
  const remember = (p: Vec2) => {
    const key = [Math.floor(p.x / tolerance), Math.floor(p.y / tolerance)].join(',');
    const list = buckets.get(key) ?? [];
    if (!list.some((q) => q.x === p.x && q.y === p.y)) list.push(p);
    buckets.set(key, list);
    return p;
  };
  const weld = (p: Vec2) => {
    const x = Math.floor(p.x / tolerance),
      y = Math.floor(p.y / tolerance);
    let nearest: Vec2 | undefined,
      gap = tolerance;
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        for (const q of buckets.get([i, j].join(',')) ?? []) {
          const d = distance(p, q);
          if (d <= gap) {
            nearest = q;
            gap = d;
          }
        }
    return nearest ?? remember(p);
  };
  return { remember, weld };
}

function conicSegments({ a, b, sweep }: Conic, sag: number) {
  const angle = Math.min(Math.PI / 16, 2 * Math.acos(Math.max(-1, 1 - sag / Math.max(a, b))));
  return (Math.abs(sweep) * Math.PI) / 180 / angle;
}

function smoothPoints(shape: BoundaryShape, lo: number, hi: number, sag: number) {
  if (shape.kind === 'parametric' && shape.conic) {
    const n = Math.max(1, Math.ceil(conicSegments(shape.conic, sag) * (hi - lo) - 1e-10));
    if (n > CONTOUR_SEGMENT_LIMIT) throw Error('轮廓采样边数超过审核上限');
    return Array.from({ length: n + 1 }, (_, i) => boundaryAt(shape, lo + ((hi - lo) * i) / n));
  }
  if (shape.kind === 'line') return [boundaryAt(shape, lo), boundaryAt(shape, hi)];
  const stops = [
    lo,
    ...shape.pieces.map((p) => p.parameter(p.hi)).filter((t) => t > lo && t < hi),
    hi,
  ];
  return stops.slice(1).flatMap((t, i) => spanPoints(shape, stops[i], t).slice(i ? 1 : 0));
}

export function sampleContourPaths(
  doc: GeometryDocument,
  entities: GeometryEntity[],
  tolerance: number,
) {
  let work = 0;
  const paths = entities.map((entity) => {
    work +=
      entity.kind === 'polyline'
        ? entity.points.length - 1
        : entity.kind === 'curve'
          ? entity.pointIds.length - 1
          : 1;
    if (work > CONTOUR_SEGMENT_LIMIT) throw Error('轮廓采样边数超过审核上限');
    const shape = entity.kind !== 'line' && boundaryShape(doc, entity);
    const spans =
      entity.kind === 'polyline'
        ? entity.points.slice(1).flatMap((p, i) =>
            distance(entity.points[i], p) > 1e-9
              ? [
                  span({
                    kind: 'line',
                    line: { a: entity.points[i], d: sub(p, entity.points[i]), finite: true },
                  }),
                ]
              : [],
          )
        : shape
          ? [span(shape, entity.kind === 'curve' ? entity.parameterRange : undefined)]
          : [];
    return { entity, spans };
  });
  const spans = paths.flatMap((p) => p.spans).sort((a, b) => a.bounds[0] - b.bounds[0]);
  // Chord error scales with the square of the step. On dense sheets spend up
  // to half the positional tolerance on sag, retaining every analytic contact.
  const fineSag = Math.min(0.015, tolerance / 3);
  const estimate = spans.reduce(
    (sum, { shape }) =>
      shape.kind === 'parametric' && shape.conic ? sum + conicSegments(shape.conic, fineSag) : sum,
    0,
  );
  const sag = Math.min(tolerance / 2, fineSag * Math.max(1, estimate / 512) ** 2);
  const contactTolerance = Math.max(0.01, tolerance);
  let pairs = 0;
  for (let i = 0; i < spans.length; i++)
    for (
      let j = i + 1;
      j < spans.length && spans[j].bounds[0] <= spans[i].bounds[2] + contactTolerance;
      j++
    ) {
      if (++pairs > 750000) throw Error('轮廓交点过密，已达到审核计算上限');
      collectContacts(spans[i], spans[j], contactTolerance);
    }
  const { weld, remember } = contactIndex(Math.max(tolerance, 0.00002));
  // A projected contact fixes the joint position before any free endpoints weld to it.
  for (const s of spans) for (const c of s.contacts.values()) remember(c.position);
  const ordered = [...spans].sort(
    (a, b) => Number(b.shape.kind === 'parametric') - Number(a.shape.kind === 'parametric'),
  );
  const sampled = new Map<Span, Required<Omit<ContourPath, 'entity'>>>();
  let count = 0;
  for (const s of ordered) {
    const [lo, hi] = s.ends;
    const knots = distinct(s.knots.map((t) => Math.max(lo, Math.min(hi, t))));
    const keyPoints = knots.map((t) => {
      const anchor = s.contacts.get(t);
      if (anchor) return anchor.position;
      const p = boundaryAt(s.shape, t);
      return s.ends.includes(t) ? weld(p) : p;
    });
    const sourcePoints: Vec2[] = [];
    const points = knots.slice(1).flatMap((t, i) => {
      const p = smoothPoints(s.shape, knots[i], t, sag);
      sourcePoints.push(...p.slice(i ? 1 : 0));
      count += p.length - 1;
      if (count > CONTOUR_SEGMENT_LIMIT) throw Error('轮廓采样边数超过审核上限');
      p[0] = keyPoints[i];
      p[p.length - 1] = keyPoints[i + 1];
      return p.slice(i ? 1 : 0);
    });
    sampled.set(s, { points, keyPoints, sourcePoints });
  }
  return paths.map(({ entity, spans }): ContourPath => ({
    entity,
    points: spans.flatMap((s, i) => sampled.get(s)!.points.slice(i ? 1 : 0)),
    sourcePoints: spans.flatMap((s, i) => sampled.get(s)!.sourcePoints.slice(i ? 1 : 0)),
    keyPoints: spans.flatMap((s) => sampled.get(s)!.keyPoints),
  }));
}
