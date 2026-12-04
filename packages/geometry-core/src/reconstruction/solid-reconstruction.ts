/* 组合体重建共用审核轮廓。只在证据约束成立时返回场景，并保留各面的投影来源。 */
import { GeometryDocument, type Vec2 } from '@tuheng/contracts';
import { drawingAuditReport, type DrawingAuditReport } from '../audit/audit-report';
import { inspectDrawing } from '../audit/drawing-audit';
import { projectionPlaneAxes, type ProjectionDirection } from '../projection-coordinates';
import { type AuditedDrawingView } from '../audit/audit-view';
import { formatGeometryError, formatJsonIssue } from '../document/json-issues';
import { normalizeSolidViews } from './solid-alignment';
import { cellBoundaryPanels } from './solid-cell-boundary';
import { partitionSolid } from './solid-cell-partition';
import { solveCellVisibility } from './solid-cell-visibility';
import { profileCandidates } from './solid-profile-cells';
import { verifyMeshProjections } from './solid-reprojection';
import { meshSolidPanels, type SolidTriangle } from './solid-mesh';
import { solidPanels } from './solid-panels';
import { solidSurfaces, type SolidSurface, type SurfaceEdge } from './solid-surfaces';
import { solidAuxiliaryPlanes } from './solid-auxiliary';
import type { AuxiliaryPlane } from './auxiliary-planes';
import { projectionFrames } from '../projection-frames';
import { bounds3, type SolidBounds, type SolidPoint } from './spatial-math';
import { reconstructSpatial3D, type ReconstructedSpatial3D } from './spatial-reconstruction';

export type ReconstructedSolid3D = {
  kind: 'SOLID';
  vertices: SolidPoint[];
  triangles: SolidTriangle[];
  normals: SolidPoint[];
  edges: [SolidPoint, SolidPoint][];
  bounds: SolidBounds;
  volumeMm3: number;
  surfaces: SolidSurface[];
  triangleSurfaceIds: number[];
  surfaceEdges: SurfaceEdge[];
  entityToSurfaceIds: Record<string, number[]>;
  linkedPointPositions: Record<string, { viewId: string; position: Vec2 }>;
  auxiliaryPlanes: AuxiliaryPlane[];
  displayBounds: SolidBounds;
  faceSources: { viewId: string; entityId: string }[];
  sourceViewMapping: {
    direction: ProjectionDirection;
    viewId: string;
    axes: (typeof projectionPlaneAxes)[ProjectionDirection];
    entityIds: string[];
    triangleIndices: number[];
  }[];
  reconstructionMethod: 'ORTHOGONAL_CONTOUR_INTERSECTION' | 'PROJECTION_CELL_DECOMPOSITION';
  verification?: {
    cells: number;
    coarseBoxes: number;
    explainedEntities: number;
    sampledEdges: number;
    cylindricalCuts: number;
  };
  confidenceNote: string;
  warnings: string[];
};

type ReconstructionFailure = { ok: false; reason: string; audit: DrawingAuditReport };
export type SolidReconstructionResult =
  { ok: true; solid: ReconstructedSolid3D; audit: DrawingAuditReport } | ReconstructionFailure;
export type ReconstructedDrawing3D = ReconstructedSolid3D | ReconstructedSpatial3D;
export type DrawingReconstructionResult =
  { ok: true; scene: ReconstructedDrawing3D; audit: DrawingAuditReport } | ReconstructionFailure;

export function reconstructDrawing3D(
  doc: GeometryDocument,
  options?: { requireAnswer?: boolean },
): DrawingReconstructionResult {
  const { report: audit, views, spatial } = inspectDrawing(doc, options);
  if (!audit.canReconstruct3D) {
    const blockers = audit.checks.filter(({ severity }) => severity === 'ERROR');
    return {
      ok: false,
      audit,
      reason: blockers.length
        ? blockers
            .slice(0, 3)
            .map(({ title, detail }) => `${title}，${detail}`)
            .join('；')
        : '需要至少两张正交投影才能重建三维实体。',
    };
  }
  const warnings = audit.checks
    .filter(({ severity }) => severity === 'WARN')
    .map(({ detail }) => detail);
  try {
    if (spatial) return { ok: true, audit, scene: reconstructSpatial3D(doc, spatial, warnings) };
    const usable = views.filter(({ direction, contours }) => direction && contours.length);
    const aligned = normalizeSolidViews(usable, audit.toleranceMm);
    try {
      return {
        ok: true,
        audit,
        scene: reconstructOrthographic(doc, aligned, audit.toleranceMm, [...warnings]),
      };
    } catch (error) {
      if (aligned === usable) throw error;
      // A valid small feature may need the full precision of the original projection.
      try {
        return {
          ok: true,
          audit,
          scene: reconstructOrthographic(doc, usable, audit.toleranceMm, warnings),
        };
      } catch {
        throw error;
      }
    }
  } catch (error) {
    const reason = formatGeometryError(error, '无法解析投影交集。');
    return {
      ok: false,
      reason,
      audit: drawingAuditReport(
        audit.toleranceMm,
        [
          ...audit.checks,
          {
            id: 'solid-closure',
            category: 'CONTOUR',
            severity: 'ERROR',
            title: '三维交集闭合性',
            detail: reason,
            viewIds: views.filter(({ contours }) => contours.length).map(({ view }) => view.id),
            entityIds: [],
            markers: [],
          },
        ],
        false,
        audit.reconstructionKind,
      ),
    };
  }
}

function reconstructOrthographic(
  doc: GeometryDocument,
  usable: AuditedDrawingView[],
  tolerance: number,
  warnings: string[],
): ReconstructedSolid3D {
  const hasHidden = usable.some(({ hidden }) => hidden.length);
  const complex =
    hasHidden ||
    usable.some(({ boundary, contours }) => {
      const envelopeIds = new Set(
        contours.flatMap(({ edges }) => edges.map(({ entityId }) => entityId)),
      );
      return boundary.some(({ entity }) => !envelopeIds.has(entity.id));
    });
  const ambiguous = complex && usable.length === 2;
  if (ambiguous) warnings.push('两视图存在内部凹槽或厚度多解，建议补齐第三视图以约束三维实体。');
  let mesh: ReturnType<typeof meshSolidPanels> | undefined;
  let verification: ReconstructedSolid3D['verification'];
  if (complex) {
    try {
      const curvedViews = usable.filter((v) =>
        v.boundary.some((p) => ['arc', 'circle', 'ellipse', 'curve'].includes(p.entity.kind)),
      );
      if (curvedViews.length >= 2 && usable.length === 3) {
        for (const build of profileCandidates(usable, tolerance)) {
          try {
            const candidate = build();
            const verified = verifyMeshProjections(candidate.mesh, usable, tolerance);
            if (!verified) continue;
            mesh = candidate.mesh;
            verification = {
              cells: candidate.cells,
              coarseBoxes: candidate.boxes,
              explainedEntities: verified.measured,
              sampledEdges: verified.samples,
              cylindricalCuts: candidate.cylindricalCuts,
            };
            break;
          } catch {
            // Another sweep direction or the visibility solver can resolve this profile.
          }
        }
      }
      if (!mesh) {
        const partition = partitionSolid(usable, tolerance);
        const solved = solveCellVisibility(partition);
        if (solved.status !== 'SOLVED')
          throw Error(
            solved.status === 'LIMIT'
              ? '实线与虚线的一致性搜索已达到计算上限。'
              : '部分实线或虚线无法由同一个闭合实体解释，请核对边界与遮挡。',
          );
        mesh = meshSolidPanels(cellBoundaryPanels(partition, solved.cells));
        verification = {
          cells: partition.cells.length,
          coarseBoxes: partition.boxes,
          explainedEntities: solved.measured,
          sampledEdges: solved.samples,
          cylindricalCuts: partition.bores.length,
        };
      }
    } catch (error) {
      if (hasHidden && !ambiguous) throw error;
      warnings.push('内部线无法全部求解，当前预览采用闭合轮廓的正交交集。');
    }
  }
  if (!mesh) {
    const panels = solidPanels(usable);
    if (!panels.length) throw Error('投影正交交集为空或缺少可封闭的实体边界。');
    mesh = meshSolidPanels(panels);
  }
  const frames = projectionFrames(doc);
  const topology = solidSurfaces(doc, mesh, usable, frames, tolerance);
  const planes = solidAuxiliaryPlanes(
    doc,
    frames,
    mesh.vertices,
    topology.surfaceEdges,
    usable,
    tolerance,
  );
  const sourceViewMapping = usable.map((item) => {
    const direction = item.direction!;
    const axes = projectionPlaneAxes[direction];
    return {
      direction,
      viewId: item.view.id,
      axes,
      entityIds: [...item.boundary, ...item.hidden, ...item.centers].map(({ entity }) => entity.id),
      triangleIndices: topology.surfaces
        .filter((s) => s.linkedByView[item.view.id])
        .flatMap((s) => s.triangleIndices),
    };
  });
  const directions = sourceViewMapping.map(({ direction }) => direction).join('/');
  const confidenceNote = verification
    ? `在 ${verification.cells} 个候选空间单元上求解，${verification.explainedEntities} 个实线与虚线图元通过投影一致性检查。`
    : usable.length === 2
      ? `基于 ${directions} 双视图正交推演，第三方向的不可见结构可能存在多种解。`
      : '按三张正交投影封闭轮廓的公共体积推演。所得实体表示各投影共同约束的范围。';
  return {
    ...mesh,
    ...topology,
    auxiliaryPlanes: planes,
    displayBounds: planes.length
      ? bounds3([mesh.bounds.min, mesh.bounds.max, ...planes.flatMap((p) => p.corners)])
      : mesh.bounds,
    kind: 'SOLID',
    sourceViewMapping,
    reconstructionMethod: verification
      ? 'PROJECTION_CELL_DECOMPOSITION'
      : 'ORTHOGONAL_CONTOUR_INTERSECTION',
    verification,
    confidenceNote,
    warnings,
  };
}

export function auditDrawing(
  doc: GeometryDocument,
  options?: { requireAnswer?: boolean },
): DrawingAuditReport {
  const parsed = GeometryDocument.safeParse(doc);
  if (!parsed.success) {
    const checks = parsed.error.issues.map((issue, i) => {
      const entity =
        issue.path[0] === 'entities' && typeof issue.path[1] === 'number'
          ? doc.entities?.[issue.path[1]]
          : undefined;
      return {
        id: 'document-' + i,
        category: 'CONTOUR' as const,
        severity: 'ERROR' as const,
        title: '图纸结构',
        detail: formatJsonIssue(issue),
        markers: [],
        entityIds: entity?.id ? [entity.id] : [],
        viewIds: entity?.viewId ? [entity.viewId] : [],
      };
    });
    return drawingAuditReport(doc.settings?.tolerance ?? 0.05, checks, false, undefined);
  }
  return reconstructDrawing3D(parsed.data, options).audit;
}

/** Compatibility entry point for callers that only accept a solid mesh. */
export function reconstructSolid3D(doc: GeometryDocument): SolidReconstructionResult {
  const result = reconstructDrawing3D(doc);
  if (!result.ok) return result;
  return result.scene.kind === 'SOLID'
    ? { ok: true, solid: result.scene, audit: result.audit }
    : { ok: false, reason: '当前图纸适用于画法几何三维预览。', audit: result.audit };
}
