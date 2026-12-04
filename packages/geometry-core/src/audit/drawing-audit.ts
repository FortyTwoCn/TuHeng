/* 汇总视图级检查，按图纸类型选择实体轮廓审核或空间点的三等校验。 */
import { isSubmissionGeometry, type GeometryDocument } from '@tuheng/contracts';
import { directionOf, orthographic, type ProjectionDirection } from '../projection-coordinates';
import {
  analyzeSpatialProjections,
  type SpatialProjectionAnalysis,
} from '../reconstruction/spatial-projections';
import { formatGeometryError } from '../document/json-issues';
import { inspectView, type AuditedDrawingView, type BoundedProjection } from './audit-view';
import { compareProjections, spatialAlignmentChecks } from './audit-alignment';
import {
  drawingAuditReport,
  type DrawingAuditCheck,
  type DrawingAuditReport,
} from './audit-report';

/** 审核和重建读取同一份分面轮廓，位置单位为图纸毫米。 */
export function inspectDrawing(
  doc: GeometryDocument,
  { requireAnswer = false } = {},
): {
  report: DrawingAuditReport;
  views: AuditedDrawingView[];
  spatial?: SpatialProjectionAnalysis;
} {
  const toleranceMm = doc.settings.tolerance;
  if (requireAnswer && !doc.entities.some((e) => isSubmissionGeometry(e) && e.kind !== 'text')) {
    return {
      views: [],
      report: drawingAuditReport(
        toleranceMm,
        [
          {
            id: 'answer-required',
            category: 'VIEWS',
            severity: 'ERROR',
            title: '缺少作答图元',
            detail: '请在作答图层绘制或导入参考答案。题目图层不计入作答。',
            entityIds: [],
            viewIds: [],
            markers: [],
          },
        ],
        false,
        undefined,
      ),
    };
  }
  const checks: DrawingAuditCheck[] = [];
  const isOrthographic = orthographic(doc);
  const auxiliary = new Set(doc.auxiliarySystems.map((system) => system.newViewId));
  const views: AuditedDrawingView[] = doc.views
    .filter((view) => !auxiliary.has(view.id))
    .map((view) => {
      const direction = isOrthographic ? directionOf(view) : undefined;
      try {
        return inspectView(doc, view, direction, toleranceMm, (check) => checks.push(check));
      } catch (error) {
        checks.push({
          id: `${view.id}-complexity`,
          category: 'CONTOUR',
          severity: 'ERROR',
          title: `${view.name} · 无法审核轮廓`,
          detail: formatGeometryError(error, '无法解析轮廓'),
          viewIds: [view.id],
          entityIds: [],
          markers: [],
        });
        return { view, direction, contours: [], boundary: [], hidden: [], centers: [] };
      }
    });
  const active = views.filter((v) => v.boundary.length);
  const linework = views.every((v) =>
    [...v.boundary, ...v.hidden].every(
      (p) => p.entity.kind === 'segment' || p.entity.kind === 'polyline',
    ),
  );
  const linear =
    linework &&
    (!views.some((v) => v.hidden.length) || views.every((v) => !v.contours.length)) &&
    !checks.some(
      (c) => c.category === 'OVERLAP' || c.id.endsWith('-complexity') || c.id.endsWith('-infinite'),
    );
  // Require a uniquely supported three-edge cycle before interpreting closed
  // triangular projections as a plane. Ambiguous silhouettes stay in solid mode.
  const triangles =
    linear &&
    active.length >= 2 &&
    active.every(
      (v) =>
        (v.contours.length === 1 && v.contours[0].edges.length === 3) || v.boundary.length === 1,
    );
  const spatial = linework
    ? analyzeSpatialProjections(
        doc,
        views.map(({ view }) => view),
        linear && views.filter((v) => v.contours.length && !v.hasOpenEnds).length < 2,
        triangles,
      )
    : undefined;
  if (spatial) {
    return {
      spatial,
      views,
      report: drawingAuditReport(
        toleranceMm,
        [
          ...spatialAlignmentChecks(spatial),
          ...checks.filter(
            (c) =>
              c.category === 'LINE_STYLE' ||
              c.category === 'OVERLAP' ||
              c.id.endsWith('-complexity') ||
              c.id.endsWith('-degenerate'),
          ),
        ],
        !!spatial.points.length,
        'DESCRIPTIVE_GEOMETRY',
      ),
    };
  }
  const required: ProjectionDirection[] =
    doc.editorType === 'VH_PROJECTION' ? ['V', 'H'] : ['V', 'H', 'W'];
  const byDirection = new Map<ProjectionDirection, BoundedProjection>();
  for (const view of views) {
    if (view.direction && view.bounds)
      byDirection.set(view.direction, { ...view, direction: view.direction, bounds: view.bounds });
  }
  const missing = required.filter((direction) => !byDirection.has(direction));
  const enough = isOrthographic
    ? byDirection.size >= 2 && (doc.editorType !== 'VH_PROJECTION' || !missing.length)
    : views.some(({ bounds }) => bounds);
  checks.unshift({
    id: 'required-views',
    category: 'VIEWS',
    title: '必要视图',
    severity: !enough ? 'ERROR' : isOrthographic && missing.length ? 'WARN' : 'PASS',
    detail: !enough
      ? isOrthographic
        ? `缺少必要的投影轮廓（${missing.join('、')}），请补齐可用视图。`
        : '请先绘制轴测轮廓。'
      : isOrthographic && missing.length
        ? `缺少 ${missing.join('、')} 轮廓，三维结果基于其余两面推演。`
        : isOrthographic
          ? '必要的基础投影包含可见轮廓。'
          : '轴测图可检查闭合、重叠与线型。',
    viewIds: views.filter(({ bounds }) => !bounds).map(({ view }) => view.id),
    entityIds: [],
    markers: [],
  });
  for (const [first, second, axis, category, title] of [
    ['V', 'H', 'x', 'LENGTH', '长对正'],
    ['V', 'W', 'z', 'HEIGHT', '高平齐'],
    ['H', 'W', 'y', 'DEPTH', '宽相等'],
  ] as const) {
    const a = byDirection.get(first),
      b = byDirection.get(second);
    if (a && b) checks.push(compareProjections(doc, a, b, axis, category, title, toleranceMm));
  }
  return {
    views,
    report: drawingAuditReport(
      toleranceMm,
      checks,
      isOrthographic && enough,
      isOrthographic ? 'SOLID' : undefined,
    ),
  };
}
