import { createId, type GeometryDocument } from '@tuheng/contracts';
import type { CadSession } from './cad-session-types';
import { point } from '../../vectors';

export function restoreCadLineSession(
  session: CadSession,
  restored: GeometryDocument,
  direction: 'undo' | 'redo',
  count: number,
): CadSession | null {
  const chain = session.lineChain;
  if (session.commandId !== 'segment' || !chain || count < 1) return null;
  const applied = chain.applied + (direction === 'undo' ? -count : count);
  if (applied < 0 || applied > chain.steps.length) return null;

  const entities = new Map(restored.entities.map((entity) => [entity.id, entity]));
  const changed = chain.steps.slice(
    Math.min(applied, chain.applied),
    Math.max(applied, chain.applied),
  );
  if (changed.some(({ segmentId }) => entities.has(segmentId) !== (direction === 'redo')))
    return null;
  if (applied && !entities.has(chain.steps[applied - 1].segmentId)) return null;

  const next: CadSession = {
    ...session,
    baseDocument: restored,
    prefix: createId(),
    rawPoints: undefined,
    pointSnaps: undefined,
    lineChain: { steps: chain.steps, applied },
    parameters: { ...session.parameters, length: '' },
  };
  if (direction === 'undo') {
    const { start, startPointId, rawStart, snap } = chain.steps[applied];
    return {
      ...next,
      points: [start],
      pointIds: [startPointId && entities.has(startPointId) ? startPointId : undefined],
      rawPoints: rawStart ? [rawStart] : undefined,
      pointSnaps: snap ? [snap] : undefined,
    };
  }
  const last = entities.get(chain.steps[applied - 1].segmentId);
  return last?.kind === 'segment'
    ? { ...next, points: [point(restored, last.endPoint)], pointIds: [last.endPoint] }
    : null;
}
