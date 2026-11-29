/* 圆、圆弧与椭圆由已确认的局部取点构造，圆心继续复用命令的节点分配。 */
import type { GeometryEntity, Vec2 } from '@tuheng/contracts';
import { add, angle, cross, distance, dot, length, sub, unit } from '../vectors';
import { cadLength } from './cad-input';
import type { CadSession } from './session/cad-session-types';

type ConicPrimitive =
  | Omit<Extract<GeometryEntity, { kind: 'circle' }>, 'id' | 'viewId' | 'layerId' | 'lineStyle'>
  | Omit<Extract<GeometryEntity, { kind: 'arc' }>, 'id' | 'viewId' | 'layerId' | 'lineStyle'>
  | Omit<Extract<GeometryEntity, { kind: 'ellipse' }>, 'id' | 'viewId' | 'layerId' | 'lineStyle'>;

const epsilon = 1e-8;
const mod360 = (a: number) => ((a % 360) + 360) % 360;
function sweep(start: number, end: number, direction: string) {
  const ccw = mod360(end - start);
  if (ccw < 1e-7 || 360 - ccw < 1e-7) throw Error('圆弧起止方向不能重合');
  if (direction === '顺时针') return ccw - 360;
  return direction === '逆时针' || ccw <= 180 ? ccw : ccw - 360;
}
function throughThree(a: Vec2, b: Vec2, c: Vec2) {
  const u = sub(b, a),
    v = sub(c, a),
    denominator = 2 * cross(u, v);
  if (Math.abs(denominator) < epsilon * Math.max(1, length(u) * length(v)))
    throw Error('三个圆弧点重合或共线');
  const center = add(a, {
    x: (v.y * dot(u, u) - u.y * dot(v, v)) / denominator,
    y: (u.x * dot(v, v) - v.x * dot(u, u)) / denominator,
  });
  const startAngle = angle(sub(a, center)),
    end = angle(sub(c, center)),
    mid = angle(sub(b, center));
  const ccw = mod360(end - startAngle);
  return {
    center,
    startAngle,
    sweep: mod360(mid - startAngle) < ccw ? ccw : ccw - 360,
    radius: distance(center, a),
  };
}

export function conicPrimitive(
  session: CadSession,
  node: (position: Vec2, sourceIndex?: number) => string,
): ConicPrimitive {
  const {
    commandId: cmd,
    parameters: p,
    points: [a, b, c],
  } = session;
  const optionalRadius = () => (p.radius?.trim() ? cadLength(p.radius, '半径') : undefined);
  switch (cmd) {
    case 'circle':
    case 'arc':
    case 'compass':
    case 'arc3': {
      if (cmd === 'arc3') {
        const { center, ...rest } = throughThree(a, b, c);
        const centerId = node(center);
        return { kind: 'arc', center: centerId, ...rest };
      }
      const r =
        cmd === 'compass' ? cadLength(p.opening, '开度') : (optionalRadius() ?? distance(a, b));
      if (r < epsilon) throw Error('圆半径必须大于零');
      const center = node(a, 0);
      if (cmd === 'circle') return { kind: 'circle', center, radius: r };
      else if (cmd === 'compass' && !c) {
        if (distance(a, b) < epsilon) throw Error('请指定短弧方向');
        const span = Math.min(179.9, ((r < 50 ? 25 : 50) * 45) / r);
        const direction = angle(sub(b, a)) - span / 2;
        return {
          kind: 'arc',
          center,
          radius: r,
          startAngle: ((direction + 540) % 360) - 180,
          sweep: span,
        };
      } else {
        if (distance(a, b) < epsilon || distance(a, c) < epsilon)
          throw Error('弧方向点不能位于圆心');
        const startAngle = angle(sub(b, a));
        return {
          kind: 'arc',
          center,
          radius: r,
          startAngle,
          sweep: sweep(startAngle, angle(sub(c, a)), p.direction),
        };
      }
    }
    case 'ellipse': {
      const first = p.majorRadius?.trim() ? cadLength(p.majorRadius, '长半轴') : distance(a, b);
      if (first < epsilon) throw Error('轴端点不能与椭圆中心重合');
      const axis = unit(sub(b, a));
      const second = p.minorRadius?.trim()
        ? cadLength(p.minorRadius, '短半轴')
        : Math.abs(cross(axis, sub(c, a)));
      if (second < epsilon) throw Error('第二轴长度须大于零');
      if (p.majorRadius?.trim() && p.minorRadius?.trim() && second > first)
        throw Error('短半轴不可大于长半轴');
      const center = node(a, 0);
      return {
        kind: 'ellipse',
        center,
        majorRadius: Math.max(first, second),
        minorRadius: Math.min(first, second),
        angle: angle(first >= second ? axis : { x: -axis.y, y: axis.x }),
        startAngle: 0,
        sweep: 360,
      };
    }
    default:
      throw Error('未知圆锥曲线命令');
  }
}
