import type { GeometryDocument } from './geometry';

/** Parsed documents share the same immutable problem objects in authoring and submission. */
export function assertUnchangedProblem(stem: GeometryDocument, answer: GeometryDocument) {
  for (const key of [
    'editorType',
    'layers',
    'projectionConfig',
    'coordinateSystem',
    'units',
    'sheet',
  ] as const) {
    if (JSON.stringify(answer[key]) !== JSON.stringify(stem[key]))
      throw new Error('GEOMETRY_STEM_CHANGED');
  }
  for (const key of ['views', 'auxiliarySystems'] as const) {
    const originals = stem[key],
      values = answer[key];
    for (const original of originals)
      if (JSON.stringify(values.find((v) => v.id === original.id)) !== JSON.stringify(original))
        throw new Error('GEOMETRY_STEM_CHANGED');
  }
  const extraAxes = answer.auxiliarySystems.filter(
    (a) => !stem.auxiliarySystems.some((b) => b.id === a.id),
  );
  if (
    extraAxes.some((a) => a.owner !== 'STUDENT' || a.locked) ||
    (extraAxes.length && !stem.sheet.allowAuxiliaryViews)
  )
    throw new Error('GEOMETRY_STEM_CHANGED');
  const extraViews = answer.views.filter((v) => !stem.views.some((w) => w.id === v.id));
  if (
    extraViews.length !== extraAxes.length ||
    extraViews.some((v) => !extraAxes.some((a) => a.newViewId === v.id))
  )
    throw new Error('GEOMETRY_STEM_CHANGED');
  const locked = stem.entities;
  for (const relation of stem.referenceRelations ?? [])
    if (
      JSON.stringify(answer.referenceRelations?.find((r) => r.id === relation.id)) !==
      JSON.stringify(relation)
    )
      throw new Error('GEOMETRY_STEM_CHANGED');
  for (const entity of locked) {
    if (JSON.stringify(answer.entities.find((e) => e.id === entity.id)) !== JSON.stringify(entity))
      throw new Error('GEOMETRY_STEM_CHANGED');
  }
  const ids = new Set(locked.map((e) => e.id));
  if (
    answer.referenceRelations?.some(
      (r) => ids.has(r.targetId) && !stem.referenceRelations?.some((p) => p.id === r.id),
    )
  )
    throw new Error('GEOMETRY_STEM_CHANGED');
  const answerLayer = answer.layers.find((l) => l.role === 'ANSWER')!.id;
  if (answer.entities.some((e) => !ids.has(e.id) && e.layerId !== answerLayer))
    throw new Error('GEOMETRY_STEM_CHANGED');
  for (const key of ['constraints', 'projectionGroups'] as const)
    for (const relation of stem[key]) {
      if (
        JSON.stringify(answer[key].find((r) => r.id === relation.id)) !== JSON.stringify(relation)
      )
        throw new Error('GEOMETRY_STEM_CHANGED');
    }
}
