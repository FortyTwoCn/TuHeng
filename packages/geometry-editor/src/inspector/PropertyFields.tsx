'use client';
import { usePropertyDraft } from './usePropertyDraft';
import { PrimitivePropertyFields, ExtraPrimitiveProperties } from './PrimitivePropertyFields';
import { entityNames, styleLabels } from './property-labels';
import type { GeometryDocument } from '@tuheng/contracts';
import { isCadEntity } from '@tuheng/contracts';
import { CadFields } from './CadFields';
import {
  availableLineStyles,
  applyProperties,
  editable,
  angle,
  formatCadScalar,
  length,
  lineGeometry,
  unbindReferences,
  bindToReference,
  targetCapabilities,
} from '@tuheng/geometry-core';
export function PropertyFields({
  document: doc,
  selected,
  role,
  readOnly,
  commit,
  report,
}: {
  document: GeometryDocument;
  selected: string[];
  role: 'teacher' | 'student';
  readOnly: boolean;
  commit: (d: GeometryDocument) => void;
  report: (s: string) => void;
}) {
  const e = doc.entities.find((e) => e.id === selected[0]);
  const { values, error, reset, run, change } = usePropertyDraft({
    doc,
    entity: e,
    commit,
    report,
  });
  if (!e) return null;
  const styles = availableLineStyles(doc, [e.id], role);
  const locked = readOnly || !editable(doc, e, role);
  const segment = e.kind === 'segment' ? lineGeometry(doc, e) : undefined;
  const field = (key: string, label: string) => (
    <label key={key}>
      {label}
      <input
        aria-label={label}
        type="text"
        inputMode={
          ['name', 'content', 'textOverride', 'label', 'toleranceCode', 'method'].includes(key)
            ? 'text'
            : 'decimal'
        }
        value={values[key] ?? ''}
        disabled={locked}
        onChange={(event) => change(key, event.target.value)}
      />
    </label>
  );
  const bindings =
    doc.referenceRelations?.filter((r) => r.targetId === e.id && r.mode === 'BINDING') ?? [];
  const placement = doc.referenceRelations
    ?.filter((r) => r.targetId === e.id && r.kind === 'POINT_ON_REFERENCE' && r.mode === 'POSITION')
    .at(-1);
  return (
    <div
      className="geo-property-form"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (!locked && event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          event.stopPropagation();
          run(() => applyProperties(doc, e.id, values, role));
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          reset();
          if (event.target instanceof HTMLElement) event.target.blur();
        }
      }}
    >
      <p className="geo-property-summary">
        {entityNames[e.kind]} · {doc.views.find((v) => v.id === e.viewId)?.name}
        {locked ? ' · 只读' : ''}
        {bindings.length ? ' · 已绑定' : ''}
      </p>
      {e.kind === 'curve' && <p>依次经过 {e.pointIds.length} 个点；拖动经过点可调整曲线。</p>}
      <div className="geo-fields">
        {isCadEntity(e) && (
          <CadFields
            doc={doc}
            e={e}
            field={field}
            values={values}
            locked={locked}
            change={change}
          />
        )}
        {!isCadEntity(e) && (
          <PrimitivePropertyFields
            e={e}
            field={field}
            values={values}
            locked={locked}
            change={change}
          />
        )}
        <label>
          线型
          <select
            aria-label="线型"
            value={values.style ?? e.lineStyle}
            disabled={locked || !styles.length}
            onChange={(event) => change('style', event.target.value)}
          >
            {styles.map((style) => (
              <option key={style} value={style}>
                {styleLabels[style]}
              </option>
            ))}
            {!styles.includes(e.lineStyle) && (
              <option value={e.lineStyle}>{styleLabels[e.lineStyle]}</option>
            )}
          </select>
        </label>
      </div>
      <ExtraPrimitiveProperties doc={doc} e={e} field={field} />
      {error && <p role="alert">{error}</p>}
      {!locked && (
        <div className="geo-form-actions">
          <button type="button" onClick={() => run(() => applyProperties(doc, e.id, values, role))}>
            确认属性
          </button>
          <button type="button" onClick={reset}>
            取消输入
          </button>
        </div>
      )}
      {!locked && bindings.length > 0 && (
        <button type="button" onClick={() => run(() => unbindReferences(doc, e.id, role))}>
          解除绑定
        </button>
      )}
      {!locked &&
        e.kind === 'point' &&
        placement &&
        !bindings.length &&
        (placement.reference.kind !== 'entity' ||
          targetCapabilities(doc, placement.reference, role).referenceable) && (
          <button
            type="button"
            onClick={() => run(() => bindToReference(doc, e.id, placement.reference, role))}
          >
            保持贴轴
          </button>
        )}
      <details>
        <summary>高级详情</summary>
        <code>{e.id}</code>
        {segment && (
          <p>
            当前局部方向 {formatCadScalar(angle(segment.d))}°，长度{' '}
            {formatCadScalar(length(segment.d))} mm
          </p>
        )}
      </details>
    </div>
  );
}
