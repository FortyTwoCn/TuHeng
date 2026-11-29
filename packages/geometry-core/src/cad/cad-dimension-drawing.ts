/* 尺寸在原视图求值，字形和叠注按图纸方向展开，镜像框架也保持阅读顺序。 */
import type { CadEntity, GeometryDocument, Vec2 } from '@tuheng/contracts';
import { add, angle, cross, distance, dot, length, point, scale, sub, unit } from '../vectors';
import { angleMeasurement } from './cad-dimensions';
import { viewTransform } from '../projection-coordinates';
import {
  arrow,
  normal,
  textAdvance,
  vector,
  type CadDrawing,
  type CadText,
} from './cad-drawing-shapes';

type Dimension = Extract<CadEntity, { kind: 'dimension' }>;

export function dimensionValue(doc: GeometryDocument, e: Dimension): number {
  if (e.dimensionType === 'RADIUS' || e.dimensionType === 'DIAMETER') {
    const obj = doc.entities.find((obj) => obj.id === e.referenceIds[0]);
    if (obj?.kind !== 'circle' && obj?.kind !== 'arc') throw Error('半径标注缺少圆或圆弧');
    return obj.radius * (e.dimensionType === 'DIAMETER' ? 2 : 1);
  }
  if (e.dimensionType === 'ANGULAR')
    return Math.abs(angleMeasurement(doc, e.referenceIds, e.position).sweep);
  const [a, b] = e.referenceIds.map((id) => point(doc, id));
  const d = sub(b, a);
  if (e.dimensionType === 'LINEAR')
    return Math.abs(
      e.linearAngle === undefined
        ? e.linearAxis === 'Y'
          ? d.y
          : d.x
        : dot(d, vector(e.linearAngle)),
    );
  return length(d);
}

function dimensionLabels(doc: GeometryDocument, e: Dimension, nominal: string): CadText[] {
  const frame = viewTransform(doc, e.viewId);
  const reflected = cross(frame.xAxis, frame.yAxis) < 0;
  const paperX = { x: frame.xAxis.x, y: frame.yAxis.x };
  const paperY = { x: frame.xAxis.y, y: frame.yAxis.y };
  const heading = angle(scale(paperX, reflected ? -1 : 1));
  const label = (x: number, y: number, size: number, text: string): CadText => ({
    at: add(e.position, add(scale(paperX, x), scale(paperY, y))),
    angle: heading,
    anchor: reflected ? 'end' : 'start',
    advance: textAdvance(text, size),
    size,
    text,
  });
  const size = e.textSize,
    gap = size * 0.35;
  const labels = [label(0, 0, size, nominal)];
  const tolerance = e.tolerance;
  if (!tolerance) return labels;
  let x = textAdvance(nominal, size) + gap;
  if (tolerance.showCode && tolerance.code) {
    labels.push(label(x, 0, size * 0.83, tolerance.code));
    x += textAdvance(tolerance.code, size * 0.83) + gap;
  }
  if (tolerance.showDeviation) {
    if (tolerance.upper) labels.push(label(x, size * 0.5, size * 0.7, tolerance.upper));
    if (tolerance.lower) labels.push(label(x, -size * 0.5, size * 0.7, tolerance.lower));
  }
  return labels;
}

export function dimensionDrawing(doc: GeometryDocument, e: Dimension): CadDrawing {
  const p = e.position,
    size = e.textSize,
    angular = e.dimensionType === 'ANGULAR';
  let value: number;
  try {
    value = dimensionValue(doc, e);
    if (value < 1e-8) throw Error('测量跨度为零');
  } catch {
    return { strokes: [], labels: [{ at: p, size, angle: 0, text: '尺寸标注失效' }] };
  }
  const text =
    e.textOverride ||
    (e.dimensionType === 'RADIUS' ? 'R' : e.dimensionType === 'DIAMETER' ? 'Ø' : '') +
      value.toFixed(e.precision) +
      (angular ? '°' : ' mm');
  const strokes: Vec2[][] = [],
    labels = dimensionLabels(doc, e, text),
    closed = e.arrowStyle === 'CLOSED';
  if (e.dimensionType === 'RADIUS' || e.dimensionType === 'DIAMETER') {
    const source = doc.entities.find((obj) => obj.id === e.referenceIds[0]);
    if (source?.kind !== 'circle' && source?.kind !== 'arc') throw Error('圆引用无效');
    const c = point(doc, source.center);
    const d =
      distance(c, p) > 1e-8
        ? unit(sub(p, c))
        : vector(source.kind === 'arc' ? source.startAngle : 0);
    const r = source.radius,
      outward = distance(c, p) > r;
    const end = add(c, scale(d, r)),
      far = sub(c, scale(d, r));
    const diameter = e.dimensionType === 'DIAMETER';
    if (outward) {
      strokes.push(diameter ? [far, end, p] : [c, end, p]);
      strokes.push(arrow(end, d, size, closed));
      if (diameter) strokes.push(arrow(far, scale(d, -1), size, closed));
    } else {
      strokes.push(diameter ? [far, end] : [c, end], arrow(end, scale(d, -1), size, closed));
      if (diameter) strokes.push(arrow(far, d, size, closed));
    }
    const leader = add(p, { x: (p.x < c.x ? -1 : 1) * size * 1.7, y: 0 });
    strokes.push([p, leader]);
    if (source.kind === 'arc') {
      const wrap = (n: number) => ((n + 540) % 360) - 180;
      const phase =
        ((((angle(d) - source.startAngle) * Math.sign(source.sweep)) % 360) + 360) % 360;
      if (phase > Math.abs(source.sweep) + 1e-7) {
        const contacts = [source.startAngle, source.startAngle + source.sweep];
        const target = angle(d);
        const start = contacts.sort(
          (a, b) => Math.abs(wrap(target - a)) - Math.abs(wrap(target - b)),
        )[0];
        const extent = wrap(target - start),
          count = Math.max(2, Math.ceil(Math.abs(extent) / 7.5));
        strokes.push(
          Array.from({ length: count + 1 }, (_, i) =>
            add(c, scale(vector(start + (extent * i) / count), r)),
          ),
        );
      }
    }
  } else {
    if (angular) {
      const { vertex: a, start, sweep } = angleMeasurement(doc, e.referenceIds, p);
      const radius = Math.max(distance(a, p), size);
      const path = Array.from({ length: 33 }, (_, i) =>
        add(a, scale(vector(start + (sweep * i) / 32), radius)),
      );
      strokes.push(
        [a, path[0]],
        path,
        [a, path[32]],
        arrow(path[0], sub(path[1], path[0]), size, closed),
        arrow(path[32], sub(path[31], path[32]), size, closed),
      );
    } else {
      const [a, b] = e.referenceIds.map((id) => point(doc, id));
      const d =
          e.dimensionType === 'ALIGNED'
            ? unit(sub(b, a))
            : vector(e.linearAngle ?? (e.linearAxis === 'Y' ? 90 : 0)),
        n = normal(d);
      const x = add(a, scale(n, dot(sub(p, a), n))),
        y = add(b, scale(n, dot(sub(p, b), n)));
      strokes.push(
        [a, x],
        [b, y],
        [x, y],
        arrow(x, sub(y, x), size, closed),
        arrow(y, sub(x, y), size, closed),
      );
    }
  }
  return { strokes, labels };
}
