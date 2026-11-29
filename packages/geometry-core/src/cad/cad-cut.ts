/* 有限参数域的裁切与延伸。保留未移除的分段及仍被引用的节点。 */
import { createId, type GeometryDocument, type GeometryEntity, type Vec2 } from '@tuheng/contracts';
import { pointReferences } from '../document/entity-coordinates';
import { editable } from '../document/document';
import { removeUnusedControlPoints } from '../document/document-editing';
import { add, scale, sub, dot } from '../vectors';
import { lineGeometry } from '../primitives/line-geometry';
import {
  boundaryShape,
  boundaryAt,
  nearestOnShape,
  type BoundaryShape,
} from '../primitives/parametric-geometry';
import { shapeIntersections, overlappingBoundaries } from '../primitives/boundary-intersections';
import { cadMutation, type CadRole } from './cad-transforms';
import { distinct } from '../primitives/curve-roots';
import { localToSheet, sheetToLocal } from '../sheet';

import { editableCutTarget, addCutNode, CUT_EPSILON } from './cad-cut-target';

const wrapAngle = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
type Segment = Extract<GeometryEntity, { kind: 'segment' }>;
type Trimmable = Extract<
  GeometryEntity,
  { kind: 'segment' | 'circle' | 'arc' | 'ellipse' | 'curve' }
>;
function readBoundaries(doc: GeometryDocument, ids: string[], target: GeometryEntity) {
  if (!ids.length || ids.includes(target.id)) throw Error('请选择其他图元作为边界');
  return [...new Set(ids)].map((id) => {
    const e = doc.entities.find((v) => v.id === id);
    if (!e || (e.viewId !== target.viewId && e.scope !== 'SHEET'))
      throw Error('边界必须在同一投影面或为图纸辅助线');
    const shape = boundaryShape(doc, e);
    if (!shape) throw Error('边界需要线、圆、圆弧、椭圆或样条');
    if (e.viewId !== target.viewId && shape.kind === 'line') {
      const convert = (p: Vec2) => sheetToLocal(doc, target.viewId, localToSheet(doc, e.viewId, p));
      const a = convert(shape.line.a),
        d = sub(convert(add(shape.line.a, shape.line.d)), a);
      return { kind: 'line' as const, line: { ...shape.line, a, d } };
    }
    return shape;
  });
}
type Range = [number, number];
function visibleRange(shape: BoundaryShape): Range {
  if (shape.kind === 'line' || shape.conic) return [0, 1];
  const first = shape.pieces[0],
    last = shape.pieces.at(-1)!;
  return [first.parameter(first.lo), last.parameter(last.hi)];
}
function cutIntervals(shape: BoundaryShape, boundaries: BoundaryShape[]): Range[] {
  const [lo, hi] = visibleRange(shape);
  const closed = shape.kind === 'parametric' && shape.closed;
  if (boundaries.some((b) => overlappingBoundaries(shape, b)))
    throw Error('边界与目标区段重合，无法唯一确定交点');
  const intersections = boundaries
    .flatMap((b) => shapeIntersections(shape, b))
    .filter((h) => !h.tangent);
  let cuts = distinct(
    intersections.map((h) => (closed && h.a > 1 - CUT_EPSILON ? 0 : h.a)),
    CUT_EPSILON,
  );
  if (!closed) cuts = cuts.filter((t) => t > lo + CUT_EPSILON && t < hi - CUT_EPSILON);
  if (cuts.length < (closed ? 2 : 1)) return [];
  const breaks = closed ? [...cuts, cuts[0] + 1] : [lo, ...cuts, hi];
  return breaks.slice(1).map((t, i) => [breaks[i], t]);
}
function remainingIntervals(shape: BoundaryShape, all: Range[], removes: Set<Range>): Range[] {
  const kept: Range[] = [];
  for (const range of all) {
    if (removes.has(range)) continue;
    const last = kept.at(-1);
    if (last && Math.abs(last[1] - range[0]) < CUT_EPSILON) last[1] = range[1];
    else kept.push([...range]);
  }
  if (
    shape.kind === 'parametric' &&
    shape.closed &&
    kept.length > 1 &&
    Math.abs(kept.at(-1)![1] - kept[0][0] - 1) < CUT_EPSILON
  ) {
    const last = kept.pop()!;
    kept[0][0] = last[0] - 1;
  }
  return kept;
}
function preservedFragment(
  d: GeometryDocument,
  e: Trimmable,
  lo: number,
  hi: number,
  id: string,
): Trimmable {
  if (e.kind === 'segment') {
    const l = lineGeometry(d, e);
    return {
      ...e,
      id,
      startPoint: lo <= CUT_EPSILON ? e.startPoint : addCutNode(d, e, add(l.a, scale(l.d, lo))),
      endPoint: hi >= 1 - CUT_EPSILON ? e.endPoint : addCutNode(d, e, add(l.a, scale(l.d, hi))),
    };
  }
  if (e.kind === 'curve') return { ...e, id, parameterRange: [lo, hi] };
  const start = e.kind === 'circle' ? 0 : e.startAngle,
    sweep = e.kind === 'circle' ? 360 : e.sweep;
  const range = { id, startAngle: wrapAngle(start + lo * sweep), sweep: (hi - lo) * sweep };
  if (e.kind === 'ellipse') return { ...e, ...range };
  return { ...e, kind: 'arc', ...range };
}
function trimmable(e: GeometryEntity): e is Trimmable {
  return (
    e.kind === 'segment' ||
    e.kind === 'circle' ||
    e.kind === 'arc' ||
    e.kind === 'ellipse' ||
    e.kind === 'curve'
  );
}
function trimFragments(
  doc: GeometryDocument,
  targets: { entity: Trimmable; kept: Range[] }[],
  role: CadRole,
  preview: boolean,
) {
  for (const { entity: e, kept } of targets)
    if (
      kept.length !== 1 &&
      (doc.entities.some((o) => o.kind === 'dimension' && o.referenceIds.includes(e.id)) ||
        doc.referenceRelations?.some(
          (r) =>
            r.targetId === e.id || (r.reference.kind === 'entity' && r.reference.entityId === e.id),
        ) ||
        doc.constraints.some((r) => r.entityIds.includes(e.id)) ||
        doc.projectionGroups.some((g) => g.entityIds.includes(e.id)))
    )
      throw Error('修剪会改变所引用的图元，请先处理标注或关系');
  return cadMutation(doc, role, preview, new Set(targets.map((t) => t.entity.id)), (d) => {
    const nodes = new Set<string>();
    for (const { entity, kept } of targets) {
      if (entity.kind === 'curve') d.schemaVersion = 'tuheng.geometry/3.0.0';
      const fragments = kept.map(([from, to], i) =>
        preservedFragment(d, entity, from, to, i ? createId() : entity.id),
      );
      d.entities.splice(
        d.entities.findIndex((e) => e.id === entity.id),
        1,
        ...fragments,
      );
      for (const id of pointReferences(entity)) nodes.add(id);
    }
    removeUnusedControlPoints(d, nodes, role);
  });
}
export function trimAt(
  doc: GeometryDocument,
  boundaryIds: string[],
  targetId: string,
  pick: Vec2,
  role: CadRole,
  preview = false,
) {
  const e = editableCutTarget(doc, targetId, role);
  if (!trimmable(e)) throw Error('请选择有限线段、圆、圆弧、椭圆或样条作为被修剪对象');
  const shape = boundaryShape(doc, e)!;
  const intervals = cutIntervals(shape, readBoundaries(doc, boundaryIds, e));
  if (!intervals.length) throw Error('缺少可确定修剪区段的交点，检查重合、相切或边界范围');
  let t = nearestOnShape(shape, pick).t;
  if (shape.kind === 'parametric' && shape.closed && t < intervals[0][0]) t += 1;
  const range = intervals.find(([a, b]) => t >= a - CUT_EPSILON && t <= b + CUT_EPSILON);
  const [lo, hi] = visibleRange(shape);
  if (
    !range ||
    [range[0], range[1]].some(
      (point) =>
        Math.abs(t - point) < CUT_EPSILON &&
        ((shape.kind === 'parametric' && shape.closed) ||
          (point > lo + CUT_EPSILON && point < hi - CUT_EPSILON)),
    )
  )
    throw Error('请选择交点之间要移除的区段');
  return trimFragments(
    doc,
    [{ entity: e, kept: remainingIntervals(shape, intervals, new Set([range])) }],
    role,
    preview,
  );
}
export function trimInBox(
  doc: GeometryDocument,
  boundaryIds: string[],
  viewId: string,
  first: Vec2,
  second: Vec2,
  role: CadRole,
  hidden: readonly string[] = [],
  preview = false,
) {
  const min = { x: Math.min(first.x, second.x), y: Math.min(first.y, second.y) };
  const max = { x: Math.max(first.x, second.x), y: Math.max(first.y, second.y) };
  if (max.x - min.x < CUT_EPSILON || max.y - min.y < CUT_EPSILON)
    throw Error('请选择有宽高的修剪范围');
  const corners = [min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }];
  const sides: BoundaryShape[] = corners.map((p, i) => ({
    kind: 'line',
    line: { a: p, d: sub(corners[(i + 1) % 4], p), finite: true },
  }));
  const contains = (p: Vec2) =>
    p.x > min.x + CUT_EPSILON &&
    p.x < max.x - CUT_EPSILON &&
    p.y > min.y + CUT_EPSILON &&
    p.y < max.y - CUT_EPSILON;
  const targets: { entity: Trimmable; kept: Range[] }[] = [];
  for (const entity of doc.entities) {
    if (
      !trimmable(entity) ||
      entity.viewId !== viewId ||
      boundaryIds.includes(entity.id) ||
      hidden.includes(entity.layerId) ||
      !editable(doc, entity, role)
    )
      continue;
    const shape = boundaryShape(doc, entity)!;
    const [lo, hi] = visibleRange(shape);
    const hits = sides.flatMap((side) => shapeIntersections(shape, side)).map((hit) => hit.a);
    const checks = distinct([lo, hi, ...hits], CUT_EPSILON);
    const inside: Range[] = [];
    for (let i = 1; i < checks.length; i++)
      if (contains(boundaryAt(shape, (checks[i - 1] + checks[i]) / 2)))
        inside.push([checks[i - 1], checks[i]]);
    if (!inside.length) continue;
    const intervals = cutIntervals(shape, readBoundaries(doc, boundaryIds, entity));
    const closed = shape.kind === 'parametric' && shape.closed;
    const removes = new Set(
      intervals.filter(([from, to]) =>
        inside.some(
          ([a, b]) =>
            Math.min(to, b) - Math.max(from, a) > CUT_EPSILON ||
            (closed && Math.min(to, b + 1) - Math.max(from, a + 1) > CUT_EPSILON),
        ),
      ),
    );
    if (!removes.size) continue;
    editableCutTarget(doc, entity.id, role);
    targets.push({ entity, kept: remainingIntervals(shape, intervals, removes) });
  }
  if (!targets.length) throw Error('框内没有可修剪的区段');
  return trimFragments(doc, targets, role, preview);
}
function movingEndpoint(
  doc: GeometryDocument,
  e: Segment,
  end: 'startPoint' | 'endPoint',
  role: CadRole,
) {
  const id = e[end],
    p = doc.entities.find((v) => v.id === id)!;
  if (!editable(doc, p, role)) throw Error('延伸涉及只读锚点，请先解除端点连接');
  if (
    doc.entities.some((o) => o.id !== e.id && pointReferences(o).includes(id)) ||
    doc.referenceRelations?.some((r) => r.targetId === id && r.mode === 'BINDING') ||
    doc.constraints.some((r) => r.entityIds[0] === id && r.mode === 'BINDING')
  )
    throw Error('端点被共享或绑定，请先解除连接');
  return id;
}
export function extendAt(
  doc: GeometryDocument,
  boundaryIds: string[],
  targetId: string,
  pick: Vec2,
  role: CadRole,
  preview = false,
) {
  const e = editableCutTarget(doc, targetId, role);
  if (e.kind !== 'segment') throw Error('延伸需要一条有限线段');
  const l = lineGeometry(doc, e),
    mid = dot(sub(pick, l.a), l.d) / dot(l.d, l.d);
  if (Math.abs(mid - 0.5) < CUT_EPSILON) throw Error('请选择靠近需要延伸的端点');
  const start = mid < 0.5,
    id = movingEndpoint(doc, e, start ? 'startPoint' : 'endPoint', role);
  const line: BoundaryShape = { kind: 'line', line: { ...l, finite: false } };
  const hits = readBoundaries(doc, boundaryIds, e)
    .flatMap((b) => shapeIntersections(line, b))
    .filter((h) => (start ? h.a < -CUT_EPSILON : h.a > 1 + CUT_EPSILON))
    .sort((a, b) => (start ? b.a - a.a : a.a - b.a));
  if (!hits.length) throw Error('所选端点向外延伸没有有效交点');
  return cadMutation(doc, role, preview, new Set([id]), (d) => {
    const p = d.entities.find((v) => v.id === id)!;
    if (p.kind === 'point') {
      p.position = hits[0].position;
      p.spatial = null;
    }
  });
}
