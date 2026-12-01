import type { GeometryDocument } from '@tuheng/contracts';
import { axisPairs, startAxis, type AxisDraft } from '../commands/axis-command';

const instructions: Record<AxisDraft['phase'], string> = {
  anchor: '点选轴的起点',
  direction: '点选轴的第二点',
  side: '点击轴的一侧展开',
  reference: '点选保留面中的直线或轴',
  offset: '移向展开侧，点击确定轴的位置',
};
export function AxisTools({
  doc,
  axis,
  change,
  close,
}: {
  doc: GeometryDocument;
  axis: AxisDraft;
  change: (draft: AxisDraft) => void;
  close: () => void;
}) {
  const { spec } = axis,
    pairs = axisPairs(doc);
  const current = pairs.findIndex(
    (p) =>
      p.retainedViewId === spec.retainedViewId &&
      p.replacedViewId === spec.replacedViewId &&
      p.parentId === spec.parentId,
  );
  const name = (id: string) => doc.views.find((v) => v.id === id)?.name;
  return (
    <div className="geo-axis-bar" role="dialog" aria-label="新增投影面（换面）">
      <label>
        保留投影面
        <select
          value={current}
          onChange={(e) => change(startAxis(doc, pairs[Number(e.target.value)], spec.method))}
        >
          {pairs.map((p, i) => (
            <option key={i} value={i}>
              {name(p.retainedViewId)} · 换 {name(p.replacedViewId)}
            </option>
          ))}
        </select>
      </label>
      <select
        aria-label="新轴构造"
        value={spec.method}
        onChange={(e) =>
          change(startAxis(doc, pairs[current], e.target.value as typeof spec.method))
        }
      >
        <option value="FREE">直接画轴</option>
        <option value="PARALLEL">平行已有线</option>
        <option value="PERPENDICULAR">垂直已有线</option>
      </select>
      <span role="status">
        <strong>
          {spec.name} / {spec.viewName}
        </strong>{' '}
        · {instructions[axis.phase]}
      </span>
      <button type="button" onClick={close} aria-label="取消新轴">
        取消
      </button>
    </div>
  );
}
