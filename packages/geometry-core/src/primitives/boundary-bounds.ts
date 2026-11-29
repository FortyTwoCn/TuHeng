/* 捕捉索引和剖面边界共用保守包围盒，窄描边和曲线极值仍留给精确几何判定。 */
import { add } from '../vectors';
import { diffPoly, polynomialRoots, evalPoly, type Polynomial } from './curve-roots';
import type { BoundaryShape, CurvePiece } from './parametric-geometry';

export type BoundaryBounds = [minX: number, minY: number, maxX: number, maxY: number];

export function shapeBounds(s: BoundaryShape): BoundaryBounds | undefined {
  if (s.kind === 'line') {
    if (!s.line.finite) return;
    const a = s.line.a,
      b = add(a, s.line.d);
    return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
  }
  if (s.conic) {
    const c = s.conic;
    return [c.center.x - c.a, c.center.y - c.a, c.center.x + c.a, c.center.y + c.a];
  }
  if (!s.pieces.length) return;
  const bounds: BoundaryBounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const piece of s.pieces) {
    const [minX, minY, maxX, maxY] = polynomialPieceBounds(piece);
    bounds[0] = Math.min(bounds[0], minX);
    bounds[1] = Math.min(bounds[1], minY);
    bounds[2] = Math.max(bounds[2], maxX);
    bounds[3] = Math.max(bounds[3], maxY);
  }
  return bounds;
}

/** 多项式段的包围盒取端点与区间内的极值。求交细分与捕捉索引共用。 */
export function polynomialPieceBounds(
  piece: CurvePiece,
  lo = piece.lo,
  hi = piece.hi,
): BoundaryBounds {
  const values = (poly: Polynomial) =>
    [lo, ...polynomialRoots(diffPoly(poly), lo, hi), hi].map((parameter) =>
      evalPoly(poly, parameter),
    );
  const xs = values(piece.x);
  const ys = values(piece.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
