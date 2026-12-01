/* 只有可持久化的候选能写入约束。位置型捕捉已在几何提交时生效。 */
import { createId, type GeometryDocument } from '@tuheng/contracts';
import { transact } from '../document/document';
import { mergePoints } from '../topology';
import { writeReferenceRelation } from '../reference-relations';
import { coincides } from './snap-tolerances';
import type { SnapCandidate } from './snap-types';

export function confirmSnap(
  before: GeometryDocument,
  after: GeometryDocument,
  candidate: SnapCandidate,
  sourceId?: string,
  role: 'teacher' | 'student' = 'teacher',
) {
  // A spline end can expose a real editable point. Trimmed ends and arc ends
  // may only have a geometric position, with no addressable endpoint in the document.
  if (candidate.kind === 'ENDPOINT' && sourceId) {
    const entity = after.entities.find((e) => e.id === candidate.entityIds[0]);
    const ids =
      entity?.kind === 'point'
        ? [entity.id]
        : entity?.kind === 'segment'
          ? [entity.startPoint, entity.endPoint]
          : entity?.kind === 'curve'
            ? [entity.pointIds[0], entity.pointIds.at(-1)!]
            : [];
    const target = after.entities.find(
      (e) => ids.includes(e.id) && e.kind === 'point' && coincides(e.position, candidate.position),
    );
    if (target) return mergePoints(after, sourceId, target.id, role);
  }
  if (candidate.positionOnly) return after;
  const { references, reference, kind } = candidate;
  if (references && sourceId)
    return transact(
      after,
      (d) => {
        for (const [index, reference] of references.entries())
          writeReferenceRelation(
            d,
            sourceId,
            reference,
            'POINT_ON_REFERENCE',
            'POSITION',
            'SNAP_CONFIRMED',
            index === 0,
          );
      },
      role,
    );
  if (reference && sourceId)
    return transact(
      after,
      (d) =>
        writeReferenceRelation(
          d,
          sourceId,
          reference,
          'POINT_ON_REFERENCE',
          'POSITION',
          'SNAP_CONFIRMED',
        ),
      role,
    );
  if (!candidate.entityIds.length) return after;
  const ids = new Set(before.entities.map((e) => e.id));
  if (kind === 'PARALLEL' || kind === 'PERPENDICULAR') {
    const segment = after.entities.find((e) => e.kind === 'segment' && !ids.has(e.id));
    if (!segment) return after;
    return transact(
      after,
      (d) =>
        d.constraints.push({
          id: createId(),
          kind,
          entityIds: [...candidate.entityIds, segment.id],
          source: 'SNAP_CONFIRMED',
          ...(after.schemaVersion === 'tuheng.geometry/2.0.0' ? { mode: 'POSITION' as const } : {}),
        }),
      role,
    );
  }
  const created = after.entities.find(
    (e) =>
      e.kind === 'point' &&
      (sourceId ? e.id === sourceId : !ids.has(e.id) && coincides(e.position, candidate.position)),
  );
  if (!created) return after;
  if (kind === 'COINCIDENT') return mergePoints(after, created.id, candidate.entityIds[0], role);
  if (
    kind !== 'MIDPOINT' &&
    kind !== 'INTERSECTION' &&
    kind !== 'POINT_ON_LINE' &&
    kind !== 'PROJECTION_ALIGNMENT'
  )
    return after;
  return transact(
    after,
    (d) =>
      d.constraints.push({
        id: createId(),
        kind,
        entityIds: [created.id, ...candidate.entityIds],
        source: 'SNAP_CONFIRMED',
      }),
    role,
  );
}
