import { ChoicePayload, FillBlankPayload, GradingResult, ObjectiveAnswer } from '@tuheng/contracts';
import type { DataPort, Entities } from './entities';
import { ensure } from './policy';

type Question = Entities['questionVersion'];
export function validateObjectiveAnswer(q: Question, input: unknown, draft: boolean) {
  if (input == null && draft) return null;
  if (q.questionFormat === 'DRAWING') {
    ensure(input == null, 'OBJECTIVE_QUESTION_REQUIRED');
    return null;
  }
  const answer = ObjectiveAnswer.parse(input);
  if (q.questionFormat === 'CHOICE') {
    const p = ChoicePayload.parse(q.objectivePayload);
    ensure(
      Array.isArray(answer) &&
        (draft || answer.length > 0) &&
        (p.mode === 'MULTIPLE' || answer.length <= 1) &&
        answer.every((k) => p.options.some((o) => o.key === k)),
      'INVALID_CHOICE_ANSWER',
    );
  } else {
    const { blanks } = FillBlankPayload.parse(q.objectivePayload);
    ensure(
      !Array.isArray(answer) &&
        Object.keys(answer).every((k) => blanks.some((b) => b.id === k)) &&
        (draft || Object.values(answer).some((text) => text.trim())),
      'INVALID_BLANK_ANSWER',
    );
  }
  return answer;
}

// Scale decimal strings to integers so the inclusive tolerance also works at decimal boundaries.
function decimal(s: string) {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
  if (!match || !(match[2] || match[3])) return null;
  const scale = (match[3]?.length ?? 0) - Number(match[4] ?? 0);
  if (Math.abs(scale) > 2100) return null;
  return { value: BigInt(match[1] + match[2] + (match[3] ?? '')), scale };
}
function withinTolerance(a: string, b: string, tolerance: number) {
  const x = decimal(a),
    y = decimal(b),
    t = decimal(String(tolerance));
  if (!x || !y || !t) return false;
  const scale = Math.max(x.scale, y.scale, t.scale);
  const scaled = (d: typeof x) => d.value * 10n ** BigInt(scale - d.scale);
  const delta = scaled(x) - scaled(y);
  return (delta < 0n ? -delta : delta) <= scaled(t);
}
export function compareObjectiveAnswer(q: Question, input: unknown) {
  const answer = validateObjectiveAnswer(q, input, false);
  if (q.questionFormat === 'CHOICE' && Array.isArray(answer)) {
    const p = ChoicePayload.parse(q.objectivePayload);
    const details = p.options.map(({ key }) => {
      const expected = p.correctKeys.includes(key),
        selected = answer.includes(key);
      return {
        id: key,
        correct: expected === selected,
        explanation: (selected ? '已选' : '未选') + '，' + (expected ? '该项应选' : '该项不应选'),
      };
    });
    return { details, fraction: Number(details.every((i) => i.correct)) };
  }
  ensure(answer && !Array.isArray(answer), 'INVALID_BLANK_ANSWER');
  const { blanks } = FillBlankPayload.parse(q.objectivePayload);
  const details = blanks.map((b) => {
    const value = Object.hasOwn(answer, b.id) ? answer[b.id].trim() : '';
    const correct = b.acceptedAnswers.some(
      (expected) =>
        (b.caseSensitive ? value === expected : value.toLowerCase() === expected.toLowerCase()) ||
        (b.numericTolerance != null && withinTolerance(value, expected, b.numericTolerance)),
    );
    return {
      id: b.id,
      correct,
      explanation: correct
        ? '符合标准答案'
        : (value ? '' : '未作答。') + '可接受答案为 ' + b.acceptedAnswers.join('、'),
    };
  });
  return { details, fraction: details.filter((d) => d.correct).length / details.length };
}

export async function recordObjectiveSuggestion(
  tx: DataPort,
  q: Question,
  attempt: Entities['submissionAttempt'],
) {
  const { details, fraction } = compareObjectiveAnswer(q, attempt.objectiveAnswer);
  const runId = crypto.randomUUID(),
    strategy = 'objective/1',
    now = new Date();
  let possible = 0;
  const items = q.rubric.items.map((i) => {
    const before = Math.round(possible * fraction);
    possible += i.maxPoints;
    const points = Math.max(
      Math.round(possible * fraction) - before,
      i.maxPoints - (i.deductionCap ?? i.maxPoints),
    );
    return {
      criterionId: i.id,
      maxPoints: i.maxPoints,
      points,
      evidence: details.map((d) => d.id + ' ' + (d.correct ? '正确' : '错误')).join('、'),
      explanation: q.explanation?.summary ?? '依据已保存的标准答案比对',
    };
  });
  const result = GradingResult.parse({
    contractVersion: '1',
    runId,
    status: 'JUDGED',
    totalPoints: items.reduce((s, i) => s + i.points, 0),
    maxPoints: q.rubric.maxPoints,
    objectiveDetails: details,
    items,
    correctParts: details.filter((d) => d.correct).map((d) => d.id),
    errors: [],
    annotations: [],
    analysis: {
      requirements: [],
      objects: [],
      knownConditions: [],
      relations: [],
      referenceSteps: q.explanation?.steps ?? [],
      equivalentMethods: [],
      warnings: [],
    },
    knowledgePerformance: q.knowledgeIds.map((knowledgeId) => {
      const rows = items.filter((_, idx) => q.rubric.items[idx].knowledgeIds.includes(knowledgeId));
      return {
        knowledgeId,
        earned: rows.length ? rows.reduce((s, r) => s + r.points, 0) : null,
        possible: rows.reduce((s, r) => s + r.maxPoints, 0),
        evidence: rows.map((r) => r.evidence),
      };
    }),
    requiresReview: true,
    reviewReasons: ['教师确认后可发布正式成绩'],
    guidance: q.explanation?.summary ?? '请逐项核对作答',
    versions: {
      model: 'deterministic',
      config: null,
      prompt: 'none',
      preprocessing: 'none',
      strategy,
    },
    usage: { durationMs: 0, inputTokens: null, outputTokens: null },
  });
  const run = await tx.create('gradingRun', {
    id: runId,
    attemptId: attempt.id,
    configId: null,
    status: 'SUCCEEDED',
    strategyVersion: strategy,
    promptVersion: 'none',
    startedAt: now,
    finishedAt: now,
    request: {
      strategy,
      questionVersionId: q.id,
      attemptId: attempt.id,
      rubricVersion: q.rubric.version,
      referenceVersion: q.reference.version,
    },
  });
  await tx.create('gradingSuggestion', {
    runId,
    result,
    rawResponse: { strategy },
    processedAssets: [],
  });
  return run;
}
