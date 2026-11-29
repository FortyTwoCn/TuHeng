/* 倒角与圆角根据两次点选确定保留侧。共享节点和绑定检查在写入前完成。 */
import { createId, type GeometryDocument, type GeometryEntity, type Vec2 } from '@tuheng/contracts';
import { editable } from '../document/document';
import { removeUnusedControlPoints } from '../document/document-editing';
import { add, scale, sub, dot, cross, unit, angle, distance } from '../vectors';
import { lineGeometry } from '../primitives/line-geometry';
import { minorArc } from '../math';
import { cadMutation, type CadRole } from './cad-transforms';
import { editableCutTarget, addCutNode, CUT_EPSILON } from './cad-cut-target';

type Segment = Extract<GeometryEntity, { kind: 'segment' }>;

export type CornerSpec =
  { kind: 'chamfer'; distanceA?: number; distanceB?: number } | { kind: 'fillet'; radius?: number };
export function cornerAt(
  doc: GeometryDocument,
  aId: string,
  bId: string,
  aPick: Vec2,
  bPick: Vec2,
  spec: CornerSpec,
  role: CadRole,
  trim = true,
  preview = false,
) {
  const a = editableCutTarget(doc, aId, role),
    b = editableCutTarget(doc, bId, role);
  if (a.id === b.id || a.kind !== 'segment' || b.kind !== 'segment' || a.viewId !== b.viewId)
    throw Error('请选择同一投影视图中的两条不同有限线段');
  const al = lineGeometry(doc, a),
    bl = lineGeometry(doc, b);
  const ad = unit(al.d),
    bd = unit(bl.d);
  if (Math.abs(cross(ad, bd)) < 1e-8) {
    const gap = cross(ad, sub(bl.a, al.a));
    if (spec.kind !== 'fillet' || Math.abs(gap) <= CUT_EPSILON)
      throw Error('平行边只能倒圆角，重合边不能接角');
    const along = (p: Vec2) => dot(sub(p, al.a), ad);
    const aEnd = along(aPick) >= along(add(al.a, scale(al.d, 0.5)));
    const bEnd = along(bPick) >= along(add(bl.a, scale(bl.d, 0.5)));
    if (aEnd !== bEnd) throw Error('请点两条平行边的同一端');
    const end = aEnd ? Math.min : Math.max;
    const endAt = end(
      aEnd
        ? Math.max(along(al.a), along(add(al.a, al.d)))
        : Math.min(along(al.a), along(add(al.a, al.d))),
      aEnd
        ? Math.max(along(bl.a), along(add(bl.a, bl.d)))
        : Math.min(along(bl.a), along(add(bl.a, bl.d))),
    );
    const first = parallelEnd(al, ad, aEnd),
      second = parallelEnd(bl, ad, aEnd);
    const ta = add(al.a, scale(ad, endAt));
    const tb = add(ta, scale({ x: -ad.y, y: ad.x }, gap));
    const outward = scale(ad, aEnd ? 1 : -1);
    if (
      trim &&
      (
        [
          [al, first, ta],
          [bl, second, tb],
        ] as const
      ).some(
        ([line, key, p]) =>
          dot(sub(p, key === 'endPoint' ? line.a : add(line.a, line.d)), outward) <= CUT_EPSILON,
      )
    )
      throw Error('两条平行边没有可保留的共同范围');
    const center = scale(add(ta, tb), 0.5);
    return writeCorner(doc, a, b, first, second, ta, tb, role, trim, preview, {
      center,
      radius: Math.abs(gap) / 2,
      startAngle: angle(sub(ta, center)),
      sweep: cross(sub(ta, center), outward) > 0 ? 180 : -180,
    });
  }
  const vertex = add(al.a, scale(al.d, cross(sub(bl.a, al.a), bl.d) / cross(al.d, bl.d)));
  function ray(line: ReturnType<typeof lineGeometry>, pick: Vec2) {
    const u = unit(line.d),
      projection = dot(sub(pick, vertex), u);
    const dir = scale(
      u,
      Math.sign(projection || dot(sub(add(line.a, scale(line.d, 0.5)), vertex), u) || 1),
    );
    const near = dot(sub(line.a, vertex), dir),
      far = dot(sub(add(line.a, line.d), vertex), dir);
    return {
      dir,
      distance: Math.abs(projection),
      far: Math.max(near, far),
      end: near < far ? ('startPoint' as const) : ('endPoint' as const),
    };
  }
  const first = ray(al, aPick),
    second = ray(bl, bPick);
  const half = Math.acos(Math.max(-1, Math.min(1, dot(first.dir, second.dir)))) / 2;
  const distances =
    spec.kind === 'fillet'
      ? [
          (spec.radius ?? second.distance * Math.tan(half)) / Math.tan(half),
          (spec.radius ?? second.distance * Math.tan(half)) / Math.tan(half),
        ]
      : [spec.distanceA ?? first.distance, spec.distanceB ?? second.distance];
  if (distances.some((n) => !Number.isFinite(n) || n < 0))
    throw Error('请输入有效的非负半径或倒角距离');
  if (trim && [first, second].some((r, i) => distances[i] >= r.far - CUT_EPSILON))
    throw Error('半径或倒角距离超出所选边的可用长度');
  const ta = add(vertex, scale(first.dir, distances[0])),
    tb = add(vertex, scale(second.dir, distances[1]));
  if (distance(ta, tb) <= CUT_EPSILON && !trim) throw Error('尖角需要修剪或延长原边');
  const arc =
    spec.kind === 'fillet' && distances[0] > CUT_EPSILON
      ? (() => {
          const radius = spec.radius ?? distances[0] * Math.tan(half);
          const center = add(
            vertex,
            scale(unit(add(first.dir, second.dir)), radius / Math.sin(half)),
          );
          return { center, ...minorArc(center, ta, tb) };
        })()
      : undefined;
  return writeCorner(doc, a, b, first.end, second.end, ta, tb, role, trim, preview, arc);
}

type End = 'startPoint' | 'endPoint';
function parallelEnd(line: ReturnType<typeof lineGeometry>, axis: Vec2, atHighEnd: boolean): End {
  return dot(line.d, axis) > 0 === atHighEnd ? 'endPoint' : 'startPoint';
}
function writeCorner(
  doc: GeometryDocument,
  a: Segment,
  b: Segment,
  aEnd: End,
  bEnd: End,
  ta: Vec2,
  tb: Vec2,
  role: CadRole,
  trim: boolean,
  preview: boolean,
  arc?: { center: Vec2; radius: number; startAngle: number; sweep: number },
) {
  const sharp = distance(ta, tb) <= CUT_EPSILON;
  return cadMutation(doc, role, preview, new Set([a.id, b.id]), (d) => {
    const base = {
      viewId: a.viewId,
      layerId: a.layerId,
      lineStyle: a.lineStyle,
      ...(a.appearance ? { appearance: a.appearance } : {}),
    };
    let start: string | undefined, end: string | undefined;
    const oldNodes = new Set<string>();
    if (trim)
      for (const [source, key, p] of [
        [a, aEnd, ta],
        [b, bEnd, tb],
      ] as const) {
        const edge = d.entities.find((e) => e.id === source.id);
        if (edge?.kind !== 'segment') throw Error('倒角边不存在');
        const old = edge[key],
          node = d.entities.find((e) => e.id === old);
        if (
          !node ||
          !editable(doc, node, role) ||
          doc.constraints.some((r) => r.entityIds[0] === old && r.mode === 'BINDING') ||
          doc.referenceRelations?.some((r) => r.targetId === old && r.mode === 'BINDING')
        )
          throw Error('角点受题干或绑定保护，请先解除连接');
        edge[key] = (sharp && start) || addCutNode(d, source, p);
        oldNodes.add(old);
        if (source.id === a.id) start = edge[key];
        else end = edge[key];
      }
    if (arc) {
      const { center, ...geometry } = arc;
      d.entities.push({
        ...base,
        kind: 'arc',
        id: createId(),
        center: addCutNode(d, a, center),
        ...geometry,
      });
    } else if (!sharp) {
      d.entities.push({
        ...base,
        kind: 'segment',
        id: createId(),
        startPoint: start ?? addCutNode(d, a, ta),
        endPoint: end ?? addCutNode(d, b, tb),
      });
    }
    removeUnusedControlPoints(d, oldNodes, role);
  });
}
