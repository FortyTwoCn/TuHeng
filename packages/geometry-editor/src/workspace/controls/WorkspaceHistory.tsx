import { CornerUpLeft, Eraser, Undo2, Redo2 } from 'lucide-react';
import { EditorPopover } from './EditorPopover';
import { WorkspaceAction } from './WorkspaceAction';
import type { CadId } from '../../commands/useCadCommand';

export interface HistoryControls {
  readOnly: boolean;
  startCad: (id: CadId) => void;
  canUndo: boolean;
  canRedo: boolean;
  operations: { label: string; applied: boolean }[];
  jumpHistory: (direction: 'undo' | 'redo', count: number) => void;
  undo: () => void;
  redo: () => void;
}

export function WorkspaceHistory(p: HistoryControls) {
  return (
    <div className="cad-history-actions" aria-label="历史">
      <WorkspaceAction
        label="撤销"
        icon={Undo2}
        disabled={p.readOnly || !p.canUndo}
        onClick={p.undo}
      />
      <WorkspaceAction
        label="恢复"
        icon={Redo2}
        disabled={p.readOnly || !p.canRedo}
        onClick={p.redo}
      />
      {!p.readOnly && (p.canUndo || p.canRedo) && (
        <EditorPopover
          label="撤销与恢复历史"
          buttonClass="cad-action cad-history-more"
          panelClass="cad-history-menu"
          trigger={<CornerUpLeft size={15} aria-hidden="true" />}
        >
          {p.operations
            .filter((item) => item.applied)
            .reverse()
            .map((item, index) => (
              <button
                key={'undo-' + index}
                type="button"
                onClick={() => p.jumpHistory('undo', index + 1)}
              >
                撤销 {index + 1} 步 · {item.label}
              </button>
            ))}
          {p.operations
            .filter((item) => !item.applied)
            .map((item, index) => (
              <button
                key={'redo-' + index}
                type="button"
                onClick={() => p.jumpHistory('redo', index + 1)}
              >
                恢复 {index + 1} 步 · {item.label}
              </button>
            ))}
        </EditorPopover>
      )}
      <WorkspaceAction
        label="清空可编辑图形"
        icon={Eraser}
        disabled={p.readOnly}
        onClick={() => p.startCad('clear')}
      />
    </div>
  );
}
