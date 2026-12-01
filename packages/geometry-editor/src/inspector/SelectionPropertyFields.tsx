import { useState } from 'react';
import { previewTransform, setCadAppearance, transact } from '@tuheng/geometry-core';
import { LineStyleFields } from '../workspace/controls/LineStyleFields';
import type { EditorControls } from '../workspace/types';
import type { InspectorAction, InspectorSelection } from './inspector-selection';

const initialOffset = { x: '0', y: '0' };

export function SelectionPropertyFields({
  controls: p,
  selection,
  run,
}: {
  controls: EditorControls;
  selection: InspectorSelection;
  run: InspectorAction;
}) {
  const [delta, setDelta] = useState(initialOffset);
  const { eligible } = selection;
  const { document: doc } = p;
  const entities = doc.entities.filter((e) => p.selected.includes(e.id));
  return (
    <>
      <p>图纸位移（mm），共享节点只移动一次</p>
      <div className="geo-fields">
        <label>
          ΔU
          <input value={delta.x} onChange={(e) => setDelta((d) => ({ ...d, x: e.target.value }))} />
        </label>
        <label>
          ΔT
          <input value={delta.y} onChange={(e) => setDelta((d) => ({ ...d, y: e.target.value }))} />
        </label>
      </div>
      <button
        type="button"
        disabled={eligible.length !== p.selected.length}
        onClick={() => {
          const applied = run(() => {
            if (
              !delta.x.trim() ||
              !delta.y.trim() ||
              !Number.isFinite(Number(delta.x)) ||
              !Number.isFinite(Number(delta.y))
            )
              throw Error('请输入有效位移');
            return transact(
              previewTransform(doc, p.selected, { x: Number(delta.x), y: Number(delta.y) }, p.role),
              () => {},
              p.role,
            );
          });
          if (applied) setDelta(initialOffset);
        }}
      >
        确认移动
      </button>
      {entities.length > 0 && (
        <div className="geo-fields">
          <LineStyleFields
            entities={entities}
            lineRoles={p.lineRoles}
            disabled={p.readOnly || eligible.length !== p.selected.length || entities.length !== p.selected.length}
            change={(patch, lineRole) =>
              run(() => setCadAppearance(doc, p.selected, patch, p.role, lineRole))
            }
          />
        </div>
      )}
    </>
  );
}
