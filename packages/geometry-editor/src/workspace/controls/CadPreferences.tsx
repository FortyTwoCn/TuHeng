import {
  editable,
  formatGeometryError,
  setCadAppearance,
  type ObjectSnapType,
} from '@tuheng/geometry-core';
import type { GeometryDocument, GeometryEntity } from '@tuheng/contracts';
import { useLayoutEffect, useRef } from 'react';
import { themeValue, type EditorTheme } from '../theme';
import { TopbarSelect } from './TopbarSelect';

export const objectSnaps: { id: ObjectSnapType; name: string }[] = [
  { id: 'endpoint', name: '端点' },
  { id: 'midpoint', name: '中点' },
  { id: 'center', name: '圆心' },
  { id: 'intersection', name: '交点' },
  { id: 'perpendicular', name: '垂足' },
  { id: 'tangent', name: '切点' },
  { id: 'quadrant', name: '象限点' },
  { id: 'nearest', name: '就近点' },
];
export function ObjectSnapChoices({
  selected,
  change,
}: {
  selected: readonly ObjectSnapType[];
  change: (types: ObjectSnapType[]) => void;
}) {
  return (
    <div className="cad-snap-choices" role="group" aria-label="对象捕捉类型">
      {objectSnaps.map(({ id, name }, index) => (
        <label key={id}>
          <input
            type="checkbox"
            data-initial-focus={index === 0 ? true : undefined}
            checked={selected.includes(id)}
            onChange={(e) =>
              change(e.target.checked ? [...selected, id] : selected.filter((v) => v !== id))
            }
          />
          {name}
        </label>
      ))}
    </div>
  );
}
export type Appearance = NonNullable<GeometryEntity['appearance']>;
export type DrawingDefaults = {
  appearance: Appearance;
  colorSource: 'theme' | 'preset' | 'custom';
};
export const patternNames = {
  SOLID: '实线',
  DASHED: '虚线',
  CENTER: '点划线',
  PHANTOM: '双点划线',
  GUIDE: '辅助线',
} satisfies Record<NonNullable<Appearance['pattern']>, string>;

type Pattern = NonNullable<Appearance['pattern']>;
const presetInk: Partial<Record<Pattern, string>> = {
  CENTER: 'stroke-center',
  PHANTOM: 'stroke-phantom',
  GUIDE: 'stroke-guide',
};

const defaultInk = (style: GeometryEntity['lineStyle']) =>
  style.startsWith('PROBLEM') ? 'stem' : style === 'CONSTRUCTION' ? 'axis' : 'ink';

const strokePatterns: readonly Pattern[] = ['SOLID', 'DASHED', 'CENTER', 'PHANTOM', 'GUIDE'];
export function styleNewGeometry(
  base: GeometryDocument,
  next: GeometryDocument,
  appearance: Appearance,
) {
  if (!Object.keys(appearance).length) return next;
  const existing = new Set(base.entities.map((e) => e.id));
  return {
    ...next,
    entities: next.entities.map((e) =>
      existing.has(e.id) || e.appearance ? e : { ...e, appearance },
    ),
  };
}

export function DrawingAppearance({
  theme,
  initial,
  doc,
  selected,
  role,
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
  const resolve = (entity: GeometryEntity, key: keyof Appearance) =>
    entity.appearance?.[key] ??
    (key === 'color'
      ? defaultInk(entity.lineStyle)
      : key === 'pattern'
        ? entity.lineStyle.includes('HIDDEN') || entity.lineStyle.includes('CONSTRUCTION')
          ? 'DASHED'
          : 'SOLID'
        : undefined);
  function value(key: keyof Appearance) {
    if (!entities.length) return String(initial.appearance[key] ?? '');
    const first = resolve(entities[0], key);
    return entities.every((e) => resolve(e, key) === first) ? String(first ?? '') : 'mixed';
  }
  function applySelected(patch: Parameters<typeof setCadAppearance>[2]) {
    try {
      commit(setCadAppearance(doc, selected, patch, role), '更改绘图样式');
    } catch (error) {
      report(formatGeometryError(error, '无法应用样式'));
    }
  }
  function apply(patch: Appearance, colorSource = initial.colorSource) {
    if (!allowed) return;
    if (!selected.length) {
      change({ appearance: { ...initial.appearance, ...patch }, colorSource });
      return;
    }
    applySelected(patch);
  }
  function applyPattern(pattern: Pattern) {
    if (!allowed) return;
    const style = colorInput.current ? getComputedStyle(colorInput.current) : undefined;
    const colorFor = (value: Pattern) => {
      const name = presetInk[value];
      return style && name ? themeValue(style, name) || undefined : undefined;
    };
    const color = colorFor(pattern);
    const widthMm = pattern === 'SOLID' ? 0.5 : 0.25;
    if (selected.length) {
      applySelected((entity) => {
        const previous = entity.appearance;
        const automatic = previous?.pattern && colorFor(previous.pattern);
        const custom = previous?.color && previous.color !== automatic;
        return { pattern, widthMm, color: custom ? previous.color : color };
      });
    } else if (initial.colorSource === 'custom') {
      apply({ pattern, widthMm });
    } else {
      apply({ pattern, widthMm, color }, color ? 'preset' : 'theme');
    }
  }
  const color = value('color'),
    width = value('widthMm'),
    pattern = value('pattern');
  const shownInk =
    color && color !== 'mixed'
      ? color
      : defaultInk(role === 'teacher' ? 'PROBLEM_VISIBLE' : 'ANSWER_VISIBLE');
  // 原生颜色选择器需要实际 RGB，SVG 和画布使用同一组 CSS 色值。
  useLayoutEffect(() => {
    const input = colorInput.current;
    if (input)
      input.value = shownInk.startsWith('#')
        ? shownInk
        : themeValue(getComputedStyle(input), shownInk);
  }, [shownInk, theme]);
  return (
    <div
      className="cad-style-fields"
      role="group"
      aria-label={selected.length ? '所选对象的样式' : '新图形的默认样式'}
    >
      <label title={color === 'mixed' ? '所选颜色混合' : '绘图颜色'}>
        颜色
        {color === 'mixed' && <span>混合</span>}
        <input
          type="color"
          aria-label="绘图颜色"
          disabled={!allowed}
          ref={colorInput}
          onChange={(e) => apply({ color: e.target.value }, 'custom')}
        />
      </label>
      <button
        type="button"
        className="cad-theme-ink"
        aria-label="默认（随主题）"
        title="默认（随主题）"
        disabled={!allowed}
        onClick={() => {
          apply({ color: undefined }, 'theme');
          focusCanvas();
        }}
      >
        随主题
      </button>
      <TopbarSelect
        className="cad-pattern-select"
        aria-label="绘图线型"
        title="绘图线型"
        disabled={!allowed}
        value={pattern || 'SOLID'}
        onChange={(e) => {
          const next = strokePatterns.find((id) => id === e.currentTarget.value);
          if (next) applyPattern(next);
          e.currentTarget.blur();
          focusCanvas();
        }}
      >
        {pattern === 'mixed' && (
          <option value="mixed" disabled>
            线型混合
          </option>
        )}
        {Object.entries(patternNames).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </TopbarSelect>
      <TopbarSelect
        className="cad-width-select"
        aria-label="绘图线宽"
        title="线宽（mm）"
        disabled={!allowed}
        value={width}
        onChange={(e) => {
          apply({ widthMm: Number(e.currentTarget.value) });
          e.currentTarget.blur();
          focusCanvas();
        }}
      >
        {width === 'mixed' && (
          <option value="mixed" disabled>
            线宽混合
          </option>
        )}
        {!width && (
          <option value="" disabled>
            默认线宽
          </option>
        )}
        {[
          ...new Set([
            0.13,
            0.18,
            0.25,
            0.35,
            0.5,
            0.7,
            1,
            ...(Number(width) > 0 ? [Number(width)] : []),
          ]),
        ]
          .sort((a, b) => a - b)
          .map((n) => (
            <option key={n} value={n}>
              {n === 0.25 ? '细线 · ' : n === 0.5 ? '粗线 · ' : ''}
              {n} mm
            </option>
          ))}
      </TopbarSelect>
    </div>
  );
}
