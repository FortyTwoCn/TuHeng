import { DraftingCompass, Hash } from 'lucide-react';
import { FamilyTool, SelectionTool, ToolButton, ToolGroup, ToolList } from './RailToolMenu';
import { navigateButtons } from './button-navigation';
import type { RailControls, RailId } from './rail-tools';

const sketch: RailId[] = [
  'segment',
  'rectangle',
  'arc',
  'circle',
  'ellipse',
  'spline',
  'polygon',
  'point',
  'text',
  'direction',
  'pen',
];
const dimensions: RailId[] = [
  'linearDimension',
  'alignedDimension',
  'angularDimension',
  'radiusDimension',
  'diameterDimension',
];
const construction: RailId[] = ['line', 'new-axis'];
const symbols: RailId[] = ['datum', 'roughness', 'toleranceFrame', 'toleranceText'];

export function DrawingRail(controls: RailControls) {
  return (
    <aside
      className="cad-rail cad-drawing-rail"
      aria-label="绘图与标注工具"
      onKeyDown={navigateButtons}
    >
      <div className="cad-rail-desktop">
        <h3>选择</h3>
        <SelectionTool controls={controls} />
        <h3>绘图</h3>
        <div className="cad-tool-grid">
          {sketch.map((id) =>
            id === 'arc' ? (
              <FamilyTool key={id} label="圆弧工具" ids={['arc', 'arc3']} controls={controls} />
            ) : id === 'direction' ? (
              <FamilyTool
                key={id}
                label="向视符号"
                ids={['direction', 'leftDirection', 'rightDirection']}
                controls={controls}
              />
            ) : (
              <ToolButton key={id} id={id} controls={controls} />
            ),
          )}
        </div>
        <ToolGroup label="构造" icon={DraftingCompass} ids={construction} controls={controls} />
        <h3>标注</h3>
        <ToolList ids={dimensions} controls={controls} />
        <ToolGroup label="工程符号" icon={Hash} ids={symbols} controls={controls} />
      </div>
    </aside>
  );
}
