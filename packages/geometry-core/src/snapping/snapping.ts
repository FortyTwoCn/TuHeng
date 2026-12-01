/* 单次吸附查询汇集参考轴、图元和投影候选，使用相同的半径及优先级排序。 */
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import { add, distance, dot, scale, sub, unit } from '../vectors';
import { viewAxes } from '../projections';
import { referenceGeometry, referenceKey, closestReference } from '../references';
import { localToSheet, sheetToLocal } from '../sheet';
import { geometricIntersections } from './snap-intersections';
import { offerObjectSnaps } from './snap-objects';
import { offerProjectionSnaps } from './snap-projections';
import { rankSnapCandidates } from './snap-ranking';
import { snapRadius } from './snap-tolerances';
import type { OfferSnap, SnapCandidate, SnapOptions } from './snap-types';

export function snapCandidates(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  cssPixelsPerMm: number,
  origin?: Vec2,
  options: SnapOptions = {},
): SnapCandidate[] {
  return snapCandidateSet(doc, viewId, p, cssPixelsPerMm, origin, options).ordinary;
}

/** Keep the one-dimensional constraints before coincident positions are deduplicated. */
export function snapCandidateSet(
  doc: GeometryDocument,
  viewId: string,
  p: Vec2,
  cssPixelsPerMm: number,
  origin: Vec2 | undefined,
  options: SnapOptions,
  accepts: (q: Vec2) => boolean = () => true,
  acceptsHoverPoint?: (q: Vec2) => boolean,
) {
  const threshold = snapRadius(cssPixelsPerMm, options);
  const candidates: SnapCandidate[] = [];
  const push: OfferSnap = (
    position,
    entityIds,
    kind,
    reference,
    label,
    positionOnly = false,
    guide,
    tracks,
  ) => {
    const d = distance(position, p);
    const feature =
      positionOnly && ['TANGENT', 'QUADRANT', 'ENDPOINT'].includes(kind)
        ? ':' +
          (guide?.contact ?? position).x.toFixed(6) +
          ',' +
          (guide?.contact ?? position).y.toFixed(6)
        : '';
    const id =
      (reference ? `${kind}:${referenceKey(reference)}` : `${kind}:${entityIds.join(',')}`) +
      feature;
    if (d <= threshold * (options.previous?.id === id ? 1.5 : 1))
      candidates.push({
        id,
        position,
        entityIds,
        kind,
        distance: d,
        reference,
        label,
        positionOnly,
        ...(guide ? { guide } : {}),
        ...(tracks ? { tracks } : {}),
      });
  };

  if (options.axes !== false)
    for (const reference of referenceGeometry(doc)) {
      const q = closestReference(localToSheet(doc, viewId, p), reference);
      push(
        sheetToLocal(doc, viewId, q),
        [],
        reference.extent === 'point' ? 'ORIGIN' : 'POINT_ON_REFERENCE',
        reference.ref,
        reference.name,
      );
    }
  candidates.push(...intersectionCandidates(doc, viewId, p, cssPixelsPerMm, options));

  offerObjectSnaps(doc, viewId, p, cssPixelsPerMm, threshold, origin, options, push);
  offerProjectionSnaps(doc, viewId, p, threshold, options, push);
  const grid =
    options.gridSpacing !== undefined &&
    Number.isFinite(options.gridSpacing) &&
    options.gridSpacing >= 0.1 &&
    options.gridSpacing <= 100
      ? options.gridSpacing
      : doc.settings.grid;
  if (options.grid)
    push({ x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid }, [], 'GRID');
  if (origin && options.direction !== false) {
    const system = doc.auxiliarySystems?.find((a) => a.newViewId === viewId);
    for (const [i, axis] of Object.values(viewAxes(doc, viewId)).entries()) {
      const d = unit(axis);
      push(
        add(origin, scale(d, dot(sub(p, origin), d))),
        [],
        'AXIS_DIRECTION',
        undefined,
        system ? (i === 0 ? '平行于 ' : '垂直于 ') + system.name : undefined,
      );
    }
  }

  return rankSnapCandidates(
    candidates,
    origin,
    cssPixelsPerMm,
    threshold,
    options,
    accepts,
    acceptsHoverPoint,
  );
}

/** Real intersections in sheet coordinates, including finite segments and valid axis rays. */
export function intersectionCandidates(
  doc: GeometryDocument,
  viewId: string,
  position: Vec2,
  pixels: number,
  options: SnapOptions = {},
): SnapCandidate[] {
  return geometricIntersections(doc, viewId, position, snapRadius(pixels, options), options);
}
