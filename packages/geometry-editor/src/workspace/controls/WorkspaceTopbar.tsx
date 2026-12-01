import type { ReactNode } from 'react';
import { BookOpen, ClipboardCheck, Focus, Maximize2, Minimize2, Ruler } from 'lucide-react';
import { WorkspaceAction } from './WorkspaceAction';
import { WorkspaceHistory, type HistoryControls } from './WorkspaceHistory';
import { WorkspaceFileMenu, type WorkspaceFileActions } from './WorkspaceFileMenu';
import type { WorkspaceMode } from '../../modules/useWorkspaceLayout';

interface TopbarProps extends HistoryControls {
  title: string;
  styleControls: ReactNode;
  sheetControl: ReactNode;
  gridControl: ReactNode;
  expanded: boolean;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  standalone: boolean;
  filesReadOnly: boolean;
  workspace: {
    mode: WorkspaceMode;
    changeMode: (mode: WorkspaceMode) => void;
    modules: ReactNode;
    audit?: { open: boolean; toggle: () => void };
    reference?: { open: boolean; toggle: () => void };
  };
  fit: () => void;
  toggleExpanded: () => void;
  fileActions: WorkspaceFileActions;
}
export function WorkspaceTopbar(p: TopbarProps) {
  return (
    <header className="cad-topbar" aria-label="图纸与绘图设置">
      <div className="cad-sheet-control">
        <DraftIcon />
        {p.sheetControl ?? <strong>{p.title}</strong>}
      </div>
      <WorkspaceHistory {...p} />
      {p.gridControl}
      <div className="cad-top-styles" aria-label="当前绘图样式">
        {p.styleControls}
      </div>
      <div className="cad-view-actions">
        <div className="cad-teaching-actions">
          <div className="cad-workspace-mode" role="group" aria-label="工作区模式">
            <button
              type="button"
              aria-pressed={p.workspace.mode === 'drafting'}
              onClick={() => p.workspace.changeMode('drafting')}
            >
              作图
            </button>
            <button
              type="button"
              aria-pressed={p.workspace.mode === 'teaching'}
              onClick={() => p.workspace.changeMode('teaching')}
            >
              讲解
            </button>
          </div>
          {p.workspace.modules}
          {p.workspace.audit && (
            <WorkspaceAction
              label="格式审核"
              icon={ClipboardCheck}
              pressed={p.workspace.audit.open}
              onClick={p.workspace.audit.toggle}
            />
          )}
          {p.workspace.reference && (
            <WorkspaceAction
              label="参考图纸"
              icon={BookOpen}
              pressed={p.workspace.reference.open}
              onClick={p.workspace.reference.toggle}
            />
          )}
        </div>
        <WorkspaceAction label="完整展开图" icon={Focus} onClick={p.fit} />
        <WorkspaceFileMenu fileActions={p.fileActions} readOnly={p.filesReadOnly} />
        <WorkspaceAction
          label={p.fullscreen ? '退出全屏' : '全屏'}
          icon={p.fullscreen ? Minimize2 : Maximize2}
          onClick={p.toggleFullscreen}
        />
        {!p.standalone && (
          <WorkspaceAction
            label={p.expanded ? '退出展开' : '展开编辑'}
            icon={p.expanded ? Minimize2 : Maximize2}
            onClick={p.toggleExpanded}
          />
        )}
      </div>
    </header>
  );
}
function DraftIcon() {
  return (
    <span className="cad-sheet-mark" aria-hidden="true">
      <Ruler size={19} strokeWidth={2} />
    </span>
  );
}
