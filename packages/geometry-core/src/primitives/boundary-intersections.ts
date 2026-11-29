/* 边界求交保留两侧参数。有限端点、切触和正长度重叠由调用者分别处理。 */
import type { Vec2 } from '@tuheng/contracts';
import { add, cross, distance, dot, length, scale, sub, unit } from '../vectors';
import { containsLineParameter, type LineGeometry } from './line-geometry';
import {
  atPiece,
  tangentPiece,
  conicParameter,
  conicPoint,
  rotateVector,
  RADIANS_PER_DEGREE,
  type BoundaryShape,
  type Conic,
  type CurvePiece,
} from './parametric-geometry';
import { sumPoly, mulPoly, polynomialRoots } from './curve-roots';
import { polynomialPieceBounds } from './boundary-bounds';

export interface ShapeHit {
  position: Vec2;
  a: number;
  b: number;
  tangent: boolean;
}
const isTangent = (a: Vec2, b: Vec2) => Math.abs(cross(unit(a), unit(b))) < 1e-7;
function lineHits(l: LineGeometry, shape: BoundaryShape): ShapeHit[] {
  if (shape.kind === 'line') {
    const m = shape.line,
      den = cross(l.d, m.d);
    if (isTangent(l.d, m.d)) return [];
    const pq = sub(m.a, l.a),
      a = cross(pq, m.d) / den,
      b = cross(pq, l.d) / den;
    if (!containsLineParameter(l, a) || !containsLineParameter(m, b)) return [];
    return [{ a, b, position: add(l.a, scale(l.d, a)), tangent: false }];
  }
  return shape.pieces.flatMap((s) => {
    const x = sumPoly(s.x, s.w, -l.a.x),
      y = sumPoly(s.y, s.w, -l.a.y);
    const poly = sumPoly(
      x.map((v) => v * l.d.y),
      y,
      -l.d.x,
    );
    return polynomialRoots(poly, s.lo, s.hi).flatMap((t) => {
      const position = atPiece(s, t),
        a = dot(sub(position, l.a), l.d) / dot(l.d, l.d);
      return !containsLineParameter(l, a)
        ? []
        : [{ a, b: s.parameter(t), position, tangent: isTangent(l.d, tangentPiece(s, t)) }];
    });
  });
}
function conicHits(c: Conic, pieces: CurvePiece[]): ShapeHit[] {
  const cos = Math.cos(c.angle * RADIANS_PER_DEGREE),
    sin = Math.sin(c.angle * RADIANS_PER_DEGREE);
  return pieces.flatMap((s) => {
    const x = sumPoly(s.x, s.w, -c.center.x),
      y = sumPoly(s.y, s.w, -c.center.y);
    const u = sumPoly(
      x.map((v) => v * cos),
      y,
      sin,
    ).map((v) => v / c.a);
    const v = sumPoly(
      y.map((v) => v * cos),
      x,
      -sin,
    ).map((value) => value / c.b);
    const equation = sumPoly(sumPoly(mulPoly(u, u), mulPoly(v, v)), mulPoly(s.w, s.w), -1);
    return polynomialRoots(equation, s.lo, s.hi).flatMap((t) => {
      const position = atPiece(s, t),
        a = conicParameter(c, position);
      if (a > 1 + 1e-8 || distance(position, conicPoint(c, a)) > 1e-6) return [];
      const theta = (c.start + c.sweep * a) * RADIANS_PER_DEGREE;
      const direction = rotateVector(
        { x: -c.a * Math.sin(theta), y: c.b * Math.cos(theta) },
        c.angle * RADIANS_PER_DEGREE,
      );
      return [
        { a, b: s.parameter(t), position, tangent: isTangent(direction, tangentPiece(s, t)) },
      ];
    });
  });
}
function splineHits(s: CurvePiece, r: CurvePiece): ShapeHit[] {
  const result: ShapeHit[] = [];
  // Coincident/reversed spans have no unique boundary intersection.
  const equalSpan = (reverse: boolean) =>
    [0, 0.25, 0.5, 0.75, 1].every(
      (t) => distance(atPiece(s, t), atPiece(r, reverse ? 1 - t : t)) < 1e-8,
    );
  if (equalSpan(false) || equalSpan(true)) return [];
  let visits = 0;
  function visit(l: number, h: number, m: number, n: number, depth: number) {
    if (++visits > 12000) throw Error('样条边界重合或过于接近，无法唯一确定交点');
    const [ax1, ay1, ax2, ay2] = polynomialPieceBounds(s, l, h);
    const [bx1, by1, bx2, by2] = polynomialPieceBounds(r, m, n);
    if (ax2 < bx1 - 1e-9 || ax1 > bx2 + 1e-9 || ay2 < by1 - 1e-9 || ay1 > by2 + 1e-9) return;
    const as = Math.max(ax2 - ax1, ay2 - ay1),
      bs = Math.max(bx2 - bx1, by2 - by1);
    if (depth < 42 && Math.max(as, bs) > 0.002) {
      if (as > bs) {
        const mid = (l + h) / 2;
        visit(l, mid, m, n, depth + 1);
        visit(mid, h, m, n, depth + 1);
      } else {
        const mid = (m + n) / 2;
        visit(l, h, m, mid, depth + 1);
        visit(l, h, mid, n, depth + 1);
      }
      return;
    }
    let t = (l + h) / 2,
      u = (m + n) / 2;
    for (let i = 0; i < 24; i++) {
      const delta = sub(atPiece(r, u), atPiece(s, t)),
        dt = tangentPiece(s, t),
        du = tangentPiece(r, u),
        den = cross(dt, du);
      if (length(delta) < 1e-10 || Math.abs(den) < 1e-16) break;
      t += cross(delta, du) / den;
      u += cross(delta, dt) / den;
      if (t < l - 1e-7 || t > h + 1e-7 || u < m - 1e-7 || u > n + 1e-7) return;
    }
    const p = atPiece(s, t);
    if (distance(p, atPiece(r, u)) < 1e-7)
      result.push({
        a: s.parameter(t),
        b: r.parameter(u),
        position: p,
        tangent: isTangent(tangentPiece(s, t), tangentPiece(r, u)),
      });
  }
  visit(s.lo, s.hi, r.lo, r.hi, 0);
  return result;
}
function sameConic(a: Conic, b: Conic) {
  return (
    distance(a.center, b.center) < 1e-9 &&
    Math.abs(a.a - b.a) < 1e-9 &&
    Math.abs(a.b - b.b) < 1e-9 &&
    (a.a === a.b || Math.abs(Math.sin((a.angle - b.angle) * RADIANS_PER_DEGREE)) < 1e-10)
  );
}
/** Positive-length common spans cannot define a unique cut. Endpoint-only contact is allowed. */
export function overlappingBoundaries(a: BoundaryShape, b: BoundaryShape): boolean {
  if (a.kind === 'line' && b.kind === 'line') {
    const la = a.line,
      lb = b.line,
      u = unit(la.d);
    if (!isTangent(la.d, lb.d) || Math.abs(cross(u, sub(lb.a, la.a))) > 1e-8) return false;
    if (!la.finite || !lb.finite) return true;
    const t = dot(sub(lb.a, la.a), u),
      end = t + dot(lb.d, u);
    return Math.min(length(la.d), Math.max(t, end)) - Math.max(0, Math.min(t, end)) > 1e-8;
  }
  if (a.kind === 'parametric' && b.kind === 'parametric') {
    if (a.conic && b.conic && sameConic(a.conic, b.conic)) {
      if (a.closed || b.closed) return true;
      const test = (x: Conic, y: Conic) =>
        [0, 0.5, 1].some((t) => {
          const u = conicParameter(y, conicPoint(x, t));
          return u > 1e-9 && u < 1 - 1e-9;
        });
      return test(a.conic, b.conic) || test(b.conic, a.conic);
    }
    if (!a.conic && !b.conic)
      return a.pieces.some((s) =>
        b.pieces.some((r) =>
          [false, true].some(
            (reversed) =>
              Math.min(s.hi, reversed ? 1 - r.lo : r.hi) -
                Math.max(s.lo, reversed ? 1 - r.hi : r.lo) >
                1e-9 &&
              [0, 0.333, 0.667, 1].every(
                (t) => distance(atPiece(s, t), atPiece(r, reversed ? 1 - t : t)) < 1e-9,
              ),
          ),
        ),
      );
  }
  return false;
}
export function shapeIntersections(a: BoundaryShape, b: BoundaryShape): ShapeHit[] {
  const reverse = (hits: ShapeHit[]) => hits.map((h) => ({ ...h, a: h.b, b: h.a }));
  let hits: ShapeHit[];
  if (a.kind === 'line') hits = lineHits(a.line, b);
  else if (b.kind === 'line') hits = reverse(lineHits(b.line, a));
  else if (a.conic && b.conic && sameConic(a.conic, b.conic)) hits = [];
  else if (a.conic) hits = conicHits(a.conic, b.pieces);
  else if (b.conic) hits = reverse(conicHits(b.conic, a.pieces));
  else hits = a.pieces.flatMap((s) => b.pieces.flatMap((r) => splineHits(s, r)));
  return hits.filter(
    (h, i) =>
      !hits
        .slice(0, i)
        .some(
          (other) => distance(other.position, h.position) < 1e-7 && Math.abs(other.a - h.a) < 1e-7,
        ),
  );
}
