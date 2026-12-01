import type { GeometryDocument, ProjectionAxis } from '@tuheng/contracts';
import { transact } from './document/document';
import { axisDirection, previousAxis, unfoldNormal } from './projection-systems';
import { localToSheet, sheetToLocal } from './sheet';
import { add, scale, sub, unit } from './vectors';

/** Keep dependent axes in their retained view's local coordinates and refresh their fold definitions atomically. */
export function adjustProjectionAxis(
  doc: GeometryDocument,
  id: string,
  offset: number,
  angle: number,
  side: 1 | -1,
  role: 'teacher' | 'student',
) {
  if (![offset, angle].every(Number.isFinite)) throw Error('请填写有效的轴偏移和角度');
  if (!doc.auxiliarySystems?.some((a) => a.id === id)) throw Error('轴不存在');
  return transact(
    doc,
    (d) => {
      const axes = new Map(d.auxiliarySystems!.map((a) => [a.id, a])),
        done = new Set<string>(),
        changed = new Set<string>();
      const update = (a: ProjectionAxis) => {
        if (done.has(a.id)) return;
        done.add(a.id);
        const deps = [
          a.parentId,
          a.referenceAxis?.kind === 'projectionAxis' ? a.referenceAxis.systemId : null,
        ].filter((x): x is string => !!x);
        for (const dep of deps) update(axes.get(dep)!);
        if (a.id !== id && !deps.some((dep) => changed.has(dep))) return;
        if (
          role === 'student' &&
          (a.locked || a.owner !== 'STUDENT' || !d.sheet?.allowAuxiliaryViews)
        )
          throw Error('题干轴只读');
        const transform = (p: typeof a.anchor) =>
          localToSheet(d, a.retainedViewId, sheetToLocal(doc, a.retainedViewId, p));
        const from = transform(a.anchor),
          to = transform(add(a.anchor, a.tangent));
        a.anchor = a.id === id ? add(from, scale(a.positiveNormal, offset)) : from;
        if (a.method === 'FREE')
          a.tangent =
            a.id === id
              ? { x: Math.cos((angle * Math.PI) / 180), y: Math.sin((angle * Math.PI) / 180) }
              : unit(sub(to, from));
        else a.tangent = axisDirection(d, { ...a, through: to });
        if (a.id === id) a.side = side;
        a.positiveNormal = unfoldNormal(a.tangent, a.side);
        if (a.parentId) a.oldAxis = previousAxis(axes.get(a.parentId)!, a.replacedViewId);
        d.views.find((v) => v.id === a.newViewId)!.transform = {
          origin: a.anchor,
          xAxis: a.tangent,
          yAxis: a.positiveNormal,
        };
        changed.add(a.id);
      };
      for (const axis of axes.values()) update(axis);
    },
    role,
  );
}
