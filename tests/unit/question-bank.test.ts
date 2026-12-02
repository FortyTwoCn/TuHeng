import { describe, it, expect } from 'vitest';
import {
  AITaskKey,
  QuestionInput,
  QuestionDraftInput,
  sanitizeQuestionSvg,
  questionAITask,
} from '@tuheng/contracts';
import {
  AITaskRegistry,
  aiRouteDiagnostic,
  compareObjectiveAnswer,
  validateAnswerGeometry,
  validateObjectiveAnswer,
} from '@tuheng/domain';
import {
  choice,
  fill,
  drawingPair,
  objectiveVersion,
  questionFields,
} from '../question-bank-fixture';

describe('题库契约与教师确认', () => {
  it('preserves legacy drawing input and accepts validated choice and fill payloads', () => {
    expect(QuestionInput.parse(questionFields())).toMatchObject({
      type: 'OTHER',
      questionFormat: 'DRAWING',
      visibility: 'PRIVATE',
      continueOnProblem: true,
    });
    for (const [questionFormat, objectivePayload] of [
      ['CHOICE', choice],
      ['FILL_BLANK', fill],
    ]) {
      expect(
        QuestionInput.safeParse(questionFields({ questionFormat, objectivePayload })).success,
      ).toBe(true);
      expect(QuestionInput.safeParse(questionFields({ questionFormat })).success).toBe(false);
    }
    for (const payload of [
      fill,
      { ...choice, correctKeys: ['C'] },
      { ...choice, correctKeys: ['A', 'B'] },
      { ...choice, options: [choice.options[0], choice.options[0]] },
    ])
      expect(
        QuestionInput.safeParse(
          questionFields({ questionFormat: 'CHOICE', objectivePayload: payload }),
        ).success,
      ).toBe(false);
    for (const blanks of [
      [{ id: 'a', acceptedAnswers: [' '] }],
      [],
      [fill.blanks[0], fill.blanks[0]],
    ])
      expect(
        QuestionInput.safeParse(
          questionFields({ questionFormat: 'FILL_BLANK', objectivePayload: { blanks } }),
        ).success,
      ).toBe(false);
    const unconfirmed = questionFields({ confirmed: false });
    expect(QuestionDraftInput.safeParse(unconfirmed).success).toBe(true);
    expect(QuestionInput.safeParse(unconfirmed).success).toBe(false);
    expect(
      QuestionInput.safeParse({
        ...questionFields(),
        reference: { ...questionFields().reference, verified: false },
      }).success,
    ).toBe(false);
  });
  it('enforces editor, frozen entities and answer layer across both CAD modes', () => {
    const same = drawingPair(),
      separate = drawingPair(true);
    for (const pair of [same, separate]) {
      expect(QuestionInput.safeParse(questionFields(pair)).success).toBe(true);
      expect(validateAnswerGeometry(pair, pair.answerGeometryDocument)?.editorType).toBe(
        pair.answerGeometryDocument.editorType,
      );
    }
    const empty = { ...separate.answerGeometryDocument, entities: [] };
    expect(validateAnswerGeometry(separate, empty, true)?.entities).toEqual([]);
    expect(() => validateAnswerGeometry(separate, empty)).toThrow(
      'INDEPENDENT_ANSWER_LAYER_REQUIRED',
    );
    const changed = structuredClone(same.answerGeometryDocument);
    const p = changed.entities.find((e) => e.kind === 'point')!;
    p.position.x += 2;
    expect(
      QuestionInput.safeParse(questionFields({ ...same, answerGeometryDocument: changed })).success,
    ).toBe(false);
    expect(() => validateAnswerGeometry(same, changed)).toThrow('GEOMETRY_STEM_CHANGED');
    expect(() => validateAnswerGeometry(separate, same.answerGeometryDocument)).toThrow(
      'ANSWER_EDITOR_MISMATCH',
    );
    expect(() =>
      validateAnswerGeometry(
        { ...separate, studentEditorType: 'THREE_VIEW' },
        same.geometryDocument,
      ),
    ).toThrow('INDEPENDENT_ANSWER_LAYER_REQUIRED');
    for (const bad of [
      { ...separate, studentEditorType: null },
      { ...same, geometryDocument: same.answerGeometryDocument },
      { ...same, answerGeometryDocument: separate.answerGeometryDocument },
    ])
      expect(QuestionInput.safeParse(questionFields(bad)).success).toBe(false);
  });
});
it('rebuilds an SVG from permitted XML and removes unsafe subtrees, events, and remote paint', () => {
  const dirty =
    '<svg viewBox="0 0 100 50" onload="unused"><script>untrusted</script><foreignObject><text>removed</text></foreignObject><image href="data:text/html,unused"/><iframe/><use href="https://example.invalid/icon"/><path d="M0 0L2 3" fill="javascript:unused" style="stroke:#abc;fill:url(https://example.invalid/p)"/><text>A &amp; B</text></svg>';
  const clean = sanitizeQuestionSvg(dirty);
  expect(clean.svg).not.toMatch(
    /script|foreignObject|onload|javascript:|data:text|iframe|<use|https:|<image|removed/i,
  );
  expect(clean.svg).toContain('stroke="#abc"');
  expect(clean.svg).toContain('A &amp; B');
  expect(clean.warnings.length).toBeGreaterThan(0);
  expect(sanitizeQuestionSvg(clean.svg).svg).toBe(clean.svg);
  expect(
    QuestionInput.parse(
      questionFields({ questionFormat: 'CHOICE', objectivePayload: choice, stemSvg: dirty }),
    ).stemSvg,
  ).toBe(clean.svg);
  for (const xml of [
    '<svg/>',
    '<svg viewBox="0 0 -1 4"/>',
    '<!DOCTYPE svg><svg viewBox="0 0 1 2"/>',
    '<svg viewBox="0 0 1 2"><g></svg>',
    '线'.repeat(100000),
  ])
    expect(() => sanitizeQuestionSvg(xml)).toThrow();
});
it('routes seven independent task contracts and requires images on all three photo tasks', () => {
  expect(Object.keys(AITaskRegistry).sort()).toEqual([...AITaskKey.options].sort());
  expect(new Set(Object.values(questionAITask)).size).toBe(5);
  const provider = {
    enabled: true,
    archived: false,
    credentialConfigured: true,
    config: { baseUrl: 'https://test.invalid', protocol: 'OPENAI_CHAT_COMPLETIONS' },
  };
  const model = {
    enabled: true,
    archived: false,
    config: { model: 'text', outputModes: ['prompt_json'], images: false },
  };
  for (const [key, task] of Object.entries(AITaskRegistry)) {
    const visual = [
      'question.analyze',
      'question.image_to_svg',
      'question.extract_geometry',
    ].includes(key);
    expect(task.requiresImages).toBe(visual);
    expect(
      aiRouteDiagnostic(
        provider,
        model,
        { enabled: true, parameters: { outputMode: 'prompt_json' } },
        task.requiresImages,
      ),
    ).toBe(visual ? 'AI_CAPABILITY_MISMATCH' : null);
  }
});
it('compares exact selected sets and per-blank aliases, case, and inclusive decimal tolerance', () => {
  const q = objectiveVersion(fill);
  expect(compareObjectiveAnswer(q, { width: '0.4', view: 'top', axis: 'X' }).fraction).toBe(1);
  const result = compareObjectiveAnswer(q, {
    width: '0.40000000000000000001',
    view: 'h',
    axis: 'x',
  });
  expect(result.details.map((d) => d.correct)).toEqual([false, true, false]);
  expect(validateObjectiveAnswer(q, { width: '' }, true)).toEqual({ width: '' });
  expect(() => validateObjectiveAnswer(q, { width: ' ' }, false)).toThrow();
  expect(compareObjectiveAnswer(q, { view: 'top' }).details.map((b) => b.correct)).toEqual([
    false,
    true,
    false,
  ]);
  const m = objectiveVersion({ ...choice, mode: 'MULTIPLE', correctKeys: ['A', 'B'] });
  expect(compareObjectiveAnswer(m, ['B', 'A']).fraction).toBe(1);
  expect(compareObjectiveAnswer(m, ['A']).fraction).toBe(0);
  expect(() => compareObjectiveAnswer(m, ['A', 'A'])).toThrow();
  expect(() => compareObjectiveAnswer(m, ['unknown'])).toThrow();
});
