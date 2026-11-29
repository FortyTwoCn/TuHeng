/* 每份文档和视图共用边界索引。图层可见性与捕捉偏好在查询时应用。 */
import type { GeometryDocument, GeometryEntity, GeometryTargetRef, Vec2 } from '@tuheng/contracts';
import { boundaryShape, type BoundaryShape } from '../primitives/parametric-geometry';
import { shapeBounds, type BoundaryBounds } from '../primitives/boundary-bounds';
import { referenceGeometry } from '../references';
import { sheetDeltaToLocal, sheetToLocal, localToSheet } from '../sheet';
import { distance, add, dot, sub } from '../vectors';
import { foot, type LineGeometry } from '../primitives/line-geometry';
import type { SnapOptions } from './snap-types';

export interface IndexEntry {
  ref: GeometryTargetRef;
  entity?: GeometryEntity;
  name: string;
  shape: BoundaryShape;
  ray: boolean;
  bounds?: BoundaryBounds;
  midpoint?: Vec2;
}
interface Index {
  entries: IndexEntry[];
  centerPoints: Set<string>;
  endpoints: Set<string>;
}
const cache = new WeakMap<GeometryDocument, Map<string, Index>>();

export function lineInView(
  doc: GeometryDocument,
  line: LineGeometry,
  from: string,
  to: string,
): LineGeometry {
  const local = (p: Vec2) => sheetToLocal(doc, to, localToSheet(doc, from, p));
  const a = local(line.a);
  return { ...line, a, d: sub(local(add(line.a, line.d)), a) };
}

export function snapIndex(doc: GeometryDocument, viewId: string): Index {
  let frames = cache.get(doc);
  if (!frames) {
    frames = new Map();
    cache.set(doc, frames);
  }
  const stored = frames.get(viewId);
  if (stored) return stored;
  const entries: IndexEntry[] = [],
    centerPoints = new Set<string>(),
    endpoints = new Set<string>();
  for (const e of doc.entities) {
    if (e.viewId !== viewId && e.scope !== 'SHEET') continue;
    if (e.kind === 'segment') {
      endpoints.add(e.startPoint);
      endpoints.add(e.endPoint);
    }
    if (e.kind === 'circle' || e.kind === 'arc' || e.kind === 'ellipse') centerPoints.add(e.center);
    if (e.kind === 'curve') for (const id of e.pointIds) endpoints.add(id);
    let shape = boundaryShape(doc, e);
    if (!shape) continue;
    if (e.viewId !== viewId && shape.kind === 'line')
      shape = { kind: 'line', line: lineInView(doc, shape.line, e.viewId, viewId) };
    entries.push({
      ref: { kind: 'entity', entityId: e.id },
      entity: e,
      name: (
        {
          line: '辅助线',
          segment: '线段',
          curve: '样条',
          circle: '圆',
          arc: '圆弧',
          ellipse: '椭圆',
        } as Record<string, string>
      )[e.kind],
      shape,
      ray: false,
      bounds: shapeBounds(shape),
    });
  }
  for (const r of referenceGeometry(doc))
    if (r.direction) {
      entries.push({
        ref: r.ref,
        name: r.name,
        ray: r.extent === 'ray',
        shape: {
          kind: 'line',
          line: {
            a: sheetToLocal(doc, viewId, r.anchor),
            d: sheetDeltaToLocal(doc, viewId, r.direction),
            finite: false,
          },
        },
      });
    }
  const index = { entries, centerPoints, endpoints };
  frames.set(viewId, index);
  return index;
}
export function nearbyEntries(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  radius: number,
  options: SnapOptions,
) {
  return snapIndex(doc, viewId).entries.filter((e) => {
    if (!visibleSnapEntry(e, options)) return false;
    const b = e.bounds;
    if (
      b &&
      (p.x + radius < b[0] || p.y + radius < b[1] || p.x - radius > b[2] || p.y - radius > b[3])
    )
      return false;
    if (e.shape.kind === 'line') {
      const l = e.shape.line;
      return distance(p, foot(p, l)) <= radius && (!e.ray || dot(sub(p, l.a), l.d) >= -radius);
    }
    return true;
  });
}

export function visibleSnapEntry({ entity }: IndexEntry, options: SnapOptions) {
  return entity
    ? options.objects !== false &&
        !options.exclude?.includes(entity.id) &&
        !options.hiddenLayers?.includes(entity.layerId)
    : options.axes !== false;
}
