/* 将已具备参数的命令求值为图纸。预览复用同一几何规则，正式写入经过文档事务。 */
import { GEOMETRY_DOCUMENT_VERSION, type GeometryDocument, type Vec2 } from '@tuheng/contracts';
import type { CadSession } from './cad-session-types';
import { cadNumber } from '../cad-input';
import { cadPrimitiveEntities } from '../cad-primitives';
import { hatchStrokes } from '../hatch';
import { clearEditable, deleteEntities, deletionSet } from '../../document/document-editing';
import { transact } from '../../document/document';
import { angle, cross, distance, sub } from '../../vectors';
import { localToSheet, upgradeGeometryDocument, viewTransform } from '../../sheet';
import { checkedLineRole, withCorrectionLayer } from '../../drafting-styles';
import { transformSelection } from '../cad-transforms';
import { trimAt, trimInBox, extendAt } from '../cad-cut';
import { cornerAt } from '../cad-corners';

export function buildCadDocument(
  s: CadSession,
  doc: GeometryDocument,
  preview: boolean,
  pickedNodes?: Map<number, string>,
): GeometryDocument {
  const cmd = s.commandId,
    p = s.parameters,
    ids = s.ids,
    [a, b] = s.points;
  const sheet = (q: Vec2) => localToSheet(doc, s.viewId, q);
  switch (cmd) {
    case 'erase': {
      if (!ids.length) throw Error('请选择要删除的对象');
      if (!preview) return deleteEntities(doc, ids, s.role);
      const removed = deletionSet(doc, ids, s.role);
      return { ...doc, entities: doc.entities.filter((e) => !removed.has(e.id)) };
    }
    case 'move':
    case 'copy':
      return transformSelection(
        doc,
        ids,
        { kind: cmd, from: sheet(a), to: sheet(b) },
        s.role,
        preview,
      );
    case 'mirror':
      return transformSelection(
        doc,
        ids,
        { kind: 'mirror', a: sheet(a), b: sheet(b), keepSource: p.source === '保留' },
        s.role,
        preview,
      );
    case 'rotate': {
      const center = sheet(a);
      const frame = viewTransform(doc, s.viewId);
      const degrees =
        (p.angle.trim() ? cadNumber(p.angle, '角度', '°') : angle(sub(b, a))) *
        Math.sign(cross(frame.xAxis, frame.yAxis));
      if (!p.angle.trim() && distance(a, b) < 1e-8) throw Error('请选择不同于旋转中心的方向点');
      return transformSelection(doc, ids, { kind: 'rotate', center, degrees }, s.role, preview);
    }
    case 'trim':
    case 'extend': {
      const target = s.pointIds[0];
      if (!target && cmd === 'trim')
        return trimInBox(doc, ids, s.viewId, a, b, s.role, s.hiddenLayers, preview);
      if (!target) throw Error('请点击目标图形');
      return (cmd === 'trim' ? trimAt : extendAt)(doc, ids, target, a, s.role, preview);
    }
    case 'fillet':
    case 'chamfer': {
      const [first, second] = s.pointIds;
      if (!first || !second || first === second) throw Error('选择两条不同线段及各自保留的一侧');
      const spec =
        cmd === 'fillet'
          ? {
              kind: 'fillet' as const,
              radius: p.radius.trim() ? cadNumber(p.radius, '圆角半径', 'mm') : undefined,
            }
          : {
              kind: 'chamfer' as const,
              distanceA: p.distanceA.trim()
                ? cadNumber(p.distanceA, '第一边距离', 'mm')
                : undefined,
              distanceB: p.distanceB.trim()
                ? cadNumber(p.distanceB, '第二边距离', 'mm')
                : undefined,
            };
      return cornerAt(doc, first, second, a, b, spec, s.role, p.trim === '修剪', preview);
    }
    case 'clear':
      return preview ? doc : clearEditable(doc, s.role);
    default: {
      const lineRole = checkedLineRole(s.role, s.lineRole);
      const base: GeometryDocument =
        lineRole === 'AI_CORRECTION'
          ? { ...withCorrectionLayer(upgradeGeometryDocument(doc)), schemaVersion: GEOMETRY_DOCUMENT_VERSION }
          : doc;
      const entities = cadPrimitiveEntities(base, s, pickedNodes);
      if (!entities.length) return doc;
      if (entities[0].kind === 'hatch' && !preview) hatchStrokes(doc, entities[0]);
      return preview
        ? {
            ...base,
            schemaVersion: 'tuheng.geometry/3.0.0',
            entities: [...doc.entities, ...entities],
          }
        : transact(
            base,
            (d) => {
              d.schemaVersion = 'tuheng.geometry/3.0.0';
              d.entities.push(...entities);
            },
            s.role,
          );
    }
  }
}
