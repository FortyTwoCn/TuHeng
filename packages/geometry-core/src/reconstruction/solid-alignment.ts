import type { Vec2 } from '@tuheng/contracts';
import type { AuditedDrawingView } from '../audit/audit-view';
import { distance } from '../vectors';
import { projectionPlaneAxes } from '../projection-coordinates';
import { SOLID_EPSILON } from './solid-panels';

type Component = keyof Vec2;
type Knot = { lo: number; hi: number; value: number; extent?: 'min' | 'max' };
const components = ['x', 'y'] as const;

function axisKnots(view: AuditedDrawingView, component: Component, tolerance: number): Knot[] {
  const { min, max } = view.bounds!;
  const ordinates = new Set([min[component], max[component]]);
  const parallelEnds: [number, number][] = [];
  const other = component === 'x' ? 'y' : 'x';
  for (const { entity, points } of [...view.boundary, ...view.hidden]) {
    if (!points.length) continue;
    if (entity.kind === 'segment' || entity.kind === 'polyline') {
      for (const [i, p] of points.entries()) {
        ordinates.add(p[component]);
        if (!i) continue;
        const from = points[i - 1],
          to = p;
        const lo = Math.min(from[component], to[component]);
        const hi = Math.max(from[component], to[component]);
        if (hi - lo > tolerance + SOLID_EPSILON || Math.abs(from[other] - to[other]) <= tolerance)
          continue;
        parallelEnds.push([lo, hi]);
      }
    } else {
      let lo = Infinity,
        hi = -Infinity;
      for (const p of points) {
        lo = Math.min(lo, p[component]);
        hi = Math.max(hi, p[component]);
      }
      // Curves contribute their extrema and ends as alignment features.
      for (const value of [lo, hi, points[0][component], points.at(-1)![component]])
        ordinates.add(value);
    }
  }
  const coordinates: Knot[] = [];
  for (const value of [...ordinates].sort((a, b) => a - b)) {
    const last = coordinates.at(-1);
    if (last && value - last.lo <= SOLID_EPSILON) last.hi = value;
    else coordinates.push({ lo: value, hi: value, value });
  }
  const joins = new Set<number>();
  const index = (value: number) => lowerBound(coordinates, value, (knot) => knot.hi);
  for (const [lo, hi] of parallelEnds) {
    const a = index(lo);
    const b = index(hi);
    if (b === a + 1) joins.add(b);
  }
  const knots: Knot[] = [];
  for (const [i, item] of coordinates.entries()) {
    const last = knots.at(-1);
    if (
      last &&
      joins.has(i) &&
      item.hi - last.lo <= tolerance + SOLID_EPSILON &&
      !(last.lo <= min[component] && item.hi >= max[component])
    ) {
      last.hi = item.hi;
      last.value = midpoint(last);
    } else knots.push(item);
  }
  for (const extent of ['min', 'max'] as const) {
    const value = view.bounds![extent][component];
    const knot = knots.find(({ lo, hi }) => value >= lo && value <= hi);
    if (knot) {
      knot.extent = extent;
      if (knot.hi - knot.lo <= SOLID_EPSILON) knot.value = value;
    }
  }
  return knots;
}

function lowerBound<T>(sorted: readonly T[], value: number, key: (item: T) => number) {
  let lo = 0,
    hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (key(sorted[mid]) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const midpoint = ({ lo, hi }: Knot) => (lo + hi) / 2;
function nearest(knots: Knot[], value: number) {
  const i = lowerBound(knots, value, midpoint);
  return i > 0 &&
    (i === knots.length || value - midpoint(knots[i - 1]) <= midpoint(knots[i]) - value)
    ? i - 1
    : i;
}

function alignAxis(reference: Knot[], shifted: Knot[], tolerance: number) {
  for (const [i, knot] of shifted.entries()) {
    const j = knot.extent
      ? reference.findIndex(({ extent }) => extent === knot.extent)
      : nearest(reference, midpoint(knot));
    const match = reference[j];
    // Mutual matches avoid combining distinct, closely spaced features.
    if (
      !match ||
      knot.extent !== match.extent ||
      (!knot.extent && nearest(shifted, midpoint(match)) !== i) ||
      Math.max(knot.hi, match.hi) - Math.min(knot.lo, match.lo) > tolerance + SOLID_EPSILON
    )
      continue;
    const previous = shifted[i - 1]?.value ?? -Infinity;
    const next = shifted[i + 1]?.value ?? Infinity;
    if (match.value > previous + SOLID_EPSILON && match.value < next - SOLID_EPSILON)
      knot.value = match.value;
  }
}

function axisMap(knots: Knot[]) {
  if (knots.every(({ lo, hi, value }) => lo === value && hi === value)) return undefined;
  return (value: number) => {
    const i = lowerBound(knots, value, (knot) => knot.hi);
    const prev = knots[i - 1],
      next = knots[i];
    if (!next) return value + prev.value - prev.hi;
    if (value >= next.lo) return next.value;
    if (!prev) return value + next.value - next.lo;
    const ratio = (value - prev.hi) / (next.lo - prev.hi);
    const delta = (prev.value - prev.hi) * (1 - ratio) + (next.value - next.lo) * ratio;
    return value + delta;
  };
}

/** Align only matching projection features. The tolerance bounds the total
 * spread of each match, and the original drawing and source IDs stay intact. */
export function normalizeSolidViews(views: AuditedDrawingView[], tolerance: number) {
  const knots = views.map((view) => components.map((key) => axisKnots(view, key, tolerance)));
  for (const axis of ['x', 'y', 'z'] as const) {
    const shared = views.flatMap((view, i) => {
      const [first, second] = projectionPlaneAxes[view.direction!];
      return axis === first ? [knots[i][0]] : axis === second ? [knots[i][1]] : [];
    });
    if (shared.length === 2) alignAxis(shared[0], shared[1], tolerance);
  }
  let changed = false;
  const normalized = views.map((view, i): AuditedDrawingView => {
    const [mapX, mapY] = knots[i].map(axisMap);
    if (!mapX && !mapY) return view;
    changed = true;
    const map = ({ x, y }: Vec2): Vec2 => ({ x: mapX?.(x) ?? x, y: mapY?.(y) ?? y });
    const paths = (items: AuditedDrawingView['boundary']) =>
      items.map((item) => ({
        ...item,
        points: item.points.map(map),
        keyPoints: item.keyPoints.map(map),
      }));
    return {
      ...view,
      boundary: paths(view.boundary),
      hidden: paths(view.hidden),
      centers: paths(view.centers),
      bounds: { min: map(view.bounds!.min), max: map(view.bounds!.max) },
      contours: view.contours.map((contour) => ({
        ...contour,
        edges: contour.edges
          .map(({ from, to, entityId }) => ({ from: map(from), to: map(to), entityId }))
          .filter(({ from, to }) => distance(from, to) > SOLID_EPSILON),
      })),
    };
  });
  return changed ? normalized : views;
}
