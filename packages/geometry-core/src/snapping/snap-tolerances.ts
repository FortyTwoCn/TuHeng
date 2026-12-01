/* 屏幕命中半径与图纸几何容差分开。重合比较使用视图局部毫米坐标。 */
import type { Vec2 } from '@tuheng/contracts';
import { distance } from '../vectors';
import type { SnapOptions } from './snap-types';

export const interactionThresholds = {
  mouse: { drag: 4, snap: 10, hit: 10 },
  pen: { drag: 3, snap: 12, hit: 12 },
  touch: { drag: 7, snap: 16, hit: 18 },
};

export const SNAP_POSITION_EPSILON = 1e-7;
export const SNAP_DIRECTION_EPSILON = 1e-8;
export const SNAP_RETENTION_RADIUS = 1.15;
export const SNAP_RETENTION_BONUS = 0.06;

export const snapRadius = (pixelsPerMm: number, options: SnapOptions) =>
  (options.threshold ?? interactionThresholds.mouse.snap) / pixelsPerMm;

export const coincides = (a: Vec2, b: Vec2) => distance(a, b) < SNAP_POSITION_EPSILON;

export const withinSnapRay = (ray: boolean, parameter: number) => !ray || parameter >= -1e-8;
