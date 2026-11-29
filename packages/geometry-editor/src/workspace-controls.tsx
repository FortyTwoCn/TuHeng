import { useRef, type ReactNode, type RefObject } from 'react';
import {
  Check,
  BookOpen,
  ClipboardCheck,
  CornerUpLeft,
  Crosshair,
  FileJson,
  FileText,
  Film,
  Eraser,
  Focus,
  FolderOpen,
  Grid2X2,
  Grid3X3,
  Image,
  Magnet,
  Maximize2,
  Minimize2,
  Moon,
  MoveUpRight,
  Package,
  Redo2,
  Ruler,
  ScanLine,
  Settings2,
  Square,
  Sun,
  Undo2,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react';
import { CAD_COMMANDS, cadPrompt, type ObjectSnapType } from '@tuheng/geometry-core';
import { ObjectSnapChoices } from './CadPreferences';
import { EditorPopover } from './EditorPopover';
import type { CadController, CadId } from './useCadCommand';
import { WorkspaceAction } from './WorkspaceAction';
import { CommandParameters, CommandSetup } from './CommandParameters';
import type { ConstructionFileActions } from './modules/animation/AnimationNarrationModule';
import type { WorkspaceMode } from './modules/useWorkspaceLayout';
import type { EditorTheme } from './theme';

interface TopbarProps {
  title: string;
  styleControls: ReactNode;
  sheetControl: ReactNode;
  expanded: boolean;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  standalone: boolean;
  startCad: (id: CadId) => void;
  readOnly: boolean;
  filesReadOnly: boolean;
  workspace: {
    mode: WorkspaceMode;
    changeMode: (mode: WorkspaceMode) => void;
    modules: ReactNode;
    audit?: { open: boolean; toggle: () => void };
    reference?: { open: boolean; toggle: () => void };
  };
  canUndo: boolean;
  canRedo: boolean;
  operations: { label: string; applied: boolean }[];
  jumpHistory: (direction: 'undo' | 'redo', count: number) => void;
  undo: () => void;
  redo: () => void;
  fit: () => void;
  toggleExpanded: () => void;
  fileActions: Record<
    | 'importJson'
    | 'importDxf'
    | 'json'
    | 'dxf'
    | 'schema'
    | 'svg'
    | 'png'
    | 'viewPng'
    | 'zip'
    | 'narrative'
    | 'inspect',
    () => void
  > &
    ConstructionFileActions & { loadReference?: () => void };
}
export function WorkspaceTopbar(p: TopbarProps) {
  return (
    <header className="cad-topbar" aria-label="图纸与绘图设置">
      <div className="cad-sheet-control">
        <DraftIcon />
        {p.sheetControl ?? <strong>{p.title}</strong>}
      </div>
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
        <EditorPopover
          label="文件"
          buttonClass="cad-action cad-file-trigger"
          trigger={
            <>
              <FolderOpen size={17} />
              <span>文件</span>
            </>
          }
        >
          <WorkspaceAction
            label="打开 JSON 或图纸包 ZIP"
            icon={Upload}
            onClick={p.fileActions.importJson}
            disabled={p.filesReadOnly}
          />
          {!p.filesReadOnly && (
            <WorkspaceAction label="导入 DXF" icon={Upload} onClick={p.fileActions.importDxf} />
          )}
          {p.fileActions.loadReference && (
            <WorkspaceAction
              label="加载参考图纸"
              icon={BookOpen}
              onClick={p.fileActions.loadReference}
            />
          )}
          <WorkspaceAction label="导出 JSON" icon={FileJson} onClick={p.fileActions.json} />
          <WorkspaceAction label="导出 DXF" icon={ScanLine} onClick={p.fileActions.dxf} />
          <WorkspaceAction
            label="下载图纸 JSON Schema"
            icon={FileJson}
            onClick={p.fileActions.schema}
          />
          <WorkspaceAction label="导出展开图 SVG" icon={ScanLine} onClick={p.fileActions.svg} />
          <WorkspaceAction label="下载预览 PNG" icon={Image} onClick={p.fileActions.png} />
          <WorkspaceAction label="下载当前视图 PNG" icon={Image} onClick={p.fileActions.viewPng} />
          <WorkspaceAction label="下载图纸包 ZIP" icon={Package} onClick={p.fileActions.zip} />
          <WorkspaceAction
            label="导入动画 JSON"
            icon={Upload}
            onClick={p.fileActions.importAnimation}
            disabled={p.filesReadOnly}
          />
          <WorkspaceAction label="导出动画 JSON" icon={Film} onClick={p.fileActions.animation} />
          <WorkspaceAction
            label="下载动画 JSON Schema"
            icon={FileJson}
            onClick={p.fileActions.animationSchema}
          />
          <WorkspaceAction label="导出关系描述" icon={FileText} onClick={p.fileActions.narrative} />
          <WorkspaceAction label="查看文档" icon={FileJson} onClick={p.fileActions.inspect} />
        </EditorPopover>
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
interface StatusProps {
  cad: CadController;
  focusCanvas: () => void;
  viewName: string;
  axisLabel?: string;
  toolName: string;
  message: string;
  entityCount: number;
  selectionCount: number;
  snapping: boolean;
  toggleSnap: () => void;
  objectTypes: readonly ObjectSnapType[];
  changeObjectTypes: (types: ObjectSnapType[]) => void;
  orthogonal: boolean;
  toggleOrthogonal: () => void;
  grid: boolean;
  toggleGrid: () => void;
  gridSnap: boolean;
  toggleGridSnap: () => void;
  tracking: boolean;
  toggleTracking: () => void;
  openSettings: () => void;
  theme: EditorTheme;
  toggleTheme: () => void;
  cursorStatusRef: RefObject<HTMLOutputElement | null>;
}
function Toggle({
  label,
  caption,
  icon: Icon,
  pressed,
  onClick,
  shortcut,
}: {
  label: string;
  caption: string;
  icon: LucideIcon;
  pressed: boolean;
  onClick: () => void;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      className="cad-mode-toggle"
      aria-pressed={pressed}
      aria-label={label}
      title={shortcut ? `${label}（${shortcut.replaceAll(' ', ' / ')}）` : label}
      aria-keyshortcuts={shortcut}
      onClick={onClick}
    >
      <Icon size={15} aria-hidden="true" />
      <span>{caption}</span>
    </button>
  );
}
export function WorkspaceStatus({ cursorStatusRef, ...p }: StatusProps) {
  const snapMenu = useRef<HTMLButtonElement>(null);
  const session = p.cad.session;
  const label = CAD_COMMANDS.find((c) => c.id === session?.commandId)?.name ?? p.toolName;
  return (
    <footer className="cad-statusbar">
      <div
        className="cad-command-state"
        role={session ? 'region' : undefined}
        aria-label={session ? 'CAD 命令' : undefined}
        data-setup={session?.phase === 'setup' || undefined}
      >
        <strong>{label}</strong>
        <span className="cad-step-message" role="status" title={p.message}>
          {p.message || (session ? cadPrompt(session) : '')}
        </span>
        {session?.phase === 'setup' ? (
          <CommandSetup key={session.prefix} cad={p.cad} />
        ) : (
          session && (
            <div className="cad-steps">
              <CommandParameters key={session.commandId} cad={p.cad} viewName={p.viewName} />
              <WorkspaceAction
                label="退一步"
                icon={CornerUpLeft}
                onClick={() => {
                  p.cad.send({ type: 'back' });
                  p.focusCanvas();
                }}
              />
              <WorkspaceAction
                label="取消"
                icon={X}
                onClick={() => {
                  p.cad.send({ type: 'cancel', exit: true });
                  p.focusCanvas();
                }}
              />
              <WorkspaceAction
                label="完成"
                icon={Check}
                className="cad-accept"
                onClick={() => {
                  p.cad.send({ type: 'confirm' });
                  p.focusCanvas();
                }}
              />
            </div>
          )
        )}
      </div>
      <div className="cad-status-modes">
        <div className="cad-coordinate-readout">
          <Crosshair size={14} aria-hidden="true" />
          <span>
            {p.viewName}
            {p.axisLabel && ' · ' + p.axisLabel}
          </span>
          <output ref={cursorStatusRef} aria-label="图纸坐标" aria-live="off">
            —, — mm
          </output>
          <small>{p.selectionCount ? '已选 ' + p.selectionCount : p.entityCount + ' 个对象'}</small>
        </div>
        <div className="cad-mode-list" role="group" aria-label="绘图辅助">
          <Toggle
            label="显示网格"
            caption="网格"
            icon={Grid2X2}
            pressed={p.grid}
            onClick={p.toggleGrid}
          />
          <Toggle
            label="网格捕捉"
            caption="网格捕捉"
            icon={Grid3X3}
            pressed={p.gridSnap}
            onClick={p.toggleGridSnap}
          />
          <div
            className="cad-snap-split"
            onContextMenu={(e) => {
              e.preventDefault();
              if (snapMenu.current?.getAttribute('aria-expanded') !== 'true')
                snapMenu.current?.click();
            }}
          >
            <Toggle
              label="对象捕捉"
              caption="对象捕捉"
              icon={Magnet}
              pressed={p.snapping}
              onClick={p.toggleSnap}
              shortcut="F3"
            />
            <EditorPopover
              label="对象捕捉类型"
              trigger={<></>}
              buttonClass="cad-mode-toggle cad-snap-more"
              panelClass="cad-snap-menu"
              placement="top-start"
              triggerRef={snapMenu}
            >
              <ObjectSnapChoices selected={p.objectTypes} change={p.changeObjectTypes} />
            </EditorPopover>
          </div>
          <Toggle
            label="对象捕捉追踪"
            caption="追踪"
            icon={MoveUpRight}
            pressed={p.tracking}
            onClick={p.toggleTracking}
            shortcut="F11 Alt+T"
          />
          <Toggle
            label="正交"
            caption="正交"
            icon={Square}
            pressed={p.orthogonal}
            onClick={p.toggleOrthogonal}
            shortcut="F8"
          />
          <WorkspaceAction label="视图/设置" icon={Settings2} onClick={p.openSettings} />
          <WorkspaceAction
            label={p.theme === 'dark' ? '切换浅色画布' : '切换深色画布'}
            className="cad-theme-toggle"
            icon={p.theme === 'dark' ? Sun : Moon}
            onClick={p.toggleTheme}
          />
        </div>
      </div>
    </footer>
  );
}
