/* V/H 投影提供互补的空间坐标，匹配后重建有限点线面并保留二维来源。 */
import type { GeometryDocument } from '@tuheng/contracts';
import { distance } from '../vectors';
import { projectionPlaneAxes, type ProjectionDirection } from '../projection-coordinates';
import {
  reconstructSpatialFaces,
  type SpatialFace,
  type SpatialRightAngle,
  type SpatialSegment,
} from './spatial-faces';
import { bounds3, type SolidBounds, type SolidPoint } from './spatial-math';
import {
  type ProjectionSource,
  type SpatialPoint,
  type SpatialProjection,
  type SpatialProjectionAnalysis,
} from './spatial-projections';

export type SpatialProjectionPlane = {
  direction: ProjectionDirection;
  corners: SolidPoint[];
  label: SolidPoint;
  viewId: string;
};
type ProjectedLine<Source = ProjectionSource> = {
  points: [SolidPoint, SolidPoint];
  source: Source;
};

export type ReconstructedSpatial3D = {
  kind: 'DESCRIPTIVE_GEOMETRY';
  points: SpatialPoint[];
  segments: SpatialSegment[];
  faces: SpatialFace[];
  rightAngles: SpatialRightAngle[];
  projectionPlanes: SpatialProjectionPlane[];
  projectionRays: ProjectedLine<SpatialProjection>[];
  projectedSegments: ProjectedLine[];
  axis: [SolidPoint, SolidPoint];
  bounds: SolidBounds;
  displayBounds: SolidBounds;
  sourceViewMapping: { direction: ProjectionDirection; viewId: string; entityIds: string[] }[];
  confidenceNote: string;
  warnings: string[];
};

const lift = (direction: ProjectionDirection, u: number, v: number): SolidPoint =>
  direction === 'V' ? [u, 0, v] : direction === 'H' ? [u, v, 0] : [0, u, v];

export function reconstructSpatial3D(
  doc: GeometryDocument,
  analysis: SpatialProjectionAnalysis,
  warnings: string[],
): ReconstructedSpatial3D {
  const { points, segments } = analysis;
  const positions = new Map(points.map(({ id, position }) => [id, position]));
  const { faces, markers, limited } = reconstructSpatialFaces(
    segments,
    positions,
    doc.settings.tolerance,
  );
  const bounds = bounds3(points.map(({ position }) => position));
  const content = bounds3([...positions.values(), ...faces.flatMap(({ points }) => points)]);
  const margin = Math.max(1, ...content.size) * 0.14;
  const min = content.min.map((n) => Math.min(0, n) - margin) as SolidPoint;
  const max = content.max.map((n) => Math.max(0, n) + margin) as SolidPoint;
  const directions = analysis.views;
  const projectionPlanes = directions.map(({ direction, view }): SpatialProjectionPlane => {
    const axis = { x: 0, y: 1, z: 2 } as const;
    const [u, v] = projectionPlaneAxes[direction].map((name) => axis[name]);
    const at = (u: number, v: number) => lift(direction, u, v);
    return {
      direction,
      corners: [at(min[u], min[v]), at(max[u], min[v]), at(max[u], max[v]), at(min[u], max[v])],
      label: at(max[u] - margin * 0.4, max[v] - margin * 0.4),
      viewId: view.id,
    };
  });
  const projectionRays = points.flatMap(({ position, projections }) =>
    projections.map((projection): ProjectedLine<SpatialProjection> => ({
      points: [
        position,
        lift(projection.direction, projection.projected.x, projection.projected.y),
      ],
      source: projection,
    })),
  );
  const pointById = new Map(points.map((point) => [point.id, point]));
  const viewDirection = new Map(directions.map(({ direction, view }) => [view.id, direction]));
  const projectedSegments = segments.flatMap(({ sources, ends }) =>
    sources.flatMap((source): ProjectedLine[] => {
      const direction = viewDirection.get(source.viewId);
      if (!direction) return [];
      const [a, b] = ends.map((id) =>
        pointById.get(id)?.projections.find((p) => p.direction === direction),
      );
      if (!a || !b || distance(a.projected, b.projected) <= 1e-8) return [];
      return [
        {
          source,
          points: [
            lift(direction, a.projected.x, a.projected.y),
            lift(direction, b.projected.x, b.projected.y),
          ],
        },
      ];
    }),
  );
  const sourceViewMapping = directions.map(({ direction, view }) => ({
    direction,
    viewId: view.id,
    entityIds: [
      ...new Set(
        [
          ...points.flatMap(({ projections }) => projections),
          ...segments.flatMap(({ sources }) => sources),
        ]
          .filter(({ viewId }) => viewId === view.id)
          .map(({ entityId }) => entityId),
      ),
    ],
  }));
  if (limited) warnings.push('空间面片已达到识别上限，仍可查看已配对的点与线。');
  return {
    kind: 'DESCRIPTIVE_GEOMETRY',
    points,
    segments,
    faces,
    rightAngles: markers,
    bounds,
    displayBounds: bounds3([min, max]),
    projectionPlanes,
    projectionRays,
    projectedSegments,
    axis: [
      [min[0], 0, 0],
      [max[0], 0, 0],
    ],
    sourceViewMapping,
    confidenceNote: '按同名点与投影对应还原空间坐标。面片取自闭合共面边界和相交解线。',
    warnings,
  };
}
