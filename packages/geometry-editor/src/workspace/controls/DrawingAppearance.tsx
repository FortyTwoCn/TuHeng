import type { GeometryDocument, LayerRole } from '@tuheng/contracts';
import {
  defaultLineInk,
  editable,
  formatGeometryError,
  lineStyleForRole,
  setCadAppearance,
  type DrawingAppearance as Appearance,
} from '@tuheng/geometry-core';
import { useLayoutEffect, useRef } from 'react';
import { themeValue, type EditorTheme } from '../theme';
import { TopbarSelect } from './TopbarSelect';
import { commonValue, LineStyleFields, type DrawingDefaults } from './LineStyleFields';

export function DrawingAppearance({
  theme,
  initial,
  doc,
  selected,
  role,
  lineRoles,
  readOnly,
  commit,
  change,
  report,
  focusCanvas,
}: {
  theme: EditorTheme;
  initial: DrawingDefaults;
  doc: GeometryDocument;
  selected: string[];
  role: 'teacher' | 'student';
  lineRoles: readonly LayerRole[];
  readOnly: boolean;
  commit: (d: GeometryDocument, label?: string) => void;
  change: (v: DrawingDefaults) => void;
  report: (s: string) => void;
  focusCanvas: () => void;
}) {
  const entities = doc.entities.filter((e) => selected.includes(e.id));
  const allowed =
    !readOnly &&
    selected.length === entities.length &&
    entities.every((e) => editable(doc, e, role));
  const colorInput = useRef<HTMLInputElement>(null);
  const defaultInk = defaultLineInk(lineStyleForRole(initial.lineRole));
  const color = commonValue(
    entities.map((e) => e.appearance?.color ?? defaultLineInk(e.lineStyle)),
    initial.appearance.color ?? defaultInk,
  );
  const widths = entities.map((e) => e.appearance?.widthMm);
  const width = commonValue(widths, initial.appearance.widthMm);
  const mixedWidth = width === undefined && widths.some((value) => value !== undefined);
  const shownInk = color ?? defaultInk;
  useLayoutEffect(() => {
    const input = colorInput.current;
    if (input)
      input.value = shownInk.startsWith('#')
        ? shownInk
        : themeValue(getComputedStyle(input), shownInk);
  }, [shownInk, theme]);

  function apply(patch: Appearance, lineRole?: LayerRole) {
    if (!allowed) return;
    if (!selected.length) {
      const appearance = { ...initial.appearance, ...patch };
      if (lineRole && lineRole !== initial.lineRole) delete appearance.color;
      change({ appearance, lineRole: lineRole ?? initial.lineRole });
      return;
    }
    try {
      commit(setCadAppearance(doc, selected, patch, role, lineRole), '更改绘图样式');
    } catch (error) {
      report(formatGeometryError(error, '无法应用样式'));
    }
  }

  return (
    <div
      className="cad-style-fields"
      role="group"
      aria-label={selected.length ? '所选对象的样式' : '新图形的默认样式'}
    >
      <LineStyleFields
        entities={entities}
        defaults={initial}
        lineRoles={lineRoles}
        disabled={!allowed}
        change={apply}
        focusCanvas={focusCanvas}
      />
      <TopbarSelect
        className="cad-width-select"
        aria-label="绘图线宽"
        title="线宽（mm）"
        disabled={!allowed}
        value={width ?? (mixedWidth ? 'mixed' : '')}
        onChange={(event) => {
          apply({ widthMm: Number(event.currentTarget.value) });
          focusCanvas();
        }}
      >
        {width === undefined && (
          <option value={mixedWidth ? 'mixed' : ''} disabled>
            {mixedWidth ? '线宽混合' : '默认线宽'}
          </option>
        )}
        {[...new Set([0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, ...(width ? [width] : [])])]
          .sort((a, b) => a - b)
          .map((n) => (
            <option key={n} value={n}>
              {n} mm
            </option>
          ))}
      </TopbarSelect>
      <label title={color === undefined ? '所选颜色混合' : '绘图颜色'}>
        {color === undefined && <span>混合</span>}
        <input
          type="color"
          aria-label="绘图颜色"
          disabled={!allowed}
          ref={colorInput}
          onChange={(event) => apply({ color: event.target.value })}
        />
      </label>
      <button
        type="button"
        className="cad-theme-ink"
        aria-label="默认（随主题）"
        title="默认（随主题）"
        disabled={!allowed}
        onClick={() => {
          apply({ color: undefined });
          focusCanvas();
        }}
      >
        随主题
      </button>
    </div>
  );
}
