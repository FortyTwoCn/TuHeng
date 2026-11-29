import type { KeyboardEvent } from 'react';
import { CAD_COMMANDS } from '@tuheng/geometry-core';
import { textEntry } from '../commands/commands';
import type { EditorSession, SessionAction } from './session';
import type { useEditorCommands } from '../commands/useEditorCommands';
import type { useConstructionPlayback } from '../modules/animation/construction-playback';

export function workspaceShortcuts({
  playback,
  animation,
  exitTeaching,
  session,
  dispatch,
  commands,
  selected,
  select,
  undo,
  redo,
  toggle,
  focusCanvas,
}: {
  playback: boolean;
  animation: ReturnType<typeof useConstructionPlayback>;
  exitTeaching: () => void;
  session: EditorSession;
  dispatch: (action: SessionAction) => void;
  commands: ReturnType<typeof useEditorCommands>;
  selected: string[];
  select: (ids: string[]) => void;
  undo: () => void;
  redo: () => void;
  toggle: (key: 'objectSnap' | 'ortho' | 'tracking') => void;
  focusCanvas: () => void;
}) {
  const { panel } = session;
  const { cad, startCad, deleteSelection } = commands;
  return (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.defaultPrevented) return;
    if (e.key === 'Escape' && e.target instanceof HTMLSelectElement) {
      e.target.blur();
      focusCanvas();
    } else if (textEntry(e.target)) return;
    if (playback) {
      if (e.target === e.currentTarget || e.target instanceof SVGSVGElement) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          animation.jump(animation.index + (e.key === 'ArrowLeft' ? -1 : 1));
        }
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          animation.togglePlay();
        }
        if (e.key === 'Escape') exitTeaching();
      }
      return;
    }
    if (
      (e.target === e.currentTarget || e.target instanceof SVGSVGElement) &&
      !panel &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      (e.altKey ? e.key.toLowerCase() === 't' : ['F3', 'F8', 'F11'].includes(e.key))
    ) {
      e.preventDefault();
      if (!e.repeat) toggle(e.key === 'F3' ? 'objectSnap' : e.key === 'F8' ? 'ortho' : 'tracking');
      return;
    }
    if (
      cad.session &&
      (e.key === 'Escape' || (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)))
    ) {
      e.preventDefault();
      if (e.key === 'Escape' && e.repeat) return;
      cad.send({ type: e.key === 'Escape' ? 'cancel' : 'confirm' });
      return;
    }
    if (
      !cad.session &&
      !panel &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      (e.target === e.currentTarget || e.target instanceof SVGSVGElement) &&
      /^[a-z]$/i.test(e.key)
    ) {
      const cmd = CAD_COMMANDS.find((c) => c.aliases.includes(e.key.toLowerCase()));
      if (cmd) {
        e.preventDefault();
        startCad(cmd.id);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else if (cad.session?.commandId === 'segment' && cad.session.points.length)
        cad.send({ type: 'back' });
      else undo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    }
    if (!cad.session && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      deleteSelection();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (panel) dispatch({ type: 'patch', patch: { panel: null } });
      else if (session.construction) dispatch({ type: 'patch', patch: { construction: null } });
      else if (selected.length) select([]);
      else dispatch({ type: 'tool', tool: 'select' });
    }
  };
}
