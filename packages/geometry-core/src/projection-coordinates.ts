import {
  geometryEditorTopology,
  type GeometryDocument,
  type ProjectionAxis,
  type Vec2,
} from '@tuheng/contracts';

import { add, dot, scale, sub } from './vectors';

export function changedPlaneProjection(
  retained: Vec2,
  replaced: Vec2,
  axis: Pick<ProjectionAxis, 'anchor' | 'tangent' | 'positiveNormal' | 'oldAxis'>,
): Vec2 {
  const q = add(axis.anchor, scale(axis.tangent, dot(sub(retained, axis.anchor), axis.tangent)));
  const d = dot(sub(replaced, axis.oldAxis.anchor), axis.oldAxis.positiveNormal);
  return add(q, scale(axis.positiveNormal, d));
}
export type DrawingView = GeometryDocument['views'][number];
export type SolidAxis = 'x' | 'y' | 'z';
export const projectionPlaneAxes = { V: ['x', 'z'], H: ['x', 'y'], W: ['y', 'z'] } as const;
export type ProjectionDirection = keyof typeof projectionPlaneAxes;

export const orthographic = (doc: GeometryDocument) =>
  geometryEditorTopology[doc.editorType].orthographic;

export function defaultTransform(
  editorType: GeometryDocument['editorType'],
  view: Pick<DrawingView, 'mapping' | 'signs'>,
) {
  const { orthographic } = geometryEditorTopology[editorType];
  return {
    origin: { x: 0, y: 0 },
    xAxis: { x: orthographic && view.mapping[0] === 'x' ? -view.signs[0] : 1, y: 0 },
    yAxis: { x: 0, y: orthographic ? (view.mapping[1] === 'y' ? -1 : 1) * view.signs[1] : 1 },
  };
}

export function viewTransform(doc: GeometryDocument, viewId: string) {
  const view = doc.views.find((v) => v.id === viewId);
  if (!view) throw new Error('投影框架不存在');
  return view.transform;
}

export function directionOf(view: DrawingView) {
  return (Object.keys(projectionPlaneAxes) as ProjectionDirection[]).find((direction) =>
    projectionPlaneAxes[direction].every((axis) => view.mapping.includes(axis)),
  );
}

/** The auxiliary view replaces one member of the original orthographic family. */
export function projectionFamily(doc: GeometryDocument, viewId: string): ProjectionDirection {
  const visited = new Set<string>();
  let id = viewId;
  while (!visited.has(id)) {
    visited.add(id);
    const parent = doc.auxiliarySystems.find((axis) => axis.newViewId === id);
    if (!parent) break;
    id = parent.replacedViewId;
  }
  const view = doc.views.find((v) => v.id === id);
  if (!view) throw Error('投影框架不存在');
  return directionOf(view) ?? 'V';
}

export function toProjectionPlane(
  view: DrawingView,
  direction: ProjectionDirection,
  position: Vec2,
): Vec2 {
  const value = (axis: SolidAxis) =>
    view.mapping[0] === axis ? position.x * view.signs[0] : position.y * view.signs[1];
  const [u, v] = projectionPlaneAxes[direction];
  return { x: value(u), y: value(v) };
}

export function fromProjectionPlane(
  view: DrawingView,
  direction: ProjectionDirection,
  position: Vec2,
): Vec2 {
  const [u] = projectionPlaneAxes[direction];
  return view.mapping[0] === u
    ? { x: position.x * view.signs[0], y: position.y * view.signs[1] }
    : { x: position.y * view.signs[0], y: position.x * view.signs[1] };
}
