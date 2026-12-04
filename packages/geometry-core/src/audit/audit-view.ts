/* 单视图先按线型收集边界，再检查闭合、重叠和虚线范围。标记统一回到视图局部坐标。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import {
  CONTOUR_SEGMENT_LIMIT,
  contourLineRole,
  hiddenContourOverlaps,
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
  let sampleCount = 0;
  const entities = doc.entities.filter((e) => e.viewId === view.id && isContourEntity(e));
  const ink = entities.filter((e) => ['VISIBLE', 'HIDDEN'].includes(contourLineRole(e)));
  const centerlines = entities.filter((e) => contourLineRole(e) === 'CENTER');
  const paths = [
    ...sampleContourPaths(doc, ink, tolerance),
    ...sampleContourPaths(doc, centerlines, tolerance),
  ];
  for (const sampled of paths) {
    const { entity, points } = sampled;
    const semanticRole = contourLineRole(entity);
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
  const invalidPatterns = entities
    .filter((entity) => {
      const pattern = entity.appearance?.pattern;
      return (
        (entity.lineStyle.endsWith('_HIDDEN') && pattern && pattern !== 'DASHED') ||
        (entity.lineStyle.endsWith('_VISIBLE') && pattern === 'DASHED')
      );
    })
    .map((entity) => entity.id);
  check(
    'line-style',
    'LINE_STYLE',
    invalidPatterns.length ? 'ERROR' : 'PASS',
    '线型规范',
    invalidPatterns.length
      ? '可见轮廓应使用实线，不可见轮廓应使用虚线。请核对高亮对象的线型。'
      : '可见轮廓使用实线，不可见轮廓使用虚线。中心线与辅助线单独识别。',
    invalidPatterns,
  );
  result.bounds = boundsOf(result.boundary);
  const degenerate = paths.filter(
    ({ points }) =>
      points.length < 2 || points.every((p) => p.x === points[0].x && p.y === points[0].y),
  );
  if (degenerate.length)
    check(
      'degenerate',
      'CONTOUR',
      'ERROR',
      '退化图元',
      '图元没有有效长度，请移动端点或移除重合节点。',
      degenerate.map(({ entity }) => entity.id),
    );
  for (const [i, problem] of hiddenContourOverlaps(result.boundary, result.hidden).entries())
    check(
      `hidden-overlap-${i}`,
      'OVERLAP',
      'ERROR',
      '重叠图元',
      problem.detail,
      problem.entityIds,
      problem.points.map(marker),
    );
  if (!result.bounds) return result;
  const { contours, problems } = extractDrawingContours(result.boundary, tolerance);
  result.contours = contours;
  result.hasOpenEnds = problems.some(({ openEnds }) => openEnds);
  for (const [index, problem] of problems.entries()) {
    const overlap = problem.detail.includes('重叠');
    check(
      `topology-${index}`,
      overlap ? 'OVERLAP' : 'CONTOUR',
      'ERROR',
      overlap ? '重叠图元' : '轮廓拓扑',
      problem.detail,
      problem.entityIds,
      problem.points.map(marker),
    );
  }
  check(
    'closed',
    'CONTOUR',
    !contours.length || result.hasOpenEnds ? 'ERROR' : 'PASS',
    '闭合轮廓',
    result.hasOpenEnds && contours.length
      ? '已识别部分闭环，其余边界仍有悬空端点。'
      : contours.length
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
