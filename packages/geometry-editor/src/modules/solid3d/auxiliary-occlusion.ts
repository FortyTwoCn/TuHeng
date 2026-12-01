import type { AuxiliaryPlane } from '@tuheng/geometry-core';
import { dot, type Point3 } from './scene-camera';
import { meanDepth } from './scene-ink';
import type { SolidDepth } from './solid-depth';
import type { SolidView } from './solid-view';

/** Orthographic plane depth is affine in screen x/y. Split annotations at the solid
 * depth so the same part of a translucent sheet is never blended twice. */
export function auxiliaryOcclusion(planes: AuxiliaryPlane[], view: SolidView, mask: SolidDepth) {
  const { width, height, depths } = mask;
  return planes
    .map((plane) => {
      const n = plane.frame.normal;
      const k = dot(n, view.toward);
      const origin = plane.frame.origin.map((v, i) => v - view.center[i]) as Point3;
      const middle = meanDepth(plane.corners.map(view.at));
      const dx = Math.abs(k) > 1e-8 ? -dot(n, view.right) / (view.scale * k) : 0;
      const dy = Math.abs(k) > 1e-8 ? dot(n, view.up) / (view.scale * k) : 0;
      const z0 =
        Math.abs(k) > 1e-8
          ? dot(n, origin) / k - (dx * view.width) / 2 - (dy * view.height) / 2
          : middle;
      const front = new Path2D();
      for (let y = 0; y < height; y++) {
        const row = y * width;
        let start = -1;
        for (let x = 0; x <= width; x++) {
          const depth = depths[row + x];
          const drawn =
            x < width &&
            depth !== -Infinity &&
            z0 + dx * (x + 0.5) + dy * (y + 0.5) >= depth - 1e-7;
          if (drawn && start < 0) start = x;
          if (!drawn && start >= 0) {
            front.rect(start, y, x - start, 1);
            start = -1;
          }
        }
      }
      const behind = new Path2D();
      behind.rect(0, 0, width, height);
      behind.addPath(front);
      return {
        plane,
        middle,
        behind,
        front,
        inFront(x: number, y: number) {
          return z0 + dx * x + dy * y >= depths[Math.floor(y) * width + Math.floor(x)] - 1e-7;
        },
      };
    })
    .sort((a, b) => a.middle - b.middle);
}
