import type { GeometryDocument } from '@tuheng/contracts';
import { liftLocal, projectLocal, type ProjectionFrame } from '../projection-frames';
import { projectionFamily } from '../projection-coordinates';
import { referenceKey } from '../references';
import { distance } from '../vectors';
import { bounds3, type SolidPoint } from './spatial-math';
import type { ProjectionSource } from './spatial-wire';
import { indexSurfaceInk } from './surface-ink';
import { sampleContourPaths } from '../audit/contour-sampling';

export type AuxiliaryPlane = {
  viewId: string;
  name: string;
  axisName: string;
  axisKey: string;
  frame: ProjectionFrame;
  corners: SolidPoint[];
  axis: [SolidPoint, SolidPoint];
  sources: ProjectionSource[];
  feet: {
    point: SolidPoint;
    foot: SolidPoint;
    name: string;
    label: string;
    sources: ProjectionSource[];
    highlightSources?: ProjectionSource[];
  }[];
  segments: {
    points: [SolidPoint, SolidPoint];
    sources: ProjectionSource[];
    surfaceIds?: number[];
  }[];
};
type PointFeature = { position: SolidPoint; name: string; sources: ProjectionSource[] };
type LineFeature = AuxiliaryPlane['segments'][number];
function extend(sources: ProjectionSource[], viewId: string, id: string) {
  if (!sources.some((s) => s.entityId === id)) sources.push({ viewId, entityId: id });
}

/** Unfolding changes paper coordinates only. Foot and ray always use an orthogonal world projection. */
export function auxiliaryPlanes(
  doc: GeometryDocument,
  frames: Map<string, ProjectionFrame>,
  positions: SolidPoint[],
  points: PointFeature[],
  lines: LineFeature[],
): AuxiliaryPlane[] {
  const systems = doc.auxiliarySystems ?? [];
  if (!systems.length) return [];
  const bounds = bounds3([[0, 0, 0], ...positions]),
    margin = Math.max(3, ...bounds.size) * 0.17;
  const boxCorners: SolidPoint[] = [];
  for (const x of [bounds.min[0], bounds.max[0]])
    for (const y of [bounds.min[1], bounds.max[1]])
      for (const z of [bounds.min[2], bounds.max[2]]) boxCorners.push([x, y, z]);
  const views = new Map(doc.views.map((v) => [v.id, v]));
  return systems.map((system, index) => {
    const viewId = system.newViewId,
      frame = frames.get(viewId)!,
      name = views.get(viewId)!.name;
    const coords = boxCorners.map((p) => projectLocal(frame, p));
    const minX = Math.min(0, ...coords.map((p) => p.x)) - margin,
      maxX = Math.max(0, ...coords.map((p) => p.x)) + margin;
    const minY = Math.min(0, ...coords.map((p) => p.y)),
      maxY = Math.max(0, ...coords.map((p) => p.y));
    const at = (x: number, y: number) => liftLocal(frame, { x, y });
    const axisKey = referenceKey({ kind: 'projectionAxis', systemId: system.id });
    const entities = doc.entities.filter((e) => e.viewId === viewId && e.scope !== 'SHEET');
    const nodes = entities.filter((e) => e.kind === 'point');
    const ink = indexSurfaceInk(
      sampleContourPaths(
        doc,
        entities.filter((e) => e.kind === 'segment' || e.kind === 'polyline'),
        doc.settings.tolerance,
      ),
      doc.settings.tolerance,
    );
    const suffix = { V: '′', H: '', W: '″' }[projectionFamily(doc, viewId)];
    const number = /\d+$/.exec(system.name)?.[0] ?? String(index + 1);
    const feet = points.map(({ position, name, sources }) => {
      const local = projectLocal(frame, position);
      for (const node of nodes)
        if (distance(node.position, local) <= doc.settings.tolerance)
          extend(sources, viewId, node.id);
      return {
        point: position,
        name,
        foot: liftLocal(frame, local),
        label: name ? name.toLowerCase() + number + suffix : '',
        sources,
      };
    });
    const segments = lines.flatMap(
      ({ points: [a, b], sources, surfaceIds }): AuxiliaryPlane['segments'] => {
        const p = projectLocal(frame, a),
          q = projectLocal(frame, b);
        if (distance(p, q) < 1e-8) return [];
        for (const { entity } of ink(p, q).keys()) extend(sources, viewId, entity.id);
        return [{ points: [liftLocal(frame, p), liftLocal(frame, q)], sources, surfaceIds }];
      },
    );
    const low = minY < 0 ? minY - margin : 0,
      high = maxY > 0 || !minY ? maxY + margin : 0;
    return {
      viewId,
      name,
      axisName: system.name,
      axisKey,
      frame,
      corners: [at(minX, low), at(maxX, low), at(maxX, high), at(minX, high)],
      axis: [at(minX, 0), at(maxX, 0)],
      sources: [
        { viewId, entityId: axisKey },
        ...entities.map((e) => ({ viewId, entityId: e.id })),
      ],
      feet,
      segments,
    };
  });
}
