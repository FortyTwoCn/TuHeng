import { useState } from 'react';
import { angle, formatCadAngle, renameProjectionAxis } from '@tuheng/geometry-core';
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
      <p>轴定义影响投影系，当前只支持重命名；需重设时先处理依赖再创建。</p>
    </>
  );
}
