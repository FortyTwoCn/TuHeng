import { useRef } from 'react';
import { Grid2X2, Grid3X3, Magnet, Moon, MoveUpRight, Settings2, Square, Sun } from 'lucide-react';
import type { ObjectSnapType } from '@tuheng/geometry-core';
import { ObjectSnapChoices } from './CadPreferences';
import { EditorPopover } from './EditorPopover';
import { WorkspaceAction } from './WorkspaceAction';
import type { EditorTheme } from '../theme';

export interface DraftingControls {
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
}

export function DraftingToggles(p: DraftingControls) {
  const snapMenu = useRef<HTMLButtonElement>(null);
  return (
    <div className="cad-mode-list" role="group" aria-label="绘图辅助">
      <WorkspaceAction
        variant="mode"
        label="显示网格"
        caption="网格"
        icon={Grid2X2}
        pressed={p.grid}
        onClick={p.toggleGrid}
      />
      <WorkspaceAction
        variant="mode"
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
          if (snapMenu.current?.getAttribute('aria-expanded') !== 'true') snapMenu.current?.click();
        }}
      >
        <WorkspaceAction
          variant="mode"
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
      <WorkspaceAction
        variant="mode"
        label="对象捕捉追踪"
        caption="追踪"
        icon={MoveUpRight}
        pressed={p.tracking}
        onClick={p.toggleTracking}
        shortcut="F11 Alt+T"
      />
      <WorkspaceAction
        variant="mode"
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
  );
}
