/* 从正式图元推导默认讲解步骤。临时投影辅助只存在于展示动画。 */
import {
  CONSTRUCTION_ANIMATION_VERSION,
  ConstructionAnimationDocument,
  type ConstructionAnimationStep,
  type GeometryDocument,
} from '@tuheng/contracts';
import { localToSheet, orthographic } from '../sheet';
import { isGuide } from './construction-state';

export function deriveDefaultConstructionAnimation(
  doc: GeometryDocument,
): ConstructionAnimationDocument {
  const phases = [
    { id: 'datum', order: 0, title: '中心线与定位线' },
    { id: 'outline', order: 1, title: '主要形体轮廓' },
    { id: 'details', order: 2, title: '不可见轮廓与标注' },
    { id: 'finish', order: 3, title: '检查与加深' },
  ];
  const groups = new Map<string, string[]>();
  for (const entity of doc.entities) {
    if (entity.kind === 'point' && !entity.labelVisible) continue;
    const group =
      entity.appearance?.pattern === 'CENTER'
        ? 'center'
        : isGuide(entity)
          ? 'guides'
          : ['dimension', 'hatch', 'text', 'engineeringAnnotation', 'symbol'].includes(entity.kind)
            ? 'annotations'
            : entity.lineStyle.endsWith('_HIDDEN')
              ? 'hidden'
              : entity.lineStyle.startsWith('PROBLEM_')
                ? 'stem'
                : 'visible';
    const ids = groups.get(group) ?? [];
    ids.push(entity.id);
    groups.set(group, ids);
  }
  const { datum, projection } = derivedGuides(doc);
  const steps: ConstructionAnimationStep[] = [];
  const add = (
    id: string,
    phaseId: string,
    kind: ConstructionAnimationStep['kind'],
    title: string,
    narration: string,
    temporaryGuides?: ConstructionAnimationStep['temporaryGuides'],
  ) => {
    const entityIds = groups.get(id) ?? [];
    if (entityIds.length || temporaryGuides?.length || kind === 'DEEPEN')
      steps.push({
        id,
        order: steps.length,
        phaseId,
        title,
        narration,
        kind,
        entityIds,
        temporaryGuides,
      });
  };
  add(
    'center',
    'datum',
    'CENTERLINE',
    '确定中心与基准',
    '先确定对称轴、孔中心和各视图的定位基准。',
    datum,
  );
  add(
    'stem',
    'datum',
    'DRAW',
    '核对已知轮廓',
    '辨认题干给出的轮廓，以它们为依据确定待补对象的位置。',
  );
  add(
    'guides',
    'outline',
    'CONSTRUCT',
    '作投影与对正辅助线',
    '按长对正、高平齐、宽相等传递位置。需要时通过 45° 辅助线传递深度。',
    projection,
  );
  add(
    'visible',
    'outline',
    'DRAW',
    '描画可见轮廓',
    '按笔顺连出可见棱边及曲线。核对各视图中的对应位置。',
  );
  add('hidden', 'details', 'DRAW', '补画不可见轮廓', '检查被遮挡的边和孔壁，确定虚线的起止位置。');
  add('annotations', 'details', 'DRAW', '补齐剖面与标注', '检查剖面线方向、尺寸位置和文字标注。');
  add(
    'deepen',
    'finish',
    'DEEPEN',
    '检查线型并加深',
    '检查投影对应和闭合关系，去除多余辅助线。按可见、不可见和中心线的规定线型整理成图。',
  );
  const used = new Set(steps.map(({ phaseId }) => phaseId));
  return {
    schemaVersion: CONSTRUCTION_ANIMATION_VERSION,
    editorType: doc.editorType,
    title: doc.metadata.title.trim().slice(0, 105) || '分步作图',
    description: '根据图纸中已有的线型与对象自动编排。',
    phases: phases.filter(({ id }) => used.has(id)).map((phase, order) => ({ ...phase, order })),
    steps,
  };
}

function derivedGuides(doc: GeometryDocument) {
  type Guide = NonNullable<ConstructionAnimationStep['temporaryGuides']>[number];
  const datum: Guide[] = [],
    projection: Guide[] = [];
  if (!orthographic(doc)) return { datum, projection };
  const front = doc.views.find((view) => view.mapping.join() === 'x,z');
  const plan = doc.views.find((view) => view.mapping.join() === 'x,y');
  if (!front || !plan) return { datum, projection };
  const nodes = (view: typeof front) =>
    doc.entities.flatMap((entity) =>
      entity.kind === 'point' &&
      entity.viewId === view.id &&
      entity.scope !== 'SHEET' &&
      !isGuide(entity)
        ? [localToSheet(doc, view.id, entity.position)]
        : [],
    );
  const upright = nodes(front),
    flat = nodes(plan);
  const inRange = (p: { x: number; y: number }) => Math.abs(p.x) <= 10000 && Math.abs(p.y) <= 10000;
  if (upright.length && flat.length) {
    const allX = [...upright, ...flat].map(({ x }) => x);
    const left = Math.max(-10000, Math.min(...allX) - 5),
      right = Math.min(10000, Math.max(...allX) + 5);
    if (right - left > 1e-6)
      datum.push({
        id: 'reference-x',
        kind: 'ALIGNMENT',
        from: { x: left, y: 0 },
        to: { x: right, y: 0 },
        label: 'X 基准',
      });
    const byHorizontal = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      a.x - b.x || Math.abs(b.y) - Math.abs(a.y);
    const upper = upright.sort(byHorizontal),
      lower = flat.sort(byHorizontal);
    const matches: Guide[] = [];
    let j = 0;
    for (const from of upper) {
      while (j < lower.length && lower[j].x < from.x - doc.settings.tolerance) j++;
      const to = lower[j];
      if (
        !to ||
        Math.abs(from.x - to.x) > doc.settings.tolerance ||
        Math.abs(from.y - to.y) <= 1e-6 ||
        !inRange(from) ||
        !inRange(to) ||
        Math.abs((matches.at(-1)?.from.x ?? Infinity) - from.x) <= doc.settings.tolerance
      )
        continue;
      matches.push({
        id: `x-project-${matches.length}`,
        viewId: plan.id,
        kind: 'PROJECTION',
        from,
        to,
      });
    }
    if (matches.length > 1) projection.push(matches[0], matches.at(-1)!);
    else projection.push(...matches);
  }
  return { datum, projection };
}
