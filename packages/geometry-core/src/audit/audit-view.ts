/* 单视图先按线型收集边界，再检查闭合、重叠和虚线范围。标记统一回到视图局部坐标。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import {
  CONTOUR_SEGMENT_LIMIT,
  contourLineRole,
  containsContourPoint,
  extractDrawingContours,
  isContourEntity,
  type ContourPath,
  type DrawingContour,
} from './drawing-contours';
import {
  fromProjectionPlane,
  toProjectionPlane,
  type DrawingView,
  type ProjectionDirection,
} from '../projection-coordinates';
import type { AuditCategory, DrawingAuditCheck, DrawingAuditMarker } from './audit-report';

import { sampleContourPaths } from './contour-sampling';

type Bounds2 = { min: Vec2; max: Vec2 };
export type AuditedDrawingView = {
  view: DrawingView;
  direction?: ProjectionDirection;
  contours: DrawingContour[];
  boundary: ContourPath[];
  hidden: ContourPath[];
  centers: ContourPath[];
  bounds?: Bounds2;
  hasOpenEnds?: boolean;
};

function boundsOf(paths: readonly ContourPath[]) {
  const min = { x: Infinity, y: Infinity },
    max = { x: -Infinity, y: -Infinity };
  for (const { points } of paths) {
    for (const { x, y } of points) {
      min.x = Math.min(min.x, x);
      min.y = Math.min(min.y, y);
      max.x = Math.max(max.x, x);
      max.y = Math.max(max.y, y);
    }
  }
  return Number.isFinite(min.x) ? { min, max } : undefined;
}

type AddCheck = (check: DrawingAuditCheck) => void;
export function inspectView(
  doc: GeometryDocument,
  view: DrawingView,
  direction: ProjectionDirection | undefined,
  tolerance: number,
  add: AddCheck,
): AuditedDrawingView {
  const result: AuditedDrawingView = {
    view,
    direction,
    contours: [],
    boundary: [],
    hidden: [],
    centers: [],
  };
  const position = (p: Vec2) => (direction ? toProjectionPlane(view, direction, p) : p);
  const marker = (p: Vec2): DrawingAuditMarker => ({
    viewId: view.id,
    position: direction ? fromProjectionPlane(view, direction, p) : p,
  });
  const invalidPatterns: string[] = [];
  const nonFinite = [];
  let sampleCount = 0;
  const entities = doc.entities.filter(
    (e) => e.viewId === view.id && e.scope !== 'SHEET' && isContourEntity(e),
  );
  const ink = entities.filter((e) => ['VISIBLE', 'HIDDEN'].includes(contourLineRole(e)));
  const centerlines = entities.filter((e) => contourLineRole(e) === 'CENTER');
  const paths = [
    ...sampleContourPaths(doc, ink, tolerance),
    ...sampleContourPaths(doc, centerlines, tolerance),
  ];
  for (const sampled of paths) {
    const { entity } = sampled;
    const semanticRole = contourLineRole(entity);
    const pattern = entity.appearance?.pattern;
    if (
      (entity.lineStyle.endsWith('_HIDDEN') && pattern && pattern !== 'DASHED') ||
      (entity.lineStyle.endsWith('_VISIBLE') && pattern === 'DASHED')
    )
      invalidPatterns.push(entity.id);
    if (semanticRole === 'GUIDE') continue;
    if (entity.kind === 'line' && semanticRole !== 'CENTER') {
      nonFinite.push(entity.id);
      continue;
    }
    const points =
      entity.kind === 'line'
        ? [
            entity.anchor,
            { x: entity.anchor.x + entity.direction.x, y: entity.anchor.y + entity.direction.y },
          ]
        : sampled.points;
    sampleCount += points.length;
    if (sampleCount > CONTOUR_SEGMENT_LIMIT * 2) throw Error('图元采样点过多，已达到审核计算上限');
    const path = {
      entity,
      points: points.map(position),
      sourcePoints: sampled.sourcePoints?.map(position),
      keyPoints: sampled.keyPoints.map(position),
    };
    if (semanticRole === 'CENTER') result.centers.push(path);
    else if (semanticRole === 'HIDDEN') result.hidden.push(path);
    else result.boundary.push(path);
  }
  const check = (
    id: string,
    category: AuditCategory,
    severity: DrawingAuditCheck['severity'],
    title: string,
    detail: string,
    entityIds: string[] = [],
    markers: DrawingAuditMarker[] = [],
  ) =>
    add({
      id: `${view.id}-${id}`,
      category,
      severity,
      title: `${view.name} · ${title}`,
      detail,
      viewIds: [view.id],
      entityIds,
      markers,
    });
  check(
    'line-style',
    'LINE_STYLE',
    invalidPatterns.length ? 'WARN' : 'PASS',
    '线型规范',
    invalidPatterns.length
      ? '可见轮廓应使用实线，不可见轮廓应使用虚线。请核对高亮对象的线型。'
      : '可见轮廓使用实线，不可见轮廓使用虚线。中心线与辅助线单独识别。',
    invalidPatterns,
  );
  if (nonFinite.length)
    check(
      'infinite',
      'CONTOUR',
      'ERROR',
      '轮廓必须有限',
      '用有端点的几何边界替换无限直线。',
      nonFinite,
    );
  result.bounds = boundsOf(result.boundary);
  if (!result.bounds) return result;
  const { contours, problems } = extractDrawingContours(result.boundary, tolerance);
  result.contours = contours;
  result.hasOpenEnds = problems.some(({ openEnds }) => openEnds);
  const isInternalEnd = (problem: (typeof problems)[number]) =>
    !!direction &&
    problem.openEnds === true &&
    problem.points.every((p) =>
      contours.some(({ edges, hole }) => !hole && containsContourPoint(edges, p)),
    );
  for (const [index, problem] of problems.entries()) {
    const overlap = problem.detail.includes('重叠');
    check(
      `topology-${index}`,
      overlap ? 'OVERLAP' : 'CONTOUR',
      isInternalEnd(problem) ? 'WARN' : 'ERROR',
      overlap ? '重叠图元' : '轮廓拓扑',
      problem.detail,
      problem.entityIds,
      problem.points.map(marker),
    );
  }
  check(
    'closed',
    'CONTOUR',
    !contours.length || problems.some((problem) => !isInternalEnd(problem)) ? 'ERROR' : 'PASS',
    '闭合轮廓',
    contours.length
      ? `识别 ${contours.filter((contour) => !contour.hole).length} 个外环、${contours.filter((contour) => contour.hole).length} 个内环。端点合并阈值 ${tolerance} mm。`
      : '找不到可用的闭合区域，请检查边界和端点。',
    result.boundary.map(({ entity }) => entity.id),
  );
  const { min, max } = result.bounds;
  const outside = result.hidden.flatMap(({ entity, points }) => {
    const point = points.find(
      ({ x, y }) =>
        x < min.x - tolerance ||
        x > max.x + tolerance ||
        y < min.y - tolerance ||
        y > max.y + tolerance,
    );
    return point ? [{ id: entity.id, point }] : [];
  });
  if (result.hidden.length)
    check(
      'hidden',
      'CONTOUR',
      outside.length ? 'WARN' : 'PASS',
      '不可见轮廓范围',
      outside.length
        ? `虚线超出外轮廓包围范围，允许偏差 ${tolerance} mm。`
        : '虚线位于外轮廓包围范围内。',
      outside.map(({ id }) => id),
      outside.map(({ point }) => marker(point)),
    );
  return result;
}

export type BoundedProjection = AuditedDrawingView & {
  direction: ProjectionDirection;
  bounds: Bounds2;
};
