import type { ObjectSnapType } from '@tuheng/geometry-core';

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
