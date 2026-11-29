import type { Vec2 } from '@tuheng/contracts';
import { add, scale, sub, unit } from '../vectors';

export interface CadText {
  at: Vec2;
  angle: number;
  size: number;
  text: string;
  anchor?: 'start' | 'end';
  advance?: number;
}
export interface CadDrawing {
  strokes: Vec2[][];
  labels: CadText[];
}
export const DEG = Math.PI / 180;
export const vector = (degrees: number) => ({
  x: Math.cos(degrees * DEG),
  y: Math.sin(degrees * DEG),
});
export const normal = (v: Vec2) => ({ x: -v.y, y: v.x });

export function arrow(tip: Vec2, direction: Vec2, size: number, closed: boolean) {
  const v = unit(direction),
    center = add(tip, scale(v, size)),
    side = scale(normal(v), size * 0.26);
  const left = add(center, side),
    right = sub(center, side);
  return closed ? [left, tip, right, left] : [left, tip, right];
}
export function textAdvance(text: string, size: number) {
  return (
    Math.max(
      0.5,
      [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 1 : 0.62), 0),
    ) * size
  );
}
