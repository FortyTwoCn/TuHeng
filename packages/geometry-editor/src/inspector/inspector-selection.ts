/* 从正式图纸派生属性卡摘要、选集可用操作及提交错误。 */
import type { GeometryDocument, GeometryEntity, GeometryTargetRef } from '@tuheng/contracts';
import {
  angle,
  availableLineStyles,
  copySelectionEntities,
  deletionSet,
  formatCadScalar,
  formatGeometryError,
  length,
  lineGeometry,
  targetCapabilities,
  targetFromKey,
} from '@tuheng/geometry-core';
import { styleLabels } from './property-labels';
import type { EditorControls } from '../workspace/types';

export function inspectSelection(
  p: EditorControls,
  ref: GeometryTargetRef,
  entity?: GeometryEntity,
) {
  const doc = p.document;
  const cap = targetCapabilities(doc, ref, p.role, p.readOnly);
  const many = p.selected.length > 1;
  const eligible = p.selected.filter(
    (id) => targetCapabilities(doc, targetFromKey(id), p.role, p.readOnly).editable,
  );
  const styles = availableLineStyles(doc, p.selected, p.role),
    selectedStyles = new Set(
      doc.entities.filter((e) => p.selected.includes(e.id)).map((e) => e.lineStyle),
    );
  function blocked(check: () => unknown) {
    try {
      check();
      return '';
    } catch (e) {
      return formatGeometryError(e);
    }
  }
  const copyReason = p.readOnly
    ? '当前文档只读'
    : blocked(() => copySelectionEntities(doc, p.selected, p.role));
  const deleteReason = p.selected.some(
    (id) => !targetCapabilities(doc, targetFromKey(id), p.role, p.readOnly).deletable,
  )
    ? cap.editable && ref.kind === 'projectionAxis'
      ? '投影轴仍有图元、子投影轴或绑定关系依赖，请先处理这些依赖。'
      : '所选对象只读，无法删除'
    : blocked(() =>
        deletionSet(
          doc,
          p.selected.filter((id) => targetFromKey(id).kind === 'entity'),
          p.role,
        ),
      );

  const sharedStyle = selectedStyles.size === 1 ? [...selectedStyles][0] : undefined;
  const summary = many
    ? sharedStyle
      ? styleLabels[sharedStyle]
      : '多个值'
    : entitySummary(doc, entity);
  return { cap, many, eligible, styles, sharedStyle, summary, copyReason, deleteReason };
}

export type InspectorSelection = ReturnType<typeof inspectSelection>;
export type InspectorAction = (operation: () => GeometryDocument) => boolean;

export function applyInspectorAction(p: EditorControls, operation: () => GeometryDocument) {
  try {
    return !!p.commit(operation());
  } catch (error) {
    p.report(formatGeometryError(error));
    return false;
  }
}

function entitySummary(doc: GeometryDocument, entity?: GeometryEntity) {
  switch (entity?.kind) {
    case 'segment': {
      const { d } = lineGeometry(doc, entity);
      return '长度 ' + formatCadScalar(length(d)) + ' mm · ' + formatCadScalar(angle(d)) + '°';
    }
    case 'point':
      return (
        'u ' +
        formatCadScalar(entity.position.x) +
        ' · v ' +
        formatCadScalar(entity.position.y) +
        ' mm'
      );
    case 'circle':
      return '半径 ' + formatCadScalar(entity.radius) + ' mm';
    case 'arc':
      return (
        '半径 ' +
        formatCadScalar(entity.radius) +
        ' mm · 扫角 ' +
        formatCadScalar(entity.sweep) +
        '°'
      );
    case 'ellipse':
      return (
        '半轴 ' +
        formatCadScalar(entity.majorRadius) +
        ' / ' +
        formatCadScalar(entity.minorRadius) +
        ' mm'
      );
    case 'text':
      return entity.content;
    default:
      return '参考与属性';
  }
}
