import { LayerRole, lineStyleRole, type GeometryEntity } from '@tuheng/contracts';
import { linePattern, type DrawingAppearance, type StrokePattern } from '@tuheng/geometry-core';
import { TopbarSelect } from './TopbarSelect';

export const lineRoleNames: Record<LayerRole, string> = {
  PROBLEM: '题目线',
  ANSWER: '作答线',
  AI_CORRECTION: 'AI 纠错线',
};

export const patternNames: Record<StrokePattern, string> = {
  SOLID: '实线',
  DASHED: '虚线',
  CENTER: '点画线',
  PHANTOM: '双点画线',
  GUIDE: '旧导引线',
};

const presets = [
  { value: 'SOLID', name: '粗实线', pattern: 'SOLID', widthMm: 0.5 },
  { value: 'THIN_SOLID', name: '细实线', pattern: 'SOLID', widthMm: 0.25 },
  { value: 'DASHED', name: patternNames.DASHED, pattern: 'DASHED', widthMm: 0.25 },
  { value: 'CENTER', name: patternNames.CENTER, pattern: 'CENTER', widthMm: 0.25 },
  { value: 'PHANTOM', name: patternNames.PHANTOM, pattern: 'PHANTOM', widthMm: 0.25 },
] as const;

export type DrawingDefaults = { lineRole: LayerRole; appearance: DrawingAppearance };

type StyleSource = Pick<GeometryEntity, 'lineStyle' | 'appearance'>;
export function strokePreset(appearance: DrawingAppearance) {
  const { pattern = 'SOLID', widthMm } = appearance;
  return pattern === 'SOLID' && widthMm !== undefined && widthMm <= 0.35 ? 'THIN_SOLID' : pattern;
}

export function lineStyleDescription(entity: StyleSource) {
  const role = lineStyleRole(entity.lineStyle);
  const pattern = linePattern(entity);
  const value = strokePreset({ ...entity.appearance, pattern });
  return [
    role ? lineRoleNames[role] : '旧辅助线',
    presets.find((preset) => preset.value === value)?.name ?? patternNames[pattern],
  ].join(' · ');
}

export function commonValue<T>(values: T[], fallback: T) {
  if (!values.length) return fallback;
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}

export function LineStyleFields({
  entities,
  defaults,
  lineRoles,
  disabled,
  change,
  focusCanvas,
}: {
  entities: StyleSource[];
  defaults?: DrawingDefaults;
  lineRoles: readonly LayerRole[];
  disabled: boolean;
  change: (patch: DrawingAppearance, lineRole?: LayerRole) => void;
  focusCanvas?: () => void;
}) {
  const role = commonValue(
    entities.map((e) => lineStyleRole(e.lineStyle) ?? 'legacy'),
    defaults?.lineRole,
  );
  const pattern = commonValue(
    entities.map((e) => strokePreset({ ...e.appearance, pattern: linePattern(e) })),
    defaults && strokePreset(defaults.appearance),
  );
  return (
    <>
      <TopbarSelect
        className="cad-line-role-select"
        aria-label="业务线"
        title="业务线"
        value={role ?? ''}
        disabled={disabled || lineRoles.length === 1}
        onChange={(event) => {
          const next = LayerRole.safeParse(event.currentTarget.value);
          if (next.success && lineRoles.includes(next.data)) change({}, next.data);
          focusCanvas?.();
        }}
      >
        {!role && (
          <option value="" disabled>
            业务线混合
          </option>
        )}
        {role === 'legacy' && (
          <option value={role} disabled>
            旧辅助线
          </option>
        )}
        {role && role !== 'legacy' && !lineRoles.includes(role) && (
          <option value={role} disabled>
            {lineRoleNames[role]}
          </option>
        )}
        {lineRoles.map((id) => (
          <option key={id} value={id}>
            {lineRoleNames[id]}
          </option>
        ))}
      </TopbarSelect>
      <TopbarSelect
        className="cad-pattern-select"
        aria-label={defaults ? '绘图线型' : '通用线型'}
        title="通用 CAD 线型"
        value={pattern ?? 'mixed'}
        disabled={disabled}
        onChange={(event) => {
          const next = presets.find(({ value }) => value === event.currentTarget.value);
          if (next) change({ pattern: next.pattern, widthMm: next.widthMm });
          focusCanvas?.();
        }}
      >
        {!pattern && (
          <option value="mixed" disabled>
            线型混合
          </option>
        )}
        {pattern === 'GUIDE' && (
          <option value={pattern} disabled>
            {patternNames.GUIDE}
          </option>
        )}
        {presets.map(({ value, name }) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </TopbarSelect>
    </>
  );
}
