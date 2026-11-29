import { useState } from 'react';
import { previewTransform, setLineStyle, transact } from '@tuheng/geometry-core';
import { styleLabels } from './property-labels';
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
  const { eligible, styles, sharedStyle } = selection;
  const { document: doc } = p;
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
      <label>
        共同线型
        <select
          aria-label="共同线型"
          value={sharedStyle ?? ''}
          disabled={!styles.length || p.readOnly}
          onChange={(event) => {
            const style = styles.find((option) => option === event.target.value);
            if (style)
              run(() => p.selected.reduce((d, id) => setLineStyle(d, id, style, p.role), doc));
          }}
        >
          {!sharedStyle && <option value="">多个值</option>}
          {styles.map((s) => (
            <option key={s} value={s}>
              {styleLabels[s]}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
