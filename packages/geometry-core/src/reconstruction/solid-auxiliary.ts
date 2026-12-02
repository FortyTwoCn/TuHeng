import type { GeometryDocument } from '@tuheng/contracts';
import type { AuditedDrawingView } from '../audit/audit-view';
import { projectLocal, type ProjectionFrame } from '../projection-frames';
import { distance } from '../vectors';
import { auxiliaryPlanes } from './auxiliary-planes';
import { project2 } from './solid-cell-geometry';
import type { SurfaceEdge } from './solid-surfaces';
import { indexSurfaceInk } from './surface-ink';
import { pointName } from './spatial-wire';
import type { SolidPoint } from './spatial-math';

/** Only drawing vertices have projectors. Tessellation vertices remain mesh details. */
export function solidAuxiliaryPlanes(
  doc: GeometryDocument,
  frames: Map<string, ProjectionFrame>,
  vertices: SolidPoint[],
  edges: SurfaceEdge[],
  views: AuditedDrawingView[],
  tolerance: number,
) {
  if (!doc.auxiliarySystems?.length) return [];
  const nodes = doc.entities.filter((e) => e.kind === 'point' && e.scope !== 'SHEET');
  const base = views.map((v) => ({
    id: v.view.id,
    direction: v.direction!,
    frame: frames.get(v.view.id)!,
    nodes: nodes.filter((e) => e.viewId === v.view.id).filter((e) => e.kind === 'point'),
    ink: indexSurfaceInk([...v.boundary, ...v.hidden], tolerance),
  }));
  const points = vertices.flatMap((position) => {
    const matches = base.flatMap((view) => {
      const p = projectLocal(view.frame, position);
      return view.nodes
        .filter((e) => distance(p, e.position) <= tolerance)
        .map((node) => ({
          source: { viewId: view.id, entityId: node.id },
          name: pointName(node, view.direction).name,
        }));
    });
    if (new Set(matches.map((m) => m.source.viewId)).size < 2) return [];
    const names = new Set(matches.flatMap((m) => (m.name ? [m.name] : [])));
    return [
      {
        position,
        name: names.size === 1 ? [...names][0] : '',
        sources: matches.map((m) => m.source),
      },
    ];
  });
  const segments = edges.map(({ vertices: [i, j], surfaceIds }) => {
    const a = vertices[i],
      b = vertices[j];
    const sources = base.flatMap((view) =>
      Array.from(
        view.ink(project2(a, view.direction), project2(b, view.direction)).keys(),
        ({ entity }) => ({ viewId: view.id, entityId: entity.id }),
      ),
    );
    return { points: [a, b] as [SolidPoint, SolidPoint], surfaceIds, sources };
  });
  return auxiliaryPlanes(doc, frames, vertices, points, segments);
}
