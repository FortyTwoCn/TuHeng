import type { GeometryDocument, GeometryEntity, Vec2 } from '@tuheng/contracts';
import {
  angle,
  arcSvgPath,
  cross,
  drawingRunLength,
  drawingStyle,
  localToSheet,
  point,
  sub,
  type SurfaceLinkedSpan,
} from '@tuheng/geometry-core';
import { selectedStrokeWidth } from './rendering';

// SVG circles start on the positive sheet X axis. A reflected view can
// reverse the CAD traversal; follow the native shape to keep its dash phase.
function circularStrokes(
  entity: Extract<GeometryEntity, { kind: 'arc' | 'circle' }>,
  center: Vec2,
  points: Vec2[],
) {
  const circle = entity.kind === 'circle';
  const sign = circle ? 1 : Math.sign(entity.sweep);
  if (circle && cross(sub(points[0], center), sub(points[1], center)) < 0) points.reverse();
  const degrees = (v: number) => ((v % 360) + 360) % 360;
  const start = angle(sub(points[0], center)),
    end = angle(sub(points.at(-1)!, center));
  const offset = degrees(sign * (start - (circle ? 0 : entity.startAngle)));
  const sweep = degrees(sign * (end - start));
  const arc = (a: number, length: number, phase: number) => ({
    d: arcSvgPath(center, entity.radius, a, sign * length),
    offset: ((phase * Math.PI) / 180) * entity.radius,
  });
  if (offset + sweep > 360 + 1e-8)
    return [
      arc(start, 360 - offset, offset),
      arc(start + sign * (360 - offset), sweep + offset - 360, 0),
    ];
  return [arc(start, sweep, offset)];
}

export function SurfaceLinkedSpans({
  document,
  spans,
  entities,
  scale,
}: {
  document: GeometryDocument;
  spans: SurfaceLinkedSpan[];
  entities: ReadonlyMap<string, GeometryEntity>;
  scale: number;
}) {
  return (
    <g
      data-transient="surface-linked-spans"
      pointerEvents="none"
      fill="none"
      stroke="var(--cad-accent)"
    >
      {spans.map((span) => {
        const entity = entities.get(span.entityId);
        if (!entity) return null;
        const style = drawingStyle(entity, scale, drawingRunLength(document, entity));
        const points = span.points.map((p) => localToSheet(document, span.viewId, p));
        const attributes = {
          'data-surface-linked-span': 'true',
          'data-source-entity-id': span.entityId,
          'data-view-id': span.viewId,
          strokeWidth: selectedStrokeWidth(style.strokeWidth),
          strokeDasharray: style.strokeDasharray,
          vectorEffect: 'non-scaling-stroke',
        };
        const key = JSON.stringify([span.entityId, span.t0, span.t1]);
        if (entity.kind === 'circle' || entity.kind === 'arc') {
          const center = localToSheet(document, span.viewId, point(document, entity.center));
          return circularStrokes(entity, center, points).map(({ d, offset }, i) => (
            <path
              key={key + i}
              {...attributes}
              d={d}
              strokeDashoffset={style.strokeDasharray ? offset * scale : undefined}
            />
          ));
        }
        return (
          <polyline
            key={key}
            {...attributes}
            points={points.map((p) => p.x + ',' + p.y).join(' ')}
            strokeDashoffset={style.strokeDasharray ? span.startLength * scale : undefined}
          />
        );
      })}
    </g>
  );
}
