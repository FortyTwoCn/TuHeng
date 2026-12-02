import type { GeometryDocument } from '@tuheng/contracts';
import type { AuditedDrawingView } from '../audit/audit-view';
import { contourLineRole, isContourEntity } from '../audit/drawing-contours';
import { sampleContourPaths } from '../audit/contour-sampling';
import { projectLocal, type ProjectionFrame } from '../projection-frames';
import { fromProjectionPlane, toProjectionPlane } from '../projection-coordinates';
import { distance } from '../vectors';
import { project2, viewAxes3 } from './solid-cell-geometry';
import { dot3, sub3, type SolidPoint } from './spatial-math';
import { meshEdges, type Mesh } from './solid-reprojection';
import { linkSurfaceProjections, type SurfaceView } from './surface-projection';
import { indexSurfaceInk } from './surface-ink';
import type { SurfaceLinkedSpan } from './surface-linked-spans';

type Cylinder = { origin: SolidPoint; direction: SolidPoint; radius: number };
export type SurfaceEdge = { vertices: [number, number]; surfaceIds: [number, number] };
export type SolidSurface = {
  id: number;
  kind: 'PLANAR' | 'CYLINDRICAL' | 'CURVED';
  normal?: SolidPoint;
  cylinder?: Cylinder;
  triangleIndices: number[];
  boundaryLoops: number[][];
  /** Includes partial associations for source tracing. */
  linkedEntityIds: string[];
  linkedByView: Record<string, string[]>;
  fullLinkedEntityIds: string[];
  linkedSpansByView: Record<string, SurfaceLinkedSpan[]>;
};
function curveProfiles(doc: GeometryDocument, views: AuditedDrawingView[]) {
  const profiles = new Map<string, { key: string; cylinder?: Cylinder }>();
  const entities = new Map(doc.entities.map((e) => [e.id, e]));
  const planes = views.flatMap((view) => {
    const direction = view.direction!;
    const [u, v, depth] = viewAxes3[direction];
    const paths = [...view.boundary, ...view.hidden].filter((p) =>
      ['circle', 'arc', 'ellipse', 'curve'].includes(p.entity.kind),
    );
    if (!paths.length) return [];
    for (const { entity } of paths) {
      if (entity.kind !== 'circle' && entity.kind !== 'arc') {
        profiles.set(entity.id, { key: entity.id });
        continue;
      }
      const center = entities.get(entity.center);
      if (center?.kind !== 'point') continue;
      const p = toProjectionPlane(view.view, direction, center.position);
      const origin: SolidPoint = [0, 0, 0],
        axis: SolidPoint = [0, 0, 0];
      origin[u] = p.x;
      origin[v] = p.y;
      axis[depth] = 1;
      profiles.set(entity.id, {
        key: JSON.stringify([direction, p.x, p.y, entity.radius]),
        cylinder: { origin, direction: axis, radius: entity.radius },
      });
    }
    return [{ depth, direction, ink: indexSurfaceInk(paths, 1e-6) }];
  });
  return (mesh: Mesh, i: number) => {
    for (const { depth, direction, ink } of planes) {
      if (Math.abs(mesh.normals[i][depth]) > 1e-7) continue;
      const points = mesh.triangles[i].map((v) => project2(mesh.vertices[v], direction));
      const spans = points.map((p, k) => distance(p, points[(k + 1) % 3]));
      const k = spans.indexOf(Math.max(...spans));
      for (const { entity } of ink(points[k], points[(k + 1) % 3]).keys())
        return profiles.get(entity.id);
    }
  };
}

export function solidSurfaces(
  doc: GeometryDocument,
  mesh: Mesh,
  views: AuditedDrawingView[],
  frames: Map<string, ProjectionFrame>,
  tolerance: number,
) {
  const ridges = meshEdges(mesh),
    neighbors = mesh.triangles.map(() => [] as number[]);
  for (const {
    faces: [a, b],
  } of ridges) {
    neighbors[a].push(b);
    neighbors[b].push(a);
  }
  const profile = curveProfiles(doc, views),
    curves = mesh.triangles.map((_, i) => profile(mesh, i));
  const owners = mesh.triangles.map(() => -1),
    surfaces: SolidSurface[] = [];
  const cosine = Math.cos((2 * Math.PI) / 180);
  for (const [seed, triangle] of mesh.triangles.entries()) {
    if (owners[seed] !== -1) continue;
    const id = surfaces.length,
      normal = mesh.normals[seed],
      point = mesh.vertices[triangle[0]],
      curve = curves[seed];
    const group = [seed];
    owners[seed] = id;
    for (let j = 0; j < group.length; j++)
      for (const next of neighbors[group[j]]) {
        if (owners[next] !== -1 || curves[next]?.key !== curve?.key) continue;
        if (
          !curve &&
          (dot3(normal, mesh.normals[next]) < cosine ||
            mesh.triangles[next].some(
              (v) => Math.abs(dot3(sub3(mesh.vertices[v], point), normal)) > 1e-6,
            ))
        )
          continue;
        owners[next] = id;
        group.push(next);
      }
    surfaces.push({
      id,
      kind: curve ? (curve.cylinder ? 'CYLINDRICAL' : 'CURVED') : 'PLANAR',
      normal: curve ? undefined : normal,
      cylinder: curve?.cylinder,
      triangleIndices: group,
      boundaryLoops: [],
      linkedEntityIds: [],
      linkedByView: Object.create(null),
      fullLinkedEntityIds: [],
      linkedSpansByView: Object.create(null),
    });
  }
  // Directed half-edges delimit the exterior and every hole of each connected surface.
  const surfaceEdges: SurfaceEdge[] = [];
  const outgoing = surfaces.map(() => new Map<number, number[]>());
  for (const {
    a,
    b,
    faces: [f, g],
  } of ridges) {
    if (owners[f] === owners[g]) continue;
    surfaceEdges.push({ vertices: [a, b], surfaceIds: [owners[f], owners[g]] });
    for (const [face, from, to] of [
      [f, a, b],
      [g, b, a],
    ]) {
      const adj = outgoing[owners[face]],
        ends = adj.get(from);
      if (ends) ends.push(to);
      else adj.set(from, [to]);
    }
  }
  for (const [id, adj] of outgoing.entries())
    while (adj.size) {
      const first = adj.keys().next().value!,
        ring = [first];
      let v = first;
      do {
        const next = adj.get(v)!;
        const end = next.pop()!;
        if (!next.length) adj.delete(v);
        v = end;
        if (v !== first) ring.push(v);
      } while (v !== first);
      surfaces[id].boundaryLoops.push(ring);
    }
  const projections: SurfaceView[] = views.map((view) => {
    const direction = view.direction!,
      normal: SolidPoint = [0, 0, 0];
    normal[viewAxes3[direction][2]] = 1;
    return {
      viewId: view.view.id,
      normal,
      project: (p) => project2(p, direction),
      toLocal: (p) => fromProjectionPlane(view.view, direction, p),
      paths: [...view.boundary, ...view.hidden],
    };
  });
  for (const system of doc.auxiliarySystems ?? []) {
    const frame = frames.get(system.newViewId)!;
    const entities = doc.entities.filter(
      (e) =>
        e.viewId === system.newViewId &&
        e.scope !== 'SHEET' &&
        isContourEntity(e) &&
        ['VISIBLE', 'HIDDEN'].includes(contourLineRole(e)),
    );
    projections.push({
      viewId: system.newViewId,
      normal: frame.normal,
      project: (p) => projectLocal(frame, p),
      toLocal: (p) => p,
      paths: sampleContourPaths(doc, entities, tolerance),
    });
  }
  return {
    surfaces,
    surfaceEdges,
    triangleSurfaceIds: owners,
    ...linkSurfaceProjections(
      mesh,
      ridges,
      surfaces,
      owners,
      projections,
      doc.entities.filter((e) => e.kind === 'point').filter((e) => e.scope !== 'SHEET'),
      tolerance,
    ),
  };
}
