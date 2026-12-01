import { useState } from 'react';
import {
  adjustProjectionAxis,
  angle,
  formatCadAngle,
  renameProjectionAxis,
} from '@tuheng/geometry-core';
import type { GeometryDocument } from '@tuheng/contracts';
import type { InspectorAction } from './inspector-selection';

export function AxisPropertyFields({
  doc,
  axis,
  role,
  editable,
  run,
}: {
  doc: GeometryDocument;
  axis: NonNullable<GeometryDocument['auxiliarySystems']>[number];
  role: 'student' | 'teacher';
  editable: boolean;
  run: InspectorAction;
}) {
  const [name, setName] = useState(axis.name);
  const [offset, setOffset] = useState('0'),
    [degrees, setDegrees] = useState(String(Number(angle(axis.tangent).toFixed(6)))),
    [side, setSide] = useState(axis.side);
  const newView = doc.views.find((v) => v.id === axis.newViewId);
  return (
    <>
      <p>
        {{ FREE: '普通投影轴', PARALLEL: '平行投影轴', PERPENDICULAR: '垂直投影轴' }[axis.method]} ·
        方向 {formatCadAngle(angle(axis.tangent), 1)}° · 保留{' '}
        {doc.views.find((v) => v.id === axis.retainedViewId)?.name} · 替换{' '}
        {doc.views.find((v) => v.id === axis.replacedViewId)?.name} · 新面 {newView?.name} ·
        沿轴正向的
        {axis.side === 1 ? '左侧展开' : '右侧展开'}
      </p>
      <label>
        轴名称
        <input value={name} disabled={!editable} onChange={(e) => setName(e.target.value)} />
      </label>
      <button
        type="button"
        disabled={!editable}
        onClick={() =>
          newView && run(() => renameProjectionAxis(doc, axis.id, name, newView.name, role))
        }
      >
        确认轴名称
      </button>
      {editable && (
        <details>
          <summary>调整换面轴</summary>
          <label>
            法向偏移 (mm)
            <input type="number" value={offset} onChange={(e) => setOffset(e.target.value)} />
          </label>
          {axis.method === 'FREE' && (
            <label>
              图纸角度 (°)
              <input type="number" value={degrees} onChange={(e) => setDegrees(e.target.value)} />
            </label>
          )}
          <label>
            展开侧
            <select value={side} onChange={(e) => setSide(e.target.value === '1' ? 1 : -1)}>
              <option value={1}>轴向左侧</option>
              <option value={-1}>轴向右侧</option>
            </select>
          </label>
          <button
            type="button"
            disabled={!offset || !degrees}
            onClick={() => {
              run(() =>
                adjustProjectionAxis(doc, axis.id, Number(offset), Number(degrees), side, role),
              );
              setOffset('0');
            }}
          >
            应用轴调整
          </button>
        </details>
      )}
    </>
  );
}
