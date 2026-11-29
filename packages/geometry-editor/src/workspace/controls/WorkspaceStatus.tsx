import type { RefObject } from 'react';
import { Crosshair } from 'lucide-react';
import { CommandStatus, type CommandStatusProps } from './CommandStatus';
import { DraftingToggles, type DraftingControls } from './DraftingToggles';

interface StatusProps extends CommandStatusProps, DraftingControls {
  axisLabel?: string;
  entityCount: number;
  selectionCount: number;
  cursorStatusRef: RefObject<HTMLOutputElement | null>;
}

export function WorkspaceStatus({ cursorStatusRef, ...p }: StatusProps) {
  return (
    <footer className="cad-statusbar">
      <CommandStatus {...p} />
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

        <DraftingToggles {...p} />
      </div>
    </footer>
  );
}
