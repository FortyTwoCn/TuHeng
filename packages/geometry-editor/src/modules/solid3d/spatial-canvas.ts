import { sceneInk, meanDepth, type Source, type Target } from './scene-ink';
import { paintAuxiliary } from './auxiliary-canvas';
import type { ReconstructedSpatial3D } from '@tuheng/geometry-core';
import { sceneProjection, type Point3, type SolidCamera } from './scene-camera';
import type { LinkedFace } from './useSolidPreview';
import { paintSceneBackground, type SceneColors } from './scene-theme';

export function spatialHighlight(ids?: ReadonlySet<string>, face?: LinkedFace) {
  const selected = new Set(ids);
  if (face?.entityId) selected.add(face.entityId);
  for (const id of face?.entityIds ?? []) selected.add(id);
  return (sources: Source[]) =>
    sources.some(
      ({ entityId, viewId }) =>
        (entityId && selected.has(entityId)) ||
        (face && !face.entityId && !face.entityIds && viewId === face.viewId),
    );
}

export function paintSpatial(
  ctx: CanvasRenderingContext2D,
  scene: ReconstructedSpatial3D,
  width: number,
  height: number,
  palette: SceneColors,
  camera: SolidCamera,
  projections: boolean,
  auxiliary: boolean,
  highlighted: ReturnType<typeof spatialHighlight>,
) {
  const { at } = sceneProjection(scene.displayBounds, camera, width, height);
  const targets: Target[] = [];
  const {
    roles,
    planes: planeColors,
    axis: axisColor,
    rayOpacity,
    projected,
    linked,
    halo,
  } = palette.spatial;
  paintSceneBackground(ctx, width, height, palette.background);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const { path, label, dot } = sceneInk(ctx, halo);
  const planes = scene.projectionPlanes
    .map((plane) => ({ ...plane, screen: plane.corners.map(at) }))
    .sort((a, b) => meanDepth(a.screen) - meanDepth(b.screen));
  for (const plane of planes) {
    const color = planeColors[plane.direction];
    path(plane.screen, color + '18', color + '62', 1);
    const anchor = at(plane.label);
    label(anchor, plane.direction, color, 15);
    targets.push({ points: [anchor], sources: [{ viewId: plane.viewId }], shape: 'point' });
  }
  if (auxiliary)
    targets.push(
      ...paintAuxiliary(ctx, scene.auxiliaryPlanes, at, palette, projections, highlighted),
    );
  const faces = scene.faces
    .map((face) => ({ ...face, screen: face.points.map(at) }))
    .sort((a, b) => meanDepth(a.screen) - meanDepth(b.screen));
  for (const face of faces) {
    const color = roles[face.role],
      active = highlighted(face.sources);
    path(
      face.screen,
      color + (active ? '59' : '34'),
      color + (active ? 'ec' : '95'),
      active ? 2.2 : 1.3,
    );
    targets.push({ points: face.screen, sources: face.sources, shape: 'face' });
  }
  const axis = scene.axis.map(at);
  path(axis, undefined, axisColor, 2.4);
  label(axis[1], 'X', axisColor, 13, -4, -7);
  const origin = at([0, 0, 0]);
  for (const [index, name] of [
    [1, 'Y'],
    [2, 'Z'],
  ] as const) {
    const end: Point3 = [0, 0, 0];
    end[index] = Math.max(
      ...scene.projectionPlanes.flatMap((plane) => plane.corners.map((p) => p[index])),
    );
    const tip = at(end);
    path([origin, tip], undefined, axisColor, 1.5);
    label(tip, name, axisColor, 13, 4, -5);
  }
  label(origin, 'O', axisColor, 13, 5, 13);

  if (projections) {
    ctx.setLineDash([3, 4]);
    for (const { points, source, highlightSources } of scene.projectionRays) {
      const active = highlighted(highlightSources);
      path(
        points.map(at),
        undefined,
        active ? linked : planeColors[source.direction] + rayOpacity,
        active ? 1.7 : 0.85,
      );
    }
    ctx.setLineDash([]);
    for (const { points, sources } of scene.projectedSegments) {
      const screen = points.map(at);
      path(screen, undefined, highlighted(sources) ? linked : projected, 1.2);
      targets.push({ points: screen, sources, shape: 'segment' });
    }
    for (const {
      points: [, point],
      source,
      label: text,
      sources,
    } of scene.projectionRays) {
      const screen = at(point);
      dot(
        screen,
        highlighted(sources) ? linked : planeColors[source.direction],
        highlighted(sources) ? 4.2 : 2.6,
      );
      if (scene.points.length <= 12 || highlighted(sources))
        label(screen, text, planeColors[source.direction], 11, 5, 12);
      targets.push({ points: [screen], sources, shape: 'point' });
    }
  }
  for (const segment of scene.segments) {
    const screen = segment.points.map(at),
      active = highlighted(segment.sources);
    path(screen, undefined, active ? linked : roles[segment.role], active ? 4.4 : 2.8);
    targets.push({ points: screen, sources: segment.sources, shape: 'segment' });
  }
  for (const marker of scene.rightAngles) path(marker.points.map(at), undefined, roles.ANSWER, 1.5);

  for (const { name, position, role, sources } of scene.points) {
    const screen = at(position),
      active = highlighted(sources),
      color = active ? linked : roles[role];
    dot(screen, color, active ? 5.5 : 4.25);
    if (name) label(screen, name, color, 14, 7, -6);
    targets.push({ points: [screen], sources, shape: 'point' });
  }
  return targets;
}
