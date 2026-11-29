import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { ReferenceDrawingModule } from './reference/ReferenceDrawingModule';
import { WorkspaceDivider, useWorkspaceSplit } from './WorkspaceDivider';
import { WorkspacePaneTabs } from './WorkspaceNavigation';
import { useWorkspaceFloatingWindow } from './useWorkspaceFloatingWindow';
import type { WorkspaceLayout } from './useWorkspaceLayout';

// 外围模块共用布局状态。窄屏把各工作面切为标签，主画布节点持续挂载。
export function EditorWorkspaceShell({
  layout,
  narration,
  timeline,
  audit,
  solid,
  reference,
  children,
}: {
  layout: WorkspaceLayout;
  narration?: ReactNode;
  timeline?: ReactNode;
  audit?: ReactNode;
  solid?: ReactNode;
  reference: Pick<
    ComponentProps<typeof ReferenceDrawingModule>,
    'entry' | 'loading' | 'error' | 'load' | 'copy' | 'copyDisabled' | 'close'
  >;
  children: ReactNode;
}) {
  const sheetSplit = useWorkspaceSplit(56, 36, 68);
  const referenceSplit = useWorkspaceSplit(30, 24, 47);
  const content = useRef<HTMLDivElement>(null);
  const [dockFits, setDockFits] = useState(true);
  useLayoutEffect(() => {
    const element = content.current;
    const editor = element?.closest('.geometry-editor');
    if (!element || !editor) return;
    const measure = () => setDockFits(editor.clientWidth <= 1000 || element.clientWidth >= 1160);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(editor);
    measure();
    return () => observer.disconnect();
  }, []);
  const canDock = dockFits || !solid || !(audit || narration);
  const docked = layout.docked && canDock;
  const placement = canDock ? layout.reference.placement : 'floating';
  const floating = useWorkspaceFloatingWindow(content, placement === 'floating');
  const style = {
    '--geo-split': `${sheetSplit.value}fr`,
    '--geo-split-solid': `${100 - sheetSplit.value}fr`,
    '--geo-split-main': `${100 - referenceSplit.value}fr`,
    '--geo-split-reference': `${referenceSplit.value}fr`,
  } as CSSProperties;
  return (
    <div
      className="geo-workspace-shell"
      data-pane={layout.pane === 'reference' && !docked ? 'sheet' : layout.pane}
      data-reference-docked={docked}
      style={style}
    >
      <WorkspacePaneTabs layout={layout} />
      <div ref={content} className="geo-workspace-content">
        <div
          className="geo-teaching-layout"
          data-has-sidebar={!!(audit || narration)}
          data-has-solid={!!solid}
        >
          {(audit || narration) && <div className="geo-teaching-sidebar">{audit || narration}</div>}
          <div className="geo-teaching-sheet" data-has-timeline={!!timeline}>
            {children}
            {timeline}
          </div>
          {solid && (
            <>
              <WorkspaceDivider split={sheetSplit} label="调整二维与三维分屏宽度" />
              {solid}
            </>
          )}
        </div>
        {docked && <WorkspaceDivider split={referenceSplit} label="调整参考图纸分屏宽度" reverse />}
        {layout.canReference && layout.reference.visibility !== 'closed' && (
          <ReferenceDrawingModule
            {...reference}
            {...floating}
            placement={placement}
            canDock={canDock}
            minimized={layout.reference.visibility === 'minimized'}
            place={layout.placeReference}
            minimize={layout.minimizeReference}
          />
        )}
        {layout.canReference && layout.reference.visibility === 'minimized' && (
          <button type="button" className="geo-reference-chip" onClick={layout.openReference}>
            参考图纸 · 点击展开
          </button>
        )}
      </div>
    </div>
  );
}
