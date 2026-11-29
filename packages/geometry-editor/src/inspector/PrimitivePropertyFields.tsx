import type { ReactNode } from 'react';
import type { GeometryDocument, GeometryEntity } from '@tuheng/contracts';
import { formatCadScalar, lineGeometry } from '@tuheng/geometry-core';

type Fields = {
  e: GeometryEntity;
  field: (key: string, label: string) => ReactNode;
  values: Record<string, string>;
  locked: boolean;
  change: (key: string, value: string) => void;
};

function reversedSweep(value: string) {
  const sweep = Number(value);
  if (Math.abs(sweep) === 360) return String(-sweep);
  return String(sweep > 0 ? sweep - 360 : sweep + 360);
}

export function PrimitivePropertyFields({ e, field, values, locked, change }: Fields) {
  return (
    <>
      {e.kind === 'point' && (
        <>
          {field('name', '点名称')}
          {field('u', '局部 u (mm)')}
          {field('v', '局部 v (mm)')}
        </>
      )}
      {e.kind === 'segment' && (
        <>
          {field('length', '长度 (mm)')}
          {field('angle', '局部角度 (°)')}
          <label>
            固定端
            <select
              aria-label="固定端"
              value={values.fixed ?? 'start'}
              disabled={locked}
              onChange={(event) => change('fixed', event.target.value)}
            >
              <option value="start">固定起点</option>
              <option value="end">固定终点</option>
              <option value="midpoint">固定中点</option>
            </select>
          </label>
        </>
      )}
      {e.kind === 'line' && (
        <>
          {field('angle', '局部角度 (°)')}
          {field('u', '锚点 u (mm)')}
          {field('v', '锚点 v (mm)')}
        </>
      )}
      {(e.kind === 'circle' || e.kind === 'arc') && <>{field('radius', '半径 (mm)')}</>}
      {e.kind === 'arc' && (
        <>
          {field('startAngle', '起始角 (°)')}
          {field('sweep', '有向扫角 (°)')}
          <span>
            弧长 {formatCadScalar(((Math.abs(e.sweep) * Math.PI) / 180) * e.radius)} mm ·{' '}
            {e.sweep > 0 ? '逆时针' : '顺时针'}
          </span>
          <button
            type="button"
            disabled={locked}
            onClick={() => change('sweep', reversedSweep(values.sweep))}
          >
            切换弧方向
          </button>
        </>
      )}
    </>
  );
}

export function ExtraPrimitiveProperties({
  doc,
  e,
  field,
}: Pick<Fields, 'e' | 'field'> & { doc: GeometryDocument }) {
  if (e.kind !== 'circle' && e.kind !== 'arc' && e.kind !== 'segment') return null;
  return (
    <details>
      <summary>更多属性</summary>
      <div className="geo-fields">
        {e.kind === 'segment' ? (
          <SegmentEndpoints doc={doc} entity={e} />
        ) : (
          <>
            {field('u', '圆心 u (mm)')}
            {field('v', '圆心 v (mm)')}
            <span>直径 {formatCadScalar(e.radius * 2)} mm</span>
          </>
        )}
      </div>
    </details>
  );
}

function SegmentEndpoints({
  doc,
  entity,
}: {
  doc: GeometryDocument;
  entity: Extract<GeometryEntity, { kind: 'segment' }>;
}) {
  const { a: start, d: direction } = lineGeometry(doc, entity);
  return (
    <>
      <span>
        起点 u / v　{formatCadScalar(start.x)} / {formatCadScalar(start.y)} mm
      </span>
      <span>
        终点 u / v　{formatCadScalar(start.x + direction.x)} /{' '}
        {formatCadScalar(start.y + direction.y)} mm
      </span>
    </>
  );
}
