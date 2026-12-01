import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { viewTransform } from './projection-coordinates';
import { dot, sub } from './vectors';
import {
  add3,
  cross3,
  dot3,
  scale3,
  solidAxes,
  sub3,
  unit3,
  type SolidPoint,
} from './reconstruction/spatial-math';

/** Orthonormal world basis for coordinates stored in one unfolded drawing view. */
export type ProjectionFrame = {
  origin: SolidPoint;
  u: SolidPoint;
  v: SolidPoint;
  normal: SolidPoint;
};
export const liftLocal = (frame: ProjectionFrame, p: Vec2) =>
  add3(frame.origin, add3(scale3(frame.u, p.x), scale3(frame.v, p.y)));
export function projectLocal(frame: ProjectionFrame, p: SolidPoint): Vec2 {
  const d = sub3(p, frame.origin);
  return { x: dot3(d, frame.u), y: dot3(d, frame.v) };
}

export const projectOnto = (frame: ProjectionFrame, p: SolidPoint) =>
  liftLocal(frame, projectLocal(frame, p));

export function projectionFrames(doc: GeometryDocument) {
  const systems = new Map(doc.auxiliarySystems?.map((a) => [a.newViewId, a]));
  const frames = new Map<string, ProjectionFrame>();
  const pending = new Set<string>();
  function resolve(viewId: string): ProjectionFrame {
    const known = frames.get(viewId);
    if (known) return known;
    if (pending.has(viewId)) throw Error('换面投影系存在循环依赖');
    pending.add(viewId);
    const axis = systems.get(viewId);
    let origin: SolidPoint = [0, 0, 0],
      u: SolidPoint = [0, 0, 0],
      v: SolidPoint = [0, 0, 0];
    let normal: SolidPoint | undefined;
    if (axis) {
      const retained = resolve(axis.retainedViewId),
        replaced = resolve(axis.replacedViewId);
      const sheet = viewTransform(doc, axis.retainedViewId);
      const localVector = (d: Vec2) => ({ x: dot(d, sheet.xAxis), y: dot(d, sheet.yAxis) });
      origin = liftLocal(retained, localVector(sub(axis.anchor, sheet.origin)));
      const tangent = localVector(axis.tangent);
      u = unit3(add3(scale3(retained.u, tangent.x), scale3(retained.v, tangent.y)));
      // Folding the sheet back preserves the signed distance from the replaced view's old axis.
      const unfolded = localVector(axis.positiveNormal);
      normal = unit3(add3(scale3(retained.u, unfolded.x), scale3(retained.v, unfolded.y)));
      const old = viewTransform(doc, axis.replacedViewId),
        n = axis.oldAxis.positiveNormal;
      const height = add3(
        scale3(replaced.u, dot(n, old.xAxis)),
        scale3(replaced.v, dot(n, old.yAxis)),
      );
      v = scale3(retained.normal, dot3(height, retained.normal) < 0 ? -1 : 1);
    } else {
      const view = doc.views.find((v) => v.id === viewId)!;
      u[solidAxes[view.mapping[0]]] = view.signs[0];
      v[solidAxes[view.mapping[1]]] = view.signs[1];
    }
    const frame = { origin, u, v, normal: normal ?? unit3(cross3(u, v)) };
    pending.delete(viewId);
    frames.set(viewId, frame);
    return frame;
  }
  for (const view of doc.views) resolve(view.id);
  return frames;
}
