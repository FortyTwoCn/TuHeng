import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import type { CadSession } from './cad-session-types';
import { pickCadPosition } from './cad-picking';
import { buildCadDocument } from './cad-build';
import { effectiveSession, requiredPoints } from './cad-session-parameters';

export function cadPreview(
  session: CadSession,
  doc: GeometryDocument,
  position?: Vec2,
  entityId?: string,
  viewId = session.viewId,
  hiddenLayers: readonly string[] = [],
): GeometryDocument | null {
  if (
    session.baseDocument !== doc ||
    session.phase === 'setup' ||
    (session.phase === 'selection' && session.commandId !== 'hatch')
  )
    return null;
  try {
    const next =
      position && session.phase === 'points'
        ? pickCadPosition(session, doc, position, entityId, viewId, hiddenLayers)
        : session;
    const s = effectiveSession(next);
    if (s.commandId === 'compass' && s.parameters.opening && s.points.length === 2)
      return buildCadDocument(s, doc, true);
    if (s.points.length < requiredPoints(s) || (s.commandId === 'compass' && !s.parameters.opening))
      return null;
    return buildCadDocument(s, doc, true);
  } catch {
    return null;
  }
}
