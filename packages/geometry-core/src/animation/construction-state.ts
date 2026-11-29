/* 每次按步序重新求值。擦除的图元保持擦除，加深时只保留正式轮廓和中心线。 */
import type {
  ConstructionAnimationDocument,
  GeometryDocument,
  GeometryEntity,
  ConstructionAnimationStep,
} from '@tuheng/contracts';

export type ConstructionVisualRole =
  | 'HIDDEN'
  | 'ACTIVE_CONSTRUCT'
  | 'ACTIVE_DRAW'
  | 'COMPLETED_DRAFT'
  | 'ERASING'
  | 'ERASED'
  | 'DEEPENED';

export type ConstructionVisual = {
  role: ConstructionVisualRole;
  order: number;
  isGuide?: boolean;
  isCenterline?: boolean;
  highlightRole?: ConstructionAnimationStep['highlightRole'];
};

export const isGuide = (entity: GeometryEntity) =>
  entity.lineStyle === 'CONSTRUCTION' ||
  entity.appearance?.pattern === 'GUIDE' ||
  entity.appearance?.pattern === 'PHANTOM';

export function evaluateConstructionAnimationState(
  doc: GeometryDocument,
  animation: ConstructionAnimationDocument,
  stepIndex: number,
) {
  const entities = new Map<string, ConstructionVisual>(
    doc.entities.map((entity) => [
      entity.id,
      {
        role: 'HIDDEN',
        order: -1,
        isGuide: isGuide(entity),
        isCenterline: entity.appearance?.pattern === 'CENTER',
      },
    ]),
  );
  const guides = new Map<
    string,
    NonNullable<ConstructionAnimationStep['temporaryGuides']>[number] & ConstructionVisual
  >();
  const focusPoints = new Map<
    string,
    NonNullable<ConstructionAnimationStep['focusPoints']>[number] & ConstructionVisual
  >();
  let deepened = false;
  for (const [index, step] of animation.steps.entries()) {
    const active = index === stepIndex;
    if (index <= stepIndex) {
      if (step.kind === 'DEEPEN') deepened = true;
      let constructOrder = 0;
      const apply = (
        id: string,
        role: ConstructionVisualRole,
        order: number,
        centerline = false,
      ) => {
        const visual = entities.get(id);
        if (!visual || visual.role === 'ERASED') return;
        visual.role = active ? role : 'COMPLETED_DRAFT';
        visual.order = order;
        if (centerline) visual.isCenterline = true;
        if (role === 'ACTIVE_DRAW' && step.highlightRole) visual.highlightRole = step.highlightRole;
      };
      const assisting = new Set(step.constructionEntityIds);
      for (const id of assisting) {
        apply(id, 'ACTIVE_CONSTRUCT', constructOrder++);
        const visual = entities.get(id);
        if (visual) visual.isGuide = true;
      }
      step.entityIds.forEach((id, order) => {
        if (assisting.has(id)) return;
        const construct = step.kind === 'CENTERLINE' || step.kind === 'CONSTRUCT';
        apply(
          id,
          construct ? 'ACTIVE_CONSTRUCT' : 'ACTIVE_DRAW',
          construct ? constructOrder++ : order,
          step.kind === 'CENTERLINE',
        );
      });
      step.eraseEntityIds?.forEach((id, order) => {
        const visual = entities.get(id);
        if (visual && visual.role !== 'ERASED')
          Object.assign(visual, { role: active ? 'ERASING' : 'ERASED', order });
      });
      step.temporaryGuides?.forEach((guide, order) =>
        guides.set(`${step.id}:${guide.id}`, {
          ...guide,
          isGuide: true,
          order: constructOrder + order,
          role: active ? 'ACTIVE_CONSTRUCT' : 'COMPLETED_DRAFT',
        }),
      );
      step.focusPoints?.forEach((focus, order) =>
        focusPoints.set(`${step.id}:${focus.id}`, {
          ...focus,
          order,
          role: active ? 'ACTIVE_DRAW' : 'COMPLETED_DRAFT',
        }),
      );
    } else {
      step.temporaryGuides?.forEach((guide) =>
        guides.set(`${step.id}:${guide.id}`, {
          ...guide,
          isGuide: true,
          order: -1,
          role: 'HIDDEN',
        }),
      );
      step.focusPoints?.forEach((focus) =>
        focusPoints.set(`${step.id}:${focus.id}`, { ...focus, order: -1, role: 'HIDDEN' }),
      );
    }
  }
  if (deepened) {
    doc.entities.forEach(({ id }, order) => {
      const visual = entities.get(id);
      if (!visual || visual.role === 'ERASED' || visual.role === 'ERASING') return;
      visual.role = visual.isGuide && !visual.isCenterline ? 'HIDDEN' : 'DEEPENED';
      if (visual.role === 'DEEPENED' && visual.order < 0) visual.order = order;
    });
    for (const visual of [...guides.values(), ...focusPoints.values()]) visual.role = 'HIDDEN';
  }
  return { entities, temporaryGuides: guides, focusPoints, deepened };
}
