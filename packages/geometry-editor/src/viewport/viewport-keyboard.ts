/* 画布精确输入与确认。先冲刷本帧指针预览，再交给 CAD 会话。 */
import { useCallback, type KeyboardEvent } from 'react';
import type { useViewportCommandPointer } from './useViewportCommandPointer';
import type { useViewportDraft } from './useViewportDraft';
import type { ViewportProps } from './viewport-types';

export function useViewportKeyboard(
  props: ViewportProps,
  {
    focusCanvas,
    busy,
    axisDraft,
    command,
    startInput,
    flushMotion,
    measuring,
  }: {
    focusCanvas: () => void;
    busy: () => boolean;
    axisDraft: ReturnType<typeof useViewportDraft>['axisDraft'];
    command: ReturnType<typeof useViewportCommandPointer>;
    startInput: (key?: string) => void;
    flushMotion: () => void;
    measuring: boolean;
  },
) {
  const { tool, readOnly } = props;
  const { cad, precision } = command;
  const finishFromCanvas = useCallback(() => {
    if (busy() || readOnly) return false;
    flushMotion();
    if (!cad)
      return (
        tool === 'select' &&
        !props.session.construction &&
        !axisDraft &&
        !props.session.panel &&
        props.cad.repeat()
      );
    if (cad.phase === 'setup') return false;
    const cursor = command.readCursor() ?? command.activeCursor;
    if (
      cad.commandId === 'compass' &&
      cad.parameters.opening &&
      cad.points.length === 1 &&
      cursor
    ) {
      props.cad.send({ type: 'stamp', position: cursor.position });
    } else props.cad.send({ type: 'confirm' });
    focusCanvas();
    return true;
  }, [
    axisDraft,
    busy,
    cad,
    command,
    flushMotion,
    focusCanvas,
    props.cad,
    props.session,
    readOnly,
    tool,
  ]);

  function keyDown(e: KeyboardEvent<SVGSVGElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    if (e.key === 'Escape' && precision.input && !e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      precision.input.cancel();
      return;
    }
    if ((e.code === 'Space' || (e.key === 'Enter' && cad)) && !e.repeat && finishFromCanvas()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!precision.input && !measuring) return;
    if (e.key === 'Tab' || /^[\d+.-]$/.test(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      flushMotion();
      startInput(e.key === 'Tab' ? undefined : e.key);
    }
  }

  return { keyDown, finishFromCanvas };
}
