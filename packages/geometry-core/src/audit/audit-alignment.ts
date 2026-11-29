/* 三等校验比较同一空间轴上的外轮廓范围和内部特征值。误差标记仍使用各视图的原始框架。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { CONTOUR_JOIN_MM } from './drawing-contours';
import {
  fromProjectionPlane,
  projectionPlaneAxes,
  toProjectionPlane,
  type SolidAxis,
} from '../projection-coordinates';
import type { AuditCategory, DrawingAuditCheck, DrawingAuditMarker } from './audit-report';
import type { BoundedProjection } from './audit-view';
import type { SpatialProjectionAnalysis } from '../reconstruction/spatial-projections';

type Sample = { p: Vec2; id: string };
export function compareProjections(
  doc: GeometryDocument,
  a: BoundedProjection,
  b: BoundedProjection,
  axis: SolidAxis,
  category: AuditCategory,
  title: string,
  tolerance: number,
): DrawingAuditCheck {
  const component = (s: BoundedProjection) =>
    projectionPlaneAxes[s.direction][0] === axis ? 'x' : 'y';
  const span = (s: BoundedProjection) => {
    const c = component(s);
    return [s.bounds.min[c], s.bounds.max[c]] as const;
  };
  const boundsA = span(a),
    boundsB = span(b);
  const delta = Math.max(Math.abs(boundsA[0] - boundsB[0]), Math.abs(boundsA[1] - boundsB[1]));
  const details = (s: BoundedProjection): Sample[] => {
    const c = component(s);
    const [lo, hi] = span(s);
    const samples: Sample[] = [];
    const add = (p: Vec2, id: string) => {
      if (p[c] > lo + tolerance && p[c] < hi - tolerance) samples.push({ p, id });
    };
    for (const { entity, points } of [...s.boundary, ...s.hidden, ...s.centers]) {
      if (entity.kind === 'circle' || entity.kind === 'ellipse' || entity.kind === 'arc') {
        const center = doc.entities.find((item) => item.id === entity.center);
        if (center?.kind === 'point')
          add(toProjectionPlane(s.view, s.direction, center.position), entity.id);
      } else if (
        entity.kind === 'segment' ||
        entity.kind === 'line' ||
        entity.kind === 'polyline'
      ) {
        for (const [i, p] of points.slice(1).entries())
          if (Math.abs(p[c] - points[i][c]) <= CONTOUR_JOIN_MM)
            add({ x: (p.x + points[i].x) / 2, y: (p.y + points[i].y) / 2 }, entity.id);
      }
    }
    return samples;
  };
  const markers: DrawingAuditMarker[] = [];
  const ids = new Set<string>();
  const mark = (s: BoundedProjection, sample: Sample) => {
    ids.add(sample.id);
    if (markers.length < 24)
      markers.push({
        viewId: s.view.id,
        position: fromProjectionPlane(s.view, s.direction, sample.p),
        label: `${axis.toUpperCase()} ${sample.p[component(s)].toFixed(2)} mm`,
      });
  };
  const base = {
    id: `projection-${axis}`,
    category,
    title,
    viewIds: [a.view.id, b.view.id],
    markers,
  };
  if (delta > tolerance + 1e-8) {
    for (const [s, bounds, other] of [
      [a, boundsA, boundsB],
      [b, boundsB, boundsA],
    ] as const) {
      const c = component(s);
      for (const [index, value] of bounds.entries()) {
        if (Math.abs(value - other[index]) <= tolerance) continue;
        for (const { entity, points } of s.boundary) {
          const p = points.find((p) => Math.abs(p[c] - value) <= CONTOUR_JOIN_MM);
          if (p) mark(s, { p, id: entity.id });
        }
      }
    }
    return {
      ...base,
      severity: 'ERROR',
      entityIds: [...ids],
      detail: `${a.direction}/${b.direction} 的 ${axis.toUpperCase()} 包围范围最大错位 ${delta.toFixed(3)} mm，允许偏差 ${tolerance} mm。`,
    };
  }
  const featuresA = details(a),
    featuresB = details(b);
  const alignmentKnots = (s: BoundedProjection) => {
    const c = component(s);
    const boundaries = [...s.boundary, ...s.hidden].flatMap(({ entity, points }) => {
      const first = points[0],
        last = points.at(-1);
      if (!first || !last) return [];
      if (entity.kind === 'arc' || entity.kind === 'circle' || entity.kind === 'ellipse')
        return points.reduce(
          ([lo, hi], p) => [Math.min(lo, p[c]), Math.max(hi, p[c])],
          [Infinity, -Infinity],
        );
      return [first[c], last[c]];
    });
    return boundaries;
  };
  if (featuresA.length && featuresB.length) {
    for (const [s, own, other, counterparts] of [
      [a, featuresA, b, featuresB],
      [b, featuresB, a, featuresA],
    ] as const) {
      const k = component(s),
        l = component(other);
      const sorted = [...counterparts.map(({ p }) => p[l]), ...alignmentKnots(other)].sort(
        (a, b) => a - b,
      );
      for (const sample of own) {
        const position = sample.p[k];
        let lo = 0,
          hi = sorted.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (sorted[mid] < position - tolerance) lo = mid + 1;
          else hi = mid;
        }
        if (lo === sorted.length || sorted[lo] > position + tolerance) mark(s, sample);
      }
    }
  }
  return {
    ...base,
    entityIds: [...ids],
    severity: ids.size ? 'WARN' : 'PASS',
    detail: ids.size
      ? `${a.direction}/${b.direction} 外轮廓范围对齐，部分内部边界或圆心在 ${tolerance} mm 内无对应特征，请核对遮挡和投影位置。`
      : `${a.direction}/${b.direction} 的 ${axis.toUpperCase()} 范围和可比较特征对齐，允许偏差 ${tolerance} mm。`,
  };
}

export function spatialAlignmentChecks(spatial: SpatialProjectionAnalysis): DrawingAuditCheck[] {
  const titles = { x: '长对正', y: '宽相等', z: '高平齐' };
  const categories = { x: 'LENGTH', y: 'DEPTH', z: 'HEIGHT' } as const;
  const involved = (points: SpatialProjectionAnalysis['unmatched']) => ({
    viewIds: [...new Set(points.map(({ viewId }) => viewId))],
    entityIds: points.map(({ entityId }) => entityId),
    markers: points.slice(0, 24).map(({ viewId, position }) => ({ viewId, position })),
  });
  const spatialChecks: DrawingAuditCheck[] = spatial.issues.map(({ axis, detail, points }, i) => ({
    id: `spatial-alignment-${i}`,
    category: axis ? categories[axis] : 'VIEWS',
    title: axis ? titles[axis] : '投影点配对',
    severity: 'ERROR',
    detail,
    ...involved(points),
  }));
  spatialChecks.unshift({
    id: 'spatial-points',
    category: 'VIEWS',
    title: '空间投影点',
    severity: !spatial.points.length ? 'ERROR' : spatial.unmatched.length ? 'WARN' : 'PASS',
    detail: !spatial.points.length
      ? '缺少可配对的 V/H 投影点。'
      : `已配对 ${spatial.points.length} 个空间点。${spatial.unmatched.length ? `${spatial.unmatched.length} 个投影点需要补齐同名点或投影对应。` : ''}`,
    ...involved(spatial.unmatched),
  });
  return spatialChecks;
}
