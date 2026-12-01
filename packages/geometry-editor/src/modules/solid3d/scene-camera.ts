import type { ReconstructedDrawing3D, ReconstructedSolid3D } from '@tuheng/geometry-core';

export type Point3 = ReconstructedSolid3D['vertices'][number];
export type SolidCamera = { yaw: number; pitch: number; zoom: number };
export type ScreenPoint = { x: number; y: number; depth: number };
export const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Keep the initial axonometric view readable when an added plane is edge-on. */
export function axonometricCamera(scene: ReconstructedDrawing3D): SolidCamera {
  const camera = { yaw: Math.PI - 0.66, pitch: 0.53, zoom: 1 };
  if (!scene.auxiliaryPlanes.length) return camera;
  const normals: Point3[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    ...scene.auxiliaryPlanes.map((p) => p.frame.normal),
  ];
  function visibility(yaw: number) {
    const cp = Math.cos(camera.pitch),
      toward: Point3 = [Math.sin(yaw) * cp, -Math.cos(yaw) * cp, Math.sin(camera.pitch)];
    return Math.min(...normals.map((n) => Math.abs(dot(n, toward))));
  }
  let score = visibility(camera.yaw);
  if (score >= 0.32) return camera;
  let yaw = camera.yaw;
  for (const turn of [-0.26, 0.26, -0.5, 0.5, -0.68]) {
    const next = camera.yaw + turn,
      projected = visibility(next);
    if (projected > score) {
      score = projected;
      yaw = next;
    }
  }
  return { ...camera, yaw };
}

export function sceneProjection(
  bounds: ReconstructedSolid3D['bounds'],
  camera: SolidCamera,
  width: number,
  height: number,
) {
  const { yaw, pitch, zoom } = camera;
  const s = Math.sin(yaw),
    c = Math.cos(yaw),
    sp = Math.sin(pitch),
    cp = Math.cos(pitch);
  const right: Point3 = [c, s, 0],
    up: Point3 = [-s * sp, c * sp, cp];
  const toward: Point3 = [s * cp, -c * cp, sp];
  const center = bounds.min.map((min, i) => min + bounds.size[i] / 2) as Point3;
  const extent = (axis: Point3) =>
    bounds.size.reduce((sum, size, i) => sum + Math.abs(axis[i]) * size, 0);
  const scale =
    Math.min(
      (width > 108 ? width - 54 : width * 0.62) / Math.max(1, extent(right)),
      (height > 108 ? height - 46 : height * 0.62) / Math.max(1, extent(up)),
    ) * zoom;
  return {
    center,
    right,
    up,
    scale,
    depthExtent: Math.max(1, extent(toward)),
    toward,
    at: (point: Point3): ScreenPoint => {
      const local = point.map((coordinate, i) => coordinate - center[i]) as Point3;
      return {
        x: width / 2 + dot(local, right) * scale,
        y: height / 2 - dot(local, up) * scale,
        depth: dot(local, toward),
      };
    },
  };
}
