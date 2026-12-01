import { useMemo, useRef, type Dispatch } from 'react';
import type { WorkspaceSession, SessionAction } from '../workspace/session';
import type { GeometryDocument } from '@tuheng/contracts';
import {
  CAD_COMMANDS,
  cadPrompt,
  cadStep,
  formatGeometryError,
  startCadSession,
  type CadSession,
  type CadCommandId,
} from '@tuheng/geometry-core';
import type { DrawingDefaults } from '../workspace/controls/LineStyleFields';

export type CadInput = Parameters<typeof cadStep>[2];
export type CadId = CadCommandId;
export interface CadController {
  session: CadSession | null;
  send: (...events: CadInput[]) => { next: GeometryDocument; raw?: GeometryDocument } | undefined;
  start: (id: CadId) => void;
  repeat: () => boolean;
}

export function useCadCommand(
  activity: WorkspaceSession['activity'],
  dispatch: Dispatch<SessionAction>,
  doc: GeometryDocument,
  fingerprint: string,
  viewId: string,
  role: 'student' | 'teacher',
  readOnly: boolean,
  selected: string[],
  commit: (next: GeometryDocument, label?: string) => GeometryDocument | undefined,
  undoLine: () => void,
  report: (message: string) => void,
  defaults: DrawingDefaults,
): CadController {
  // 命令须使用启动或上一段提交对应的文档。外部换图和权限变化会使它失效。
  const session =
    activity.kind === 'cad' &&
    activity.version === fingerprint &&
    !readOnly &&
    activity.command.role === role
      ? activity.command
      : null;
  const current = useMemo(
    () => session && { ...session, baseDocument: doc, ...defaults },
    [session, doc, defaults],
  );
  const lastCommand = useRef<CadId>(undefined);
  function start(id: CadId) {
    if (readOnly) return;
    try {
      const next = { ...startCadSession(id, doc, viewId, role, selected), ...defaults };
      dispatch({ type: 'cad', command: next, version: fingerprint });
      report(cadPrompt(next));
      if (id !== 'clear' && id !== 'erase') lastCommand.current = id;
    } catch (error) {
      report(formatGeometryError(error, '无法开始命令'));
    }
  }
  function send(...events: CadInput[]) {
    if (!current || readOnly) return;
    try {
      let operation: CadSession | null = current;
      let base = doc;
      let version = fingerprint;
      let edited: { next: GeometryDocument; raw?: GeometryDocument } | undefined;
      for (const event of events) {
        if (!operation) break;
        const result = cadStep(operation, base, event);
        if (result.undoLine) {
          undoLine();
          return;
        }
        if (result.document) {
          // 连续作图以这次真正写入历史的结果为下一步基线。
          const applied = commit(
            result.document,
            CAD_COMMANDS.find((c) => c.id === current.commandId)?.name,
          );
          if (!applied) return;
          version = JSON.stringify(applied);
          base = applied;
          edited = { next: applied, raw: result.unsnapped };
        }
        operation = result.session;
        report(result.message);
      }
      dispatch(
        operation ? { type: 'cad', command: operation, version } : { type: 'tool', tool: 'select' },
      );
      return edited;
    } catch (error) {
      report(formatGeometryError(error, '输入无效'));
    }
  }
  function repeat() {
    if (readOnly || !lastCommand.current) return false;
    start(lastCommand.current);
    return true;
  }
  return { session: current, start, repeat, send };
}
