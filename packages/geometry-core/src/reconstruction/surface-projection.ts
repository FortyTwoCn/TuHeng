import type { Vec2 } from '@tuheng/contracts';
import type { ContourPath } from '../audit/contour-sampling';
import { distanceToPath } from '../primitives/line-geometry';
import { dot3, sub3, type SolidPoint } from './spatial-math';
import type { Mesh, Ridge } from './solid-reprojection';
import type { SolidSurface } from './solid-surfaces';
import { indexSurfaceInk, type InkCoverage } from './surface-ink';
import { mergeSurfaceInk, type SurfaceLinkedSpan } from './surface-linked-spans';

export type SurfaceView = {
  viewId: string;
  normal: SolidPoint;
  project: (p: SolidPoint) => Vec2;
  toLocal: (p: Vec2) => Vec2;
  paths: ContourPath[];
};
type ViewPoint = { id: string; viewId: string; position: Vec2 };

function pointsOnSpans(nodes: ViewPoint[], spans: SurfaceLinkedSpan[], tolerance: number) {
  const found = new Set<ViewPoint>();
  for (const { points } of spans) {
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const x0 = Math.min(...xs) - tolerance,
      x1 = Math.max(...xs) + tolerance;
    const y0 = Math.min(...ys) - tolerance,
      y1 = Math.max(...ys) + tolerance;
    for (const node of nodes) {
      const p = node.position;
      if (p.x > x1) break;
      if (
        p.x >= x0 &&
        p.y >= y0 &&
        p.y <= y1 &&
        !found.has(node) &&
        distanceToPath(p, points) <= tolerance
      )
        found.add(node);
    }
  }
  return found;
}

export function linkSurfaceProjections(
  mesh: Mesh,
  ridges: Ridge[],
  surfaces: SolidSurface[],
  owners: number[],
  views: SurfaceView[],
  nodes: ViewPoint[],
  tolerance: number,
) {
  const entityToSurfaceIds: Record<string, number[]> = Object.create(null);
  const linkedPointPositions: Record<
    string,
    Pick<ViewPoint, 'viewId' | 'position'>
  > = Object.create(null);
  for (const view of views) {
    const points = mesh.vertices.map(view.project),
      ink = indexSurfaceInk(view.paths, tolerance);
    const coverage = surfaces.map((): InkCoverage => new Map());
    const facing = mesh.normals.map((n) => dot3(n, view.normal));
    for (const {
      a,
      b,
      faces: [first, second],
    } of ridges) {
      const f = owners[first],
        g = owners[second];
      const silhouette = facing[first] > 1e-8 !== facing[second] > 1e-8;
      if (f === g && !silhouette) continue;
      const hits = ink(points[a], points[b]);
      if (!hits.size) continue;
      for (const owner of f === g ? [f] : [f, g]) {
        const axis = surfaces[owner].cylinder?.direction;
        // Side-on walls own the generators. Their flattened rims belong to the end faces.
        if (
          axis &&
          Math.abs(dot3(axis, view.normal)) < 1e-7 &&
          Math.abs(dot3(sub3(mesh.vertices[b], mesh.vertices[a]), axis)) < 1e-7
        )
          continue;
        for (const [path, intervals] of hits) {
          const prior = coverage[owner].get(path);
          if (prior) prior.push(...intervals);
          else coverage[owner].set(path, [...intervals]);
        }
      }
    }
    const viewNodes = nodes
      .filter((n) => n.viewId === view.viewId)
      .sort((a, b) => a.position.x - b.position.x);
    for (const [i, paths] of coverage.entries()) {
      if (!paths.size) continue;
      const spans = Array.from(paths).flatMap(([path, intervals]) =>
        mergeSurfaceInk(path, intervals, view.viewId, view.toLocal, tolerance),
      );
      const full = new Set(spans.filter((s) => s.fullEntity).map((s) => s.entityId));
      for (const { id, viewId, position } of pointsOnSpans(viewNodes, spans, tolerance)) {
        linkedPointPositions[id] = { viewId, position };
        full.add(id);
      }
      const ids = new Set([...spans.map((s) => s.entityId), ...full]);
      const surface = surfaces[i];
      surface.linkedSpansByView[view.viewId] = spans;
      surface.fullLinkedEntityIds.push(...full);
      surface.linkedByView[view.viewId] = [...ids];
      surface.linkedEntityIds.push(...ids);
      for (const id of ids) (entityToSurfaceIds[id] ??= []).push(i);
    }
  }
  return { entityToSurfaceIds, linkedPointPositions };
}
