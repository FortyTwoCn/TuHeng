import type { ReconstructedSolid3D, SurfaceLinkedSpan } from '@tuheng/geometry-core';
import type { LinkedFace } from './useSolidPreview';
import type { SceneColors } from './scene-theme';
import {
  sceneProjection,
  type SolidCamera,
  type Point3,
  type ScreenPoint,
  dot,
} from './scene-camera';

export type SolidStyle = {
  transparent: boolean;
  wireframe: boolean;
  highlighted: ReadonlySet<number>;
  palette: SceneColors;
};
export const translucentHighlightOpacity = 0.58;
export function shellOpacity(style: SolidStyle, back: boolean) {
  if (style.wireframe) return 0.26;
  return style.transparent ? (back ? 0.19 : 0.43) : 1;
}

export type SolidView = ReturnType<typeof projectSolid>;
export function projectSolid(
  solid: ReconstructedSolid3D,
  camera: SolidCamera,
  width: number,
  height: number,
  auxiliary: boolean,
) {
  const projection = sceneProjection(
    auxiliary ? solid.displayBounds : solid.bounds,
    camera,
    width,
    height,
  );
  const points = solid.vertices.map(projection.at);
  return { ...projection, points, width, height };
}

export function linkedSurfaces(
  solid: ReconstructedSolid3D,
  ids?: ReadonlySet<string>,
  linked?: LinkedFace,
) {
  if (linked?.surfaceId !== undefined) return new Set([linked.surfaceId]);
  if (linked?.surfaceIds) return new Set(linked.surfaceIds);
  const result = new Set<number>();
  for (const id of ids ?? [])
    for (const surface of solid.entityToSurfaceIds[id] ?? []) result.add(surface);
  if (linked && !linked.entityIds && !linked.entityId)
    for (const surface of solid.surfaces)
      if (surface.linkedByView[linked.viewId]) result.add(surface.id);
  return result;
}

export function surfaceDrawingLinks(solid: ReconstructedSolid3D, face: LinkedFace) {
  const ids = face.surfaceId === undefined ? face.surfaceIds : [face.surfaceId];
  if (!ids) return;
  const surfaces = ids.map((id) => solid.surfaces[id]);
  const full = new Set(surfaces.flatMap((surface) => surface.fullLinkedEntityIds));
  const partial = new Map<string, SurfaceLinkedSpan>();
  for (const surface of surfaces)
    for (const spans of Object.values(surface.linkedSpansByView))
      for (const span of spans)
        if (!full.has(span.entityId))
          partial.set(JSON.stringify([span.entityId, span.t0, span.t1]), span);
  return { entityIds: [...full], spans: [...partial.values()] };
}

export function pickSolidFace(
  solid: ReconstructedSolid3D,
  view: SolidView,
  x: number,
  y: number,
): LinkedFace | undefined {
  const side = (a: ScreenPoint, b: ScreenPoint) =>
    (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
  let nearest = -Infinity,
    owner: number | undefined;
  for (const [i, t] of solid.triangles.entries()) {
    const a = view.points[t[0]],
      b = view.points[t[1]],
      c = view.points[t[2]];
    const wa = side(b, c),
      wb = side(c, a),
      wc = side(a, b),
      sum = wa + wb + wc;
    if (Math.abs(sum) < 1e-8 || wa * sum < 0 || wb * sum < 0 || wc * sum < 0) continue;
    const depth = (a.depth * wa + b.depth * wb + c.depth * wc) / sum;
    if (depth > nearest) {
      nearest = depth;
      owner = solid.triangleSurfaceIds[i];
    }
  }
  if (owner === undefined) return;
  const s = solid.surfaces[owner];
  return {
    surfaceId: owner,
    viewId: Object.keys(s.linkedByView)[0] ?? '',
    entityIds: s.linkedEntityIds,
  };
}
export const diffuse = (normal: Point3) => Math.max(0, dot(normal, [0.38, 0.47, 0.79]));
