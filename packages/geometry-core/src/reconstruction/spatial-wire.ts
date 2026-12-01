import type { SolidPoint } from './spatial-math';
import { lineStyleRole, type GeometryDocument, type GeometryEntity, type LayerRole, type Vec2 } from '@tuheng/contracts';
import { pointReferences } from '../document/entity-coordinates';
import {
  toProjectionPlane,
  type DrawingView,
  type ProjectionDirection,
} from '../projection-coordinates';
import { distance } from '../vectors';

export type SpatialRole = LayerRole | 'CONSTRUCTION';
export type ProjectionSource = { viewId: string; entityId: string };
export type SpatialProjection = ProjectionSource & {
  nodeId: string;
  direction: ProjectionDirection;
  position: Vec2;
  projected: Vec2;
};
export type SpatialPoint = {
  id: string;
  name: string;
  position: SolidPoint;
  role: SpatialRole;
  projections: SpatialProjection[];
};
export type ProjectedPoint = SpatialProjection & {
  name?: string;
  primed: boolean;
  role: SpatialRole;
};
export type ProjectionWire = ProjectionSource & {
  ends: [string, string];
  direction: ProjectionDirection;
  role: SpatialRole;
};

export function spatialRole(doc: GeometryDocument, entity: GeometryEntity): SpatialRole {
  const role = doc.layers.find(({ id }) => id === entity.layerId)?.role;
  if (role === 'CONSTRUCTION' || entity.lineStyle === 'CONSTRUCTION') return 'CONSTRUCTION';
  return lineStyleRole(entity.lineStyle) ?? 'CONSTRUCTION';
}

export function pointName(
  point: Extract<GeometryEntity, { kind: 'point' }>,
  direction: ProjectionDirection,
) {
  for (const text of [point.name, ...(point.aliases ?? [])]) {
    const normalized = text.trim().normalize('NFKC').replace(/[’′]/g, "'");
    if (/^p\d+$/i.test(normalized)) continue; // Editor-generated local point number.
    const match = /^([a-z][a-z0-9]*|\d+)('{0,2})$/i.exec(normalized);
    if (!match) continue;
    const marks = match[2].length;
    if (marks && (direction === 'H' || marks !== (direction === 'V' ? 1 : 2))) continue;
    return { name: match[1].toUpperCase(), primed: !!marks };
  }
  return { primed: false };
}

export function projectionWire(
  doc: GeometryDocument,
  views: { view: DrawingView; direction: ProjectionDirection }[],
) {
  const byView = new Map(views.map((v) => [v.view.id, v]));
  const controls = new Set(doc.entities.flatMap(pointReferences));
  const eligible = (e: GeometryEntity) =>
    e.lineStyle !== 'AI_CORRECTION' &&
    e.scope !== 'SHEET' && !['CENTER', 'PHANTOM', 'GUIDE'].includes(e.appearance?.pattern ?? '');
  const endpoints = new Set(
    doc.entities.flatMap((e) =>
      e.kind === 'segment' && eligible(e) && e.lineStyle !== 'CONSTRUCTION'
        ? pointReferences(e)
        : [],
    ),
  );
  const nodes: ProjectedPoint[] = [],
    wires: ProjectionWire[] = [];
  const keys = new Map<string, string>();
  function node(e: GeometryEntity, id: string, p: Vec2) {
    const frame = byView.get(e.viewId)!;
    const name = e.kind === 'point' ? pointName(e, frame.direction) : { primed: false };
    const role = spatialRole(doc, e);
    const shared = nodes.find(
      (q) =>
        q.viewId === e.viewId &&
        (!q.name || !name.name || q.name === name.name) &&
        distance(q.position, p) <= doc.settings.tolerance,
    );
    if (shared) {
      if (name.name && !shared.name) Object.assign(shared, name);
      keys.set(id, shared.nodeId);
      return shared.nodeId;
    }
    nodes.push({
      ...name,
      role,
      nodeId: id,
      viewId: e.viewId,
      entityId: e.id,
      direction: frame.direction,
      position: p,
      projected: toProjectionPlane(frame.view, frame.direction, p),
    });
    keys.set(id, id);
    return id;
  }
  for (const e of doc.entities) {
    if (e.kind !== 'point' || !byView.has(e.viewId) || !eligible(e)) continue;
    if (
      controls.has(e.id) &&
      !endpoints.has(e.id) &&
      !pointName(e, byView.get(e.viewId)!.direction).name
    )
      continue;
    node(e, e.id, e.position);
  }
  for (const e of doc.entities) {
    const v = byView.get(e.viewId);
    if (!v || !eligible(e)) continue;
    const ids =
      e.kind === 'segment'
        ? [keys.get(e.startPoint), keys.get(e.endPoint)]
        : e.kind === 'polyline' && e.lineStyle !== 'CONSTRUCTION'
          ? e.points.map((p, i) => node(e, JSON.stringify([e.id, i]), p))
          : [];
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1],
        b = ids[i];
      if (a && b && a !== b)
        wires.push({
          ends: [a, b],
          entityId: e.id,
          viewId: e.viewId,
          direction: v.direction,
          role: spatialRole(doc, e),
        });
    }
  }
  return { nodes, wires, keys };
}
