/* 正式提交一次事务，随后用新文档重建续画会话。撤回吸附仅在原始图形合法时可用。 */
import { createId, type GeometryDocument } from '@tuheng/contracts';
import { cadDefinition } from './cad-registry';
import type { CadSession } from './cad-session-types';
import { buildCadDocument } from './cad-build';
import type { CadStepResult } from './cad-events';
import { effectiveSession } from './cad-session-parameters';
import { cadPrompt } from './cad-session-state';
import { distance } from '../../vectors';
import { coincides } from '../../snapping/snap-tolerances';
import { confirmSnap } from '../../snapping/snap-confirm';

export function commitCadSession(
  current: CadSession,
  effective: CadSession,
  doc: GeometryDocument,
): CadStepResult {
  const def = cadDefinition(effective.commandId);
  const pickedNodes = new Map<number, string>();
  let document = buildCadDocument(effective, doc, false, pickedNodes);
  for (const [i, id] of pickedNodes) {
    const snap = effective.pointSnaps?.[i];
    if (!snap || !coincides(effective.points[i], snap.position)) continue;
    if (
      effective.commandId === 'spline' ||
      (snap.composite && (snap.reference || snap.kind === 'PROJECTION_ALIGNMENT'))
    )
      document = confirmSnap(doc, document, snap, id, effective.role);
  }
  let unsnapped: GeometryDocument | undefined;
  const rawPoints = current.rawPoints;
  if (rawPoints && def.group !== '修改') {
    try {
      const raw = effectiveSession({
        ...current,
        points: rawPoints,
        rawPoints: undefined,
        pointIds: current.pointIds.map((id, i) =>
          distance(current.points[i], rawPoints[i]) > 1e-8 ? undefined : id,
        ),
      });
      unsnapped = buildCadDocument(raw, doc, false);
    } catch {
      unsnapped = undefined;
    }
  }
  let next: CadSession | null = null;
  if (effective.commandId === 'segment') {
    const last = document.entities.at(-1);
    if (last?.kind === 'segment') {
      const previous = current.lineChain;
      const steps = previous?.steps.slice(0, previous.applied) ?? [];
      steps.push({
        segmentId: last.id,
        start: effective.points[0],
        startPointId: current.pointIds[0],
        rawStart: current.rawPoints?.[0],
        snap: current.pointSnaps?.[0],
      });
      next = {
        ...current,
        baseDocument: document,
        prefix: createId(),
        phase: 'points',
        points: [effective.points[1]],
        pointIds: [last.endPoint],
        rawPoints: undefined,
        pointSnaps: undefined,
        parameters: { ...current.parameters, length: '' },
        lineChain: { steps, applied: steps.length },
      };
    }
  }
  if (['compass', 'point', 'trim', 'extend'].includes(effective.commandId))
    next = {
      ...current,
      baseDocument: document,
      prefix: createId(),
      phase: 'points',
      points: [],
      pointIds: [],
      rawPoints: undefined,
      pointSnaps: undefined,
    };
  return {
    document,
    unsnapped,
    session: next,
    message: next ? cadPrompt(next) : def.name + '已完成',
  };
}
