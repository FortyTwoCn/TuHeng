import { Eraser, Layers2, MoreHorizontal } from 'lucide-react';
import { EditorPopover } from './EditorPopover';
import { WorkspaceAction } from './WorkspaceAction';
import { ToolButton, ToolGroup, ToolList } from './RailToolMenu';
import { navigateButtons } from './button-navigation';
import type { RailControls, RailId } from './rail-tools';

const extraTransforms: RailId[] = ['copy', 'rotate', 'mirror'];
const editing: RailId[] = ['trim', 'extend', 'chamfer', 'fillet', 'hatch'];
const relations: RailId[] = [
  'connect',
  'relation-parallel',
  'relation-perpendicular',
  'projection',
];

export function ModifyRail(props: RailControls & { erase: () => void; canErase: boolean }) {
  const remove = (
    <WorkspaceAction
      variant="tool"
      className="cad-tool-erase"
      label="删除选中对象"
      caption="删除"
      icon={Eraser}
      data-command="erase"
      pressed={props.active === 'erase'}
      disabled={props.readOnly || !props.canErase}
      onClick={props.erase}
    />
  );
  return (
    <aside className="cad-rail cad-modify-rail" aria-label="修改工具" onKeyDown={navigateButtons}>
      <div className="cad-rail-desktop">
        <h3>变换</h3>
        <ToolButton id="move" controls={props} />
        <div className="cad-modify-other">
          <ToolList ids={extraTransforms} controls={props} />
          <h3>编辑</h3>
          <div className="cad-tool-grid">
            {editing.map((id) => (
              <ToolButton key={id} id={id} controls={props} />
            ))}
            {remove}
            <ToolButton id="compass" controls={props} />
          </div>
          <ToolGroup label="关系" icon={Layers2} ids={relations} controls={props} />
        </div>
        <EditorPopover
          label="更多修改工具"
          trigger={
            <>
              <MoreHorizontal size={16} aria-hidden="true" />
              <span>修改工具</span>
            </>
          }
          buttonClass="cad-rail-more cad-mobile-modify"
          placement="top-start"
        >
          <ToolList
            ids={[...extraTransforms, ...editing, 'compass', ...relations]}
            controls={props}
            fullName
          />
          {remove}
        </EditorPopover>
      </div>
    </aside>
  );
}
