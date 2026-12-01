/* 各边界共享局部参数坐标。圆锥段用有理二次式，插值曲线使用各段多项式。 */
import type { GeometryDocument, GeometryEntity, Vec2 } from '@tuheng/contracts';
import { add, sub, scale, dot, angle, distance, length, point } from '../vectors';
import { lineGeometry, type LineGeometry } from './line-geometry';
import { curveSegments } from '../curves';
import {
  sumPoly,
  mulPoly,
  diffPoly,
  evalPoly,
  polynomialRoots,
  type Polynomial,
} from './curve-roots';

export const RADIANS_PER_DEGREE = Math.PI / 180;
export const rotateVector = (p: Vec2, theta: number): Vec2 => ({
  x: p.x * Math.cos(theta) - p.y * Math.sin(theta),
  y: p.x * Math.sin(theta) + p.y * Math.cos(theta),
});
export interface CurvePiece {
  x: Polynomial;
  y: Polynomial;
  w: Polynomial;
  lo: number;
  hi: number;
  parameter: (t: number) => number;
}
export interface Conic {
  center: Vec2;
  a: number;
  b: number;
  angle: number;
  start: number;
  sweep: number;
}
export function conicExtrema(c: Conic) {
  const r = c.angle * RADIANS_PER_DEGREE;
  const parameters: number[] = [];
  for (const theta of [
    Math.atan2(-c.b * Math.sin(r), c.a * Math.cos(r)),
    Math.atan2(c.b * Math.cos(r), c.a * Math.sin(r)),
  ])
    for (let i = -4; i <= 4; i++) {
      const t = (theta / RADIANS_PER_DEGREE + i * 180 - c.start) / c.sweep;
      if (t > 0 && t < 1) parameters.push(t);
    }
  return parameters;
}
export type BoundaryShape =
  | { kind: 'line'; line: LineGeometry }
  | { kind: 'parametric'; pieces: CurvePiece[]; conic?: Conic; closed: boolean };

const power3 = (a: number, b: number, c: number, d: number) => [
  a,
  3 * (b - a),
  3 * (c - 2 * b + a),
  d - 3 * c + 3 * b - a,
];
export const atPiece = (s: CurvePiece, t: number): Vec2 => ({
  x: evalPoly(s.x, t) / evalPoly(s.w, t),
  y: evalPoly(s.y, t) / evalPoly(s.w, t),
});
const gradientPoly = (x: Polynomial, w: Polynomial) =>
  sumPoly(mulPoly(diffPoly(x), w), mulPoly(x, diffPoly(w)), -1);
export function tangentPiece(s: CurvePiece, t: number): Vec2 {
  const w = evalPoly(s.w, t);
  return {
    x: evalPoly(gradientPoly(s.x, s.w), t) / w ** 2,
    y: evalPoly(gradientPoly(s.y, s.w), t) / w ** 2,
  };
}
export function conicPoint(c: Conic, t: number): Vec2 {
  const theta = (c.start + t * c.sweep) * RADIANS_PER_DEGREE;
  return add(
    c.center,
    rotateVector(
      { x: c.a * Math.cos(theta), y: c.b * Math.sin(theta) },
      c.angle * RADIANS_PER_DEGREE,
    ),
  );
}
export function conicParameter(c: Conic, p: Vec2): number {
  const q = rotateVector(sub(p, c.center), -c.angle * RADIANS_PER_DEGREE);
  const delta = (angle({ x: q.x / c.a, y: q.y / c.b }) - c.start) * Math.sign(c.sweep);
  let wrapped = ((delta % 360) + 360) % 360;
  if (Math.abs(wrapped - 360) < 1e-8) wrapped = 0;
  return wrapped / Math.abs(c.sweep);
}
function conicPieces(c: Conic): CurvePiece[] {
  const count = Math.ceil(Math.abs(c.sweep) / 90);
  return Array.from({ length: count }, (_, i) => {
    const first = conicPoint(c, i / count),
      last = conicPoint(c, (i + 1) / count);
    const mid = conicPoint(c, (i + 0.5) / count),
      weight = Math.cos((c.sweep * RADIANS_PER_DEGREE) / (2 * count));
    // The tangent intersection is the middle control point; weighting it gives this numerator.
    const wm = add(sub(mid, c.center), scale(c.center, weight));
    const numerator = (a: number, b: number, d: number) => [a, 2 * (b - a), a - 2 * b + d];
    const s: CurvePiece = {
      x: numerator(first.x, wm.x, last.x),
      y: numerator(first.y, wm.y, last.y),
      w: numerator(1, weight, 1),
      lo: 0,
      hi: 1,
      parameter: (t) => (t === 1 ? (i + 1) / count : conicParameter(c, atPiece(s, t))),
    };
    return s;
  });
}
export function boundaryShape(doc: GeometryDocument, e: GeometryEntity): BoundaryShape | undefined {
  if (e.kind === 'segment' || e.kind === 'line')
    return { kind: 'line', line: lineGeometry(doc, e) };
  if (e.kind === 'circle' || e.kind === 'arc' || e.kind === 'ellipse') {
    const c: Conic = {
      center: point(doc, e.center),
      a: e.kind === 'ellipse' ? e.majorRadius : e.radius,
      b: e.kind === 'ellipse' ? e.minorRadius : e.radius,
      angle: e.kind === 'ellipse' ? e.angle : 0,
      start: e.kind === 'circle' ? 0 : e.startAngle,
      sweep: e.kind === 'circle' ? 360 : e.sweep,
    };
    return {
      kind: 'parametric',
      pieces: conicPieces(c),
      conic: c,
      closed: Math.abs(c.sweep) >= 360,
    };
  }
  if (e.kind === 'curve') {
    const cs = curveSegments(
        e.pointIds.map((id) => point(doc, id)),
        e.interpolation,
      ),
      n = cs.length;
    const [lo, hi] = e.parameterRange ?? [0, 1];
    const pieces = cs
      .map((b, i) => ({
        x: power3(b.start.x, b.c1.x, b.c2.x, b.end.x),
        y: power3(b.start.y, b.c1.y, b.c2.y, b.end.y),
        w: [1],
        lo: Math.max(0, lo * n - i),
        hi: Math.min(1, hi * n - i),
        parameter: (t: number) => (i + t) / n,
      }))
      .filter((s) => s.hi > s.lo);
    return { kind: 'parametric', pieces, closed: false };
  }
}
export function stationaryPoints(shape: BoundaryShape, origin: Vec2, mode: 'normal' | 'tangent') {
  if (shape.kind === 'line') {
    if (mode === 'tangent') return [];
    const l = shape.line,
      t = dot(sub(origin, l.a), l.d) / dot(l.d, l.d);
    return !l.finite || (t >= 0 && t <= 1) ? [{ t, position: add(l.a, scale(l.d, t)) }] : [];
  }
  return shape.pieces.flatMap((s) => {
    const dx = sumPoly(s.x, s.w, -origin.x),
      dy = sumPoly(s.y, s.w, -origin.y);
    const vx = gradientPoly(s.x, s.w),
      vy = gradientPoly(s.y, s.w);
    const poly =
      mode === 'normal'
        ? sumPoly(mulPoly(vx, dx), mulPoly(vy, dy))
        : sumPoly(mulPoly(vx, dy), mulPoly(vy, dx), -1);
    return polynomialRoots(poly, s.lo, s.hi)
      .filter((t) => mode !== 'tangent' || length(tangentPiece(s, t)) > 1e-10)
      .map((t) => ({
        t: s.parameter(t),
        position: atPiece(s, t),
      }));
  });
}
export function boundaryAt(shape: BoundaryShape, t: number): Vec2 {
  if (shape.kind === 'line') return add(shape.line.a, scale(shape.line.d, t));
  if (shape.conic) return conicPoint(shape.conic, t);
  for (const piece of shape.pieces) {
    const start = piece.parameter(piece.lo),
      end = piece.parameter(piece.hi);
    if (t >= start - 1e-8 && t <= end + 1e-8)
      return atPiece(
        piece,
        Math.max(
          piece.lo,
          Math.min(piece.hi, piece.lo + ((piece.hi - piece.lo) * (t - start)) / (end - start)),
        ),
      );
  }
  throw Error('曲线范围无效');
}

export function nearestOnShape(shape: BoundaryShape, p: Vec2) {
  const candidates = stationaryPoints(shape, p, 'normal');
  if (shape.kind === 'line') {
    const l = shape.line;
    if (l.finite) candidates.push({ t: 0, position: l.a }, { t: 1, position: add(l.a, l.d) });
  } else
    for (const s of shape.pieces)
      candidates.push(...[s.lo, s.hi].map((t) => ({ t: s.parameter(t), position: atPiece(s, t) })));
  return candidates.reduce((best, c) =>
    distance(p, c.position) < distance(p, best.position) ? c : best,
  );
}

/** Half the visible arc length. The tolerance is in paper millimetres. */
export function curvedMidpoint(shape: Extract<BoundaryShape, { kind: 'parametric' }>): Vec2 {
  if (shape.conic && shape.conic.a === shape.conic.b) return conicPoint(shape.conic, 0.5);
  function arcLength(s: CurvePiece, lo: number, hi: number) {
    const speed = (t: number) => length(tangentPiece(s, t));
    function integrate(
      l: number,
      h: number,
      vl: number,
      vm: number,
      vh: number,
      whole: number,
      tol: number,
      depth: number,
    ): number {
      const m = (l + h) / 2,
        lm = speed((l + m) / 2),
        rm = speed((m + h) / 2);
      const left = ((m - l) * (vl + 4 * lm + vm)) / 6,
        right = ((h - m) * (vm + 4 * rm + vh)) / 6;
      const error = left + right - whole;
      if (depth >= 12 || Math.abs(error) <= 15 * tol) return left + right + error / 15;
      return (
        integrate(l, m, vl, lm, vm, left, tol / 2, depth + 1) +
        integrate(m, h, vm, rm, vh, right, tol / 2, depth + 1)
      );
    }
    const a = speed(lo),
      b = speed((lo + hi) / 2),
      c = speed(hi);
    return integrate(lo, hi, a, b, c, ((hi - lo) * (a + 4 * b + c)) / 6, 1e-7, 0);
  }
  const spans = shape.pieces.map((s) => arcLength(s, s.lo, s.hi));
  let left = spans.reduce((n, v) => n + v, 0) / 2;
  for (let i = 0; i < spans.length; i++) {
    if (left > spans[i]) {
      left -= spans[i];
      continue;
    }
    const s = shape.pieces[i];
    let lo = s.lo,
      hi = s.hi;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (arcLength(s, s.lo, mid) < left) lo = mid;
      else hi = mid;
    }
    return atPiece(s, (lo + hi) / 2);
  }
  const s = shape.pieces.at(-1)!;
  return atPiece(s, s.hi);
}
