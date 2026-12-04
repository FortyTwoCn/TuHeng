import { z } from 'zod';
import {
  AnimatedExplanation,
  assertUnchangedProblem,
  ConstructionAnimationDocument,
  DrawingFields,
  GeometryDocument,
  QuestionExplanation,
  checkConstructionAnimationReferences,
  isSubmissionGeometry,
  validateDrawingFields,
  type QuestionAICommand,
} from '@tuheng/contracts';
import {
  createDocument,
  deriveDefaultConstructionAnimation,
  formatGeometryError,
  initialAnswerDocument,
  retainConstructionAnimationReferences,
} from '@tuheng/geometry-core';

const row = z.record(z.string(), z.unknown());
type Reconstruction = Extract<QuestionAICommand, { action: 'photo-geometry' }>;
function buildDrawing(
  raw: unknown,
  editorType: GeometryDocument['editorType'],
  stem?: GeometryDocument,
) {
  const input = row.parse(raw);
  const defaults = stem ?? createDocument(editorType);
  const entities = z
    .array(row)
    .min(stem ? 0 : 1)
    .max(2000)
    .parse(input.entities);
  const references = new Map(stem?.entities.map((e) => [e.id, e]));
  const suppliedLayers = z
    .array(z.object({ role: z.string() }).passthrough())
    .max(defaults.layers.length)
    .parse(input.layers ?? []);
  const layerRows = suppliedLayers.map((l) => ({
    ...defaults.layers.find((d) => d.role === l.role),
    ...l,
  }));
  const layerRoles = new Set(layerRows.map((l) => l.role));
  if (
    layerRoles.size !== layerRows.length ||
    layerRows.some((l) => !defaults.layers.some((d) => d.role === l.role))
  )
    throw new Error('INVALID_LAYER_ROLE');
  const layers = GeometryDocument.shape.layers.parse(
    layerRows.length === defaults.layers.length
      ? layerRows
      : defaults.layers.map((d) => layerRows.find((l) => l.role === d.role) ?? d),
  );
  const suppliedViews = z
    .array(row)
    .max(27)
    .parse(input.views ?? []);
  const views = defaults.views.map((v, index) => {
    const override =
      suppliedViews.find((w) => w.id === v.id) ??
      suppliedViews.find((w, i) => i === index && !defaults.views.some((d) => d.id === w.id));
    return { ...v, ...override };
  });
  views.push(
    ...GeometryDocument.shape.views.element
      .array()
      .parse(suppliedViews.slice(defaults.views.length)),
  );

  const role = (r: 'ANSWER' | 'PROBLEM') => layers.find((l) => l.role === r)?.id;
  const seen = new Set(entities.map((e) => e.id));
  // Continuing answers may return just the added entities. Preserve all original IDs and coordinates.
  const originals = stem?.entities.filter((e) => !seen.has(e.id)) ?? [];
  const normalized = entities.map((e) => {
    const original = typeof e.id === 'string' ? references.get(e.id) : undefined;
    return {
      ...e,
      id: e.id ?? crypto.randomUUID(),
      viewId: e.viewId ?? original?.viewId ?? views[0].id,
      layerId: e.layerId ?? original?.layerId ?? role(stem ? 'ANSWER' : 'PROBLEM'),
      lineStyle:
        e.lineStyle ?? original?.lineStyle ?? (stem ? 'ANSWER_VISIBLE' : 'PROBLEM_VISIBLE'),
    };
  });
  return GeometryDocument.parse({
    ...defaults,
    ...input,
    views,
    layers,
    entities: [...originals, ...normalized],
  });
}
export function normalizePhotoGeometry(raw: unknown, cmd: Reconstruction) {
  const response = z
    .strictObject({ geometryDocument: row, answerGeometryDocument: z.unknown().nullish() })
    .parse(raw);
  const geometryDocument = buildDrawing(response.geometryDocument, cmd.editorType);
  if (geometryDocument.editorType !== cmd.editorType) throw new Error('EDITOR_MISMATCH');
  const drawingFields = DrawingFields.superRefine(validateDrawingFields);
  const partial = drawingFields.parse({
    geometryDocument,
    answerGeometryDocument: null,
    continueOnProblem: cmd.continueOnProblem,
    studentEditorType: cmd.studentEditorType ?? null,
  });
  const warnings: string[] = [];
  if (response.answerGeometryDocument == null) return { ...partial, warnings };
  const base = initialAnswerDocument(
    geometryDocument,
    cmd.continueOnProblem,
    cmd.studentEditorType,
  )!;
  try {
    const answerGeometryDocument = buildDrawing(
      response.answerGeometryDocument,
      base.editorType,
      base,
    );
    if (!answerGeometryDocument.entities.some(isSubmissionGeometry)) {
      if (cmd.continueOnProblem) assertUnchangedProblem(geometryDocument, answerGeometryDocument);
      else if (
        answerGeometryDocument.editorType !== base.editorType ||
        answerGeometryDocument.entities.length
      )
        throw Error('独立作图必须使用选定的编辑器和作答图层。');
      return { ...partial, warnings };
    }
    return { ...drawingFields.parse({ ...partial, answerGeometryDocument }), warnings };
  } catch (error) {
    warnings.push(
      '题目图形已保留。重建的参考答案无法载入：' +
        formatGeometryError(error, '请核对图层、视图和图元引用。'),
    );
    return { ...partial, warnings };
  }
}

export function normalizeAnimatedExplanation(raw: unknown, doc: GeometryDocument) {
  const { constructionAnimation: proposed, ...fields } = row.parse(raw);
  const explanation = QuestionExplanation.omit({ constructionAnimation: true }).parse(fields);
  const parsed = ConstructionAnimationDocument.safeParse(proposed);
  let animation = parsed.success ? parsed.data : undefined;
  const warnings: string[] = [];
  if (animation) {
    const issues: string[] = [];
    checkConstructionAnimationReferences(animation, doc, (_, message) => issues.push(message));
    if (issues.length) {
      animation.editorType = doc.editorType;
      retainConstructionAnimationReferences({ ...doc, constructionAnimation: animation });
      warnings.push('已校正动画中的图元与视图引用');
    }
  }
  const answers = new Set(doc.entities.filter(isSubmissionGeometry).map((e) => e.id));
  if (!animation?.steps.some((s) => s.entityIds.some((id) => answers.has(id)))) {
    animation = deriveDefaultConstructionAnimation(doc);
    if (!animation.steps.some((s) => s.entityIds.some((id) => answers.has(id)))) {
      animation.steps.push({
        id: 'answer-points',
        order: animation.steps.length,
        title: '标出作答点',
        narration: '按图纸坐标标出各作答点。',
        kind: 'DRAW',
        entityIds: [...answers],
      });
    }
    warnings.push('已根据答案图中的实体重新编排播放步骤');
  }
  checkConstructionAnimationReferences(animation, doc, () => {
    throw new Error('INVALID_ANIMATION_REFERENCE');
  });
  return {
    explanation: AnimatedExplanation.parse({
      ...explanation,
      steps: explanation.steps.length ? explanation.steps : animation.steps.map((s) => s.narration),
      constructionAnimation: animation,
    }),
    warnings,
  };
}
