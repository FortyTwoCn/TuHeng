import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { directionOf, orthographic, type ProjectionDirection } from '../projection-coordinates';
import type { DxfBatch } from './dxf-document';
import { dxfShapeBoundsPoints, type DxfShape } from './dxf-shapes';

type Box = { min: Vec2; max: Vec2 };
function union(points: Vec2[]): Box {
  const min = { x: Infinity, y: Infinity },
    max = { x: -Infinity, y: -Infinity };
  for (const p of points) {
    min.x = Math.min(min.x, p.x);
    min.y = Math.min(min.y, p.y);
    max.x = Math.max(max.x, p.x);
    max.y = Math.max(max.y, p.y);
  }
  return { min, max };
}
export const shapeBox = (shapes: readonly DxfShape[]) =>
  union(shapes.flatMap(dxfShapeBoundsPoints));
const center = (box: Box, axis: keyof Vec2) => (box.min[axis] + box.max[axis]) / 2;
export const boxCenter = (box: Box) => ({ x: center(box, 'x'), y: center(box, 'y') });
const enclosing = (boxes: Box[]) => union(boxes.flatMap(({ min, max }) => [min, max]));

// A clear strip separates entire projected extents, including disconnected interior features.
function strips(boxes: Box[], axis: keyof Vec2, tolerance: number) {
  const sorted = [...boxes].sort((a, b) => a.min[axis] - b.min[axis]);
  const groups: Box[][] = [];
  let end = -Infinity;
  for (const b of sorted) {
    if (b.min[axis] > end + tolerance) groups.push([]);
    groups.at(-1)!.push(b);
    end = Math.max(end, b.max[axis]);
  }
  const strips = groups.map(enclosing);
  const suffix = [...strips];
  for (let i = suffix.length - 2; i >= 0; i--) suffix[i] = enclosing([strips[i], suffix[i + 1]]);
  let before = strips[0];
  return strips
    .slice(1)
    .map((after, i) => {
      const gap = after.min[axis] - before.max[axis];
      const split = { before, after: suffix[i + 1], gap };
      before = enclosing([before, after]);
      return split;
    })
    .sort((a, b) => b.gap - a.gap);
}
function aligned(a: Box, b: Box, axis: keyof Vec2, tolerance: number) {
  const span = Math.min(a.max[axis] - a.min[axis], b.max[axis] - b.min[axis]);
  return (
    span > 0 &&
    Math.max(Math.abs(a.min[axis] - b.min[axis]), Math.abs(a.max[axis] - b.max[axis])) <=
      Math.max(tolerance, span * 0.12)
  );
}
function viewBlocks(main: Box[], tolerance: number, allowSide: boolean) {
  let twoViews: { h: Box; v: Box; w?: Box } | undefined;
  for (const { before: h, after: upper } of strips(main, 'y', tolerance)) {
    if (aligned(upper, h, 'x', tolerance)) {
      twoViews ??= { h, v: upper };
      continue;
    }
    if (!allowSide) continue;
    const top = main.filter((box) => box.min.y >= upper.min.y);
    for (const { before: v, after: w } of strips(top, 'x', tolerance)) {
      if (!aligned(v, h, 'x', tolerance) || !aligned(v, w, 'y', tolerance)) continue;
      const width = h.max.y - h.min.y;
      if (Math.abs(w.max.x - w.min.x - width) > Math.max(tolerance, width * 0.12)) continue;
      return { v, h, w };
    }
  }
  return twoViews;
}
export function projectionLayout(
  doc: GeometryDocument,
  batches: readonly DxfBatch[],
  unitScale: number,
) {
  if (!orthographic(doc)) return;
  const bounds = new Map(batches.map((batch) => [batch, shapeBox(batch.shapes)]));
  const primary = batches.filter(
    ({ style, type, shapes }) =>
      !['DIMENSION', 'HATCH'].includes(type) &&
      style.layerRole !== 'AI_CORRECTION' &&
      style.appearance?.pattern !== 'CENTER' && style.appearance?.pattern !== 'PHANTOM' &&
      shapes.some((shape) => shape.kind !== 'text' && shape.kind !== 'point'),
  );
  const main = primary.map((b) => bounds.get(b)!);
  const tolerance = doc.settings.tolerance / unitScale;
  const layout = viewBlocks(main, tolerance, doc.editorType !== 'VH_PROJECTION');
  if (!layout) return;
  const { h, v, w } = layout;
  const blocks: [ProjectionDirection, Box][] = [
    ['V', v],
    ['H', h],
  ];
  let y = (v.min.y + h.max.y) / 2,
    x = v.max.x + (v.min.y - h.max.y) / 2;
  if (w) {
    // The mid-depth references give Ox + Oy = WmidX + HmidY. Choose the
    // midpoint of the feasible interval so both axes lie strictly inside the gaps.
    const sum = center(w, 'x') + center(h, 'y');
    const lo = Math.max(v.max.x, sum - v.min.y),
      hi = Math.min(w.min.x, sum - h.max.y);
    if (lo >= hi) return;
    x = (lo + hi) / 2;
    y = sum - x;
    blocks.push(['W', w]);
  }
  const viewIds = new Map(
    doc.views
      .filter((view) => !doc.auxiliarySystems.some((s) => s.newViewId === view.id))
      .map((view) => [directionOf(view), view.id]),
  );
  const frames = new Map<DxfBatch, string>();
  for (const batch of batches) {
    const p = boxCenter(bounds.get(batch)!);
    const gap = (box: Box) =>
      Math.hypot(
        Math.max(box.min.x - p.x, 0, p.x - box.max.x),
        Math.max(box.min.y - p.y, 0, p.y - box.max.y),
      );
    const nearest = blocks.reduce((a, b) => (gap(a[1]) <= gap(b[1]) ? a : b));
    frames.set(batch, viewIds.get(nearest[0])!);
  }
  return { origin: { x, y }, frames };
}
