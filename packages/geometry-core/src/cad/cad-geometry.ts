/* 将 CAD 图元转为图纸笔画和文字。SVG、DXF 的基础图形与命中计算复用输出。 */
import type { CadEntity, GeometryDocument, Vec2 } from '@tuheng/contracts';
import { add, angle, cross, point, scale, sub } from '../vectors';
import { hatchStrokes } from './hatch';
import { formatGeometryError } from '../document/json-issues';
import {
  DEG,
  arrow,
  normal,
  textAdvance,
  vector,
  type CadDrawing,
  type CadText,
} from './cad-drawing-shapes';
import { dimensionDrawing } from './cad-dimension-drawing';

type Ellipse = Extract<CadEntity, { kind: 'ellipse' }>;

export function ellipseAt(center: Vec2, e: Ellipse, parameterDegrees: number): Vec2 {
  const major = vector(e.angle),
    t = parameterDegrees * DEG;
  return add(
    center,
    add(
      scale(major, e.majorRadius * Math.cos(t)),
      scale(normal(major), e.minorRadius * Math.sin(t)),
    ),
  );
}

export function cadDrawing(doc: GeometryDocument, e: CadEntity): CadDrawing {
  if (e.kind === 'dimension') return dimensionDrawing(doc, e);
  if (e.kind === 'hatch') {
    try {
      return { strokes: hatchStrokes(doc, e), labels: [] };
    } catch (error) {
      // Gesture previews can temporarily open a region or exceed the legal pattern density.
      // The document schema rejects confirmation; rendering must still allow correction.
      return {
        strokes: [],
        labels: [
          {
            at: e.origin,
            angle: 0,
            size: 2.5,
            text: formatGeometryError(error, '剖面边界无效'),
          },
        ],
      };
    }
  }
  if (e.kind === 'ellipse') {
    const center = point(doc, e.center);
    const step = Math.max(
      0.25,
      Math.min(8, (2 * Math.acos(Math.max(-1, 1 - 0.01 / e.majorRadius))) / DEG),
    );
    const n = Math.max(2, Math.ceil(Math.abs(e.sweep) / step));
    return {
      strokes: [
        Array.from({ length: n + 1 }, (_, i) =>
          ellipseAt(center, e, e.startAngle + (e.sweep * i) / n),
        ),
      ],
      labels: [],
    };
  }
  const d = vector(e.angle),
    n = normal(d),
    size = e.size;
  // A tolerance frame and its cells form one readable paper glyph. Reflected view
  // coordinates must neither reverse their reading order nor flip rotation symbols.
  const frame = doc.views.find((view) => view.id === e.viewId)?.transform;
  const reflected = !!frame && cross(frame.xAxis, frame.yAxis) < 0;
  const readingSign = reflected && !(e.kind === 'symbol' && e.symbolType === 'DIRECTION') ? -1 : 1;
  const at = (x: number, y: number) =>
    add(e.position, add(scale(d, x * size * readingSign), scale(n, y * size)));
  const label = (x: number, y: number, text: string): CadText => ({
    at: at(x, y),
    angle: e.angle,
    size,
    text,
    anchor: reflected ? 'end' : 'start',
  });
  if (e.kind === 'text') return { strokes: [], labels: [label(0, 0, e.content)] };
  if (e.kind === 'symbol') {
    const labels = e.label
      ? [{ at: e.labelPosition ?? at(0, 1), size, angle: 0, text: e.label }]
      : [];
    if (e.symbolType === 'DIRECTION') {
      const end = at((e.arrowLength ?? 2 * size) / size, 0);
      return {
        strokes: [
          [e.position, end],
          arrow(end, scale(d, -1), Math.min(size * 0.7, (e.arrowLength ?? 2 * size) * 0.48), true),
        ],
        labels,
      };
    }
    const sign = e.symbolType === 'LEFT_ROTATION' ? 1 : -1;
    const path = Array.from({ length: 30 }, (_, i) => {
      const a = (35 + (285 * i) / 29) * DEG;
      return at(Math.cos(a), sign * Math.sin(a));
    });
    return {
      strokes: [path, arrow(path[29], sub(path[28], path[29]), size * 0.55, true)],
      labels,
    };
  }
  const guide: Vec2[][] = e.leader ? [[e.leader, at(-0.65, 0), at(0, 0)]] : [];
  if (e.annotationType === 'ROUGHNESS') {
    const strokes = [...guide, [at(0, 0.9), at(0.45, 0), at(1.35, 1.8), at(3.8, 1.8)]];
    if (e.roughnessMode === 'REMOVAL_REQUIRED') strokes.push([at(0, 0.9), at(0.9, 0.9)]);
    if (e.roughnessMode === 'REMOVAL_PROHIBITED')
      strokes.push(
        Array.from({ length: 33 }, (_, i) =>
          at(
            0.45 + 0.28 * Math.cos((2 * Math.PI * i) / 32),
            0.65 + 0.28 * Math.sin((2 * Math.PI * i) / 32),
          ),
        ),
      );
    const labels = e.fields.map((f, i) => label(1.5, 0.65 - i * 1.2, f));
    const options = e.roughnessDetails;
    if (options) {
      if (options.accessory === 'BAR') strokes.push([at(0, 0.9), at(1.06, 0.9)]);
      if (options.accessory === 'ALL_AROUND')
        strokes.push(
          Array.from({ length: 25 }, (_, i) =>
            at(0.45 + 0.28 * Math.cos((i * Math.PI) / 12), 0.28 * Math.sin((i * Math.PI) / 12)),
          ),
        );
      if (options.accessory === 'AFTER_WELD')
        strokes.push([at(0.9, 1.0), at(1.24, 0.67), at(1.54, 1.18)]);
      const textures = {
        NONE: '',
        PARALLEL: '＝',
        PERPENDICULAR: '⊥',
        CROSSED: 'X',
        MULTIDIRECTIONAL: 'M',
        CIRCULAR: 'C',
        RADIAL: 'R',
        NON_DIRECTIONAL: 'P',
      };
      if (options.texture !== 'NONE') labels.push(label(4, 0.65, textures[options.texture]));
      if (options.method) labels.push(label(1.5, 2.0, options.method));
      if (options.extent !== 'NONE')
        labels.push(label(0, -1.05, options.extent === 'ALL' ? '全部' : '其余'));
    }
    return { strokes, labels };
  }
  if (e.annotationType === 'TOLERANCE_TEXT') {
    const [nominal, upper, lower] = e.fields,
      offset = [...nominal].length * 0.8 + 0.3,
      labels = [label(0, 0, nominal)];
    if (upper) labels.push({ ...label(offset, 0.55, upper), size: size * 0.7 });
    if (lower) labels.push({ ...label(offset, -0.35, lower), size: size * 0.7 });
    return { strokes: [], labels };
  }
  const strokes: Vec2[][] = [...guide],
    labels: CadText[] = [];
  if (e.annotationType === 'GEOMETRIC_TOLERANCE' && e.toleranceRows) {
    const columns = Array.from({ length: 6 }, (_, i) =>
      Math.max(1.3, ...e.toleranceRows!.map((row) => [...row[i]].length * 0.78 + 0.7)),
    );
    for (const [i, row] of e.toleranceRows.entries()) {
      let x = 0;
      const y = -1.6 * i;
      for (const [j, value] of row.entries()) {
        const w = columns[j];
        strokes.push([
          at(x, y - 0.35),
          at(x + w, y - 0.35),
          at(x + w, y + 1.25),
          at(x, y + 1.25),
          at(x, y - 0.35),
        ]);
        if (value) labels.push(label(x + 0.25, y, value));
        x += w;
      }
    }
    return { strokes, labels };
  }
  let x = 0;
  if (e.annotationType === 'DATUM')
    strokes.push([at(0, -1.7), at(-0.35, -2.2), at(0.35, -2.2), at(0, -1.7), at(0, -0.35)]);
  for (const f of e.fields) {
    const width = [...f].length + 0.75;
    strokes.push([
      at(x, -0.35),
      at(x + width, -0.35),
      at(x + width, 1.25),
      at(x, 1.25),
      at(x, -0.35),
    ]);
    labels.push(label(x + 0.25, 0, f));
    x += width;
  }
  return { strokes, labels };
}

export function textCorners(label: CadText) {
  const d = vector(label.angle),
    n = normal(d),
    width = label.advance ?? textAdvance(label.text, label.size);
  const a = sub(
      sub(label.at, scale(d, label.anchor === 'end' ? width : 0)),
      scale(n, label.size * 0.2),
    ),
    b = add(a, scale(d, width)),
    c = add(b, scale(n, label.size * 1.2));
  return [a, b, c, add(a, scale(n, label.size * 1.2)), a];
}

export function mapCadDrawing(drawing: CadDrawing, at: (p: Vec2) => Vec2): CadDrawing {
  const origin = at({ x: 0, y: 0 }),
    reflected = cross(sub(at({ x: 1, y: 0 }), origin), sub(at({ x: 0, y: 1 }), origin)) < 0;
  return {
    strokes: drawing.strokes.map((path) => path.map(at)),
    labels: drawing.labels.map((l) => ({
      ...l,
      at: at(l.at),
      angle: angle(scale(sub(at(add(l.at, vector(l.angle))), at(l.at)), reflected ? -1 : 1)),
      anchor: reflected !== (l.anchor === 'end') ? 'end' : 'start',
    })),
  };
}

/** Native SVG elliptic arcs preserve analytic geometry in zoomed views and exported previews. */
export function ellipsePath(doc: GeometryDocument, e: Ellipse, at: (p: Vec2) => Vec2 = (p) => p) {
  const center = point(doc, e.center),
    c = at(center),
    u = sub(at(add(center, vector(e.angle))), c),
    v = sub(at(add(center, normal(vector(e.angle)))), c);
  const start = at(ellipseAt(center, e, e.startAngle)),
    count = Math.abs(e.sweep) === 360 ? 2 : 1;
  const pieces = [`M ${start.x} ${start.y}`];
  for (let i = 1; i <= count; i++) {
    const end = at(ellipseAt(center, e, e.startAngle + (e.sweep * i) / count));
    pieces.push(
      `A ${e.majorRadius} ${e.minorRadius} ${angle(u)} ${Math.abs(e.sweep / count) > 180 ? 1 : 0} ${e.sweep * cross(u, v) > 0 ? 1 : 0} ${end.x} ${end.y}`,
    );
  }
  return pieces.join(' ');
}
