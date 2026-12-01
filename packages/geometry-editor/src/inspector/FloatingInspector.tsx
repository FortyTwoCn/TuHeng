import type { RefObject } from 'react';
import { resolveReference, targetFromKey } from '@tuheng/geometry-core';
import { PropertyFields } from './PropertyFields';
import { entityNames } from './property-labels';
import { AxisPropertyFields } from './AxisPropertyFields';
import { SelectionPropertyFields } from './SelectionPropertyFields';
import { InspectorCommands } from './InspectorCommands';
import {
  applyInspectorAction,
  inspectSelection,
  type InspectorAction,
} from './inspector-selection';
import { useInspectorPosition } from './useInspectorPosition';
import type { EditorControls } from '../workspace/types';

export function FloatingInspector({
  controls: p,
  svg,
  cameraKey,
  beginEdit,
}: {
  controls: EditorControls;
  svg: RefObject<SVGSVGElement | null>;
  cameraKey: string;
  beginEdit: () => void;
}) {
  const { document: doc } = p;
  const key = p.selected[0];
  const ref = key ? targetFromKey(key) : undefined;
  const entity = doc.entities.find((item) => item.id === key);
  const axis =
    ref?.kind === 'projectionAxis'
      ? doc.auxiliarySystems?.find((item) => item.id === ref.systemId)
      : undefined;
  const expanded = p.session.panel === 'properties';
  const valid = !!ref && (ref.kind !== 'entity' || !!entity);
  const { node, freezePosition } = useInspectorPosition(
    doc,
    valid ? key : undefined,
    svg,
    cameraKey,
    expanded,
  );
  if (!ref || !valid) return null;

  const selection = inspectSelection(p, ref, entity);
  const { cap, many, summary, copyReason, deleteReason } = selection;
  const run: InspectorAction = (operation) => applyInspectorAction(p, operation);
  return (
    <div
      ref={node}
      role="dialog"
      aria-label="对象属性"
      className={`geo-floating-inspector ${expanded ? 'geo-properties-expanded' : ''}`}
      onPointerDown={(e) => e.stopPropagation()}
      onFocusCapture={(e) => {
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement ||
          e.target instanceof HTMLTextAreaElement
        ) {
          freezePosition(true);
          if (!e.target.disabled) beginEdit();
        }
      }}
      onBlurCapture={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          freezePosition(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          if (expanded) p.dispatch({ type: 'patch', patch: { panel: null } });
          else p.select([]);
        }
      }}
    >
      <div className="geo-card-heading">
        <strong>
          {many
            ? `已选 ${p.selected.length} 个对象`
            : entity
              ? entityNames[entity.kind]
              : resolveReference(doc, ref).name}
        </strong>
        <button
          type="button"
          disabled={!!copyReason}
          title={copyReason || '在文档内复制'}
          onClick={p.copySelection}
        >
          复制
        </button>
        <button
          type="button"
          disabled={!!deleteReason}
          title={deleteReason || '删除所选对象'}
          onClick={p.deleteSelection}
        >
          删除
        </button>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() =>
            p.dispatch({ type: 'patch', patch: { panel: expanded ? null : 'properties' } })
          }
        >
          {expanded ? '收起详情' : '编辑属性'}
        </button>
        <button
          type="button"
          aria-label="关闭对象属性"
          onClick={() => {
            p.dispatch({ type: 'patch', patch: { panel: null } });
            p.select([]);
          }}
        >
          ×
        </button>
      </div>
      {deleteReason && cap.editable && (
        <p className="geo-delete-reason" role="status">
          {deleteReason}
        </p>
      )}

      <div className="geo-compact-summary">
        {summary}
        {!cap.editable ? ' · 只读' : ''}
      </div>
      <div className="geo-card-details">
        {!many && entity && (
          <PropertyFields
            document={doc}
            selected={p.selected}
            role={p.role}
            lineRoles={p.lineRoles}
            readOnly={p.readOnly}
            commit={p.commit}
            report={p.report}
          />
        )}
        {!many && !entity && (
          <>
            <p>可选中和作为作图参考{!cap.editable ? ' · 只读' : ''}</p>
            {axis ? (
              <AxisPropertyFields
                key={JSON.stringify([axis.id, axis.name])}
                doc={doc}
                axis={axis}
                editable={cap.editable}
                role={p.role}
                run={run}
              />
            ) : (
              <p>系统基准，不允许拖移或删除。</p>
            )}
          </>
        )}
        {many && (
          <SelectionPropertyFields
            key={JSON.stringify(p.selected)}
            controls={p}
            selection={selection}
            run={run}
          />
        )}
        <InspectorCommands controls={p} entity={entity} target={ref} selection={selection} />
      </div>
    </div>
  );
}
