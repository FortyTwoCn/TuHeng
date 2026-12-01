import type { AuxiliaryPlane } from '@tuheng/geometry-core';
import type { SceneColors } from './scene-theme';
import type { Point3, ScreenPoint } from './scene-camera';
import { meanDepth, sceneInk, type Source, type Target } from './scene-ink';

export function paintAuxiliary(
  ctx: CanvasRenderingContext2D,
  planes: AuxiliaryPlane[],
  at: (p: Point3) => ScreenPoint,
  palette: SceneColors,
  rays: boolean,
  highlighted: (sources: Source[]) => boolean,
  spaceRays = true,
) {
  const targets: Target[] = [],
    { path, label, dot } = sceneInk(ctx, palette.spatial.halo);
  const blue = palette.spatial.auxiliary,
    orange = palette.spatial.foot,
    linked = palette.spatial.linked;
  const ordered = planes
    .map((plane) => ({ plane, screen: plane.corners.map(at) }))
    .sort((a, b) => meanDepth(a.screen) - meanDepth(b.screen));
  for (const { plane, screen } of ordered) {
    const active = highlighted([{ viewId: plane.viewId, entityId: plane.axisKey }]),
      color = active ? linked : blue;
    path(screen, color + (active ? '50' : '38'), color + 'a0', 1.3);
    targets.push({ points: screen, sources: plane.sources, shape: 'face' });
    const axis = plane.axis.map(at);
    path(axis, undefined, color, 2.8);
    const origin = at([0, 0, 0]);
    const distances = axis.map((p) => Math.hypot(p.x - origin.x, p.y - origin.y));
    const end = distances[0] > distances[1] ? 0 : 1;
    label(axis[end], plane.axisName, color, 14, 5, 13);
    const upper = screen[3 - end],
      lower = screen[end];
    const top = upper.y < lower.y ? upper : lower;
    label(top, plane.name, color, 16, 4, -5);
    targets.push({ points: axis, sources: plane.sources, shape: 'segment' });
    if (!rays) continue;
    for (const line of plane.segments) {
      const projected = line.points.map(at),
        active = highlighted(line.sources);
      path(projected, undefined, active ? linked : blue + 'b0', active ? 2.6 : 1.3);
      targets.push({
        points: projected,
        sources: line.sources,
        surfaceIds: line.surfaceIds,
        shape: 'segment',
      });
    }
    for (const { point, foot, label: text, sources, highlightSources } of plane.feet) {
      const q = at(foot),
        active = highlighted(sources);
      const rayActive = highlighted(highlightSources ?? sources);
      if (spaceRays) {
        ctx.setLineDash([4, 4]);
        path([at(point), q], undefined, rayActive ? linked : blue, rayActive ? 2 : 1.35);
        ctx.setLineDash([]);
      }
      dot(q, active ? linked : orange, active ? 4.7 : 3.8);
      if (plane.feet.length <= 16 || active) label(q, text, active ? linked : orange, 13, 5, -7);
      targets.push({ points: [q], sources, shape: 'point' });
    }
  }
  return targets;
}
