import { GeometryEditor } from '@tuheng/geometry-editor';
import { Badge } from '@tuheng/ui';
import type { GeometryDocument, QuestionExplanation } from '@tuheng/contracts';
import { editorRegistry } from '@tuheng/geometry-core';
import { ExplanationView, ObjectiveReadout, StemFigure } from './QuestionContent';
import { formats, scopes, type Draft, type Taxonomy } from './model';
import { assetHref } from '../../lib/resource-links';

function Files({ ids, label }: { ids: string[]; label: string }) {
  return (
    ids.length > 0 && (
      <div className="button-row">
        {ids.map((id, i) => (
          <a
            key={id}
            className="button secondary"
            target="_blank"
            rel="noreferrer"
            href={assetHref(id, 'STAFF')}
          >
            {label} {i + 1}
          </a>
        ))}
      </div>
    )
  );
}
function AnswerPreview({
  doc,
  explanation,
  edit,
}: {
  doc: GeometryDocument;
  explanation?: QuestionExplanation | null;
  edit?: (v: QuestionExplanation) => void;
}) {
  const animation = explanation?.constructionAnimation;
  return (
    <section className="panel qb-cad">
      <h2>答案图形 · 3D 与分步作图</h2>
      <GeometryEditor
        value={animation ? { ...doc, constructionAnimation: animation } : doc}
        readOnly
        role="teacher"
        documentName="标准答案图纸"
        workspaceMode="teaching"
        autoPreviewSolid
      />
      {edit && animation && explanation && (
        <details>
          <summary>微调动画步骤讲解</summary>
          {animation.steps.map((s, i) => (
            <label key={s.id}>
              {i + 1}. {s.title}
              <textarea
                value={s.narration}
                onChange={(e) =>
                  edit({
                    ...explanation,
                    constructionAnimation: {
                      ...animation,
                      steps: animation.steps.map((step, n) =>
                        n === i ? { ...step, narration: e.target.value } : step,
                      ),
                    },
                  })
                }
              />
            </label>
          ))}
        </details>
      )}
    </section>
  );
}
export function QuestionConfirmReview({
  draft: q,
  catalog,
  edit,
}: {
  draft: Draft;
  catalog: Taxonomy;
  edit?: (explanation: QuestionExplanation) => void;
}) {
  const d = q.questionFormat === 'DRAWING';
  return (
    <div className="qb-review">
      <section className="panel">
        <div className="metadata">
          <Badge tone="blue">{formats[q.questionFormat]}</Badge>
          <Badge>{scopes[q.visibility]}</Badge>
          <span>{q.rubric.maxPoints / 10} 分</span>
        </div>
        <h2>{q.title}</h2>
        <div className="metadata">
          {q.chapter && <span>{q.chapter}</span>}
          {catalog.knowledgePoints
            .filter((k) => q.knowledgeIds.includes(k.id))
            .map((k) => (
              <span key={k.id}>{k.title}</span>
            ))}
        </div>
        <p className="qb-stem">{q.content}</p>
        <StemFigure svg={q.stemSvg} />
        <Files ids={q.assetIds} label="题干附件" />
        {q.objectivePayload && <ObjectiveReadout payload={q.objectivePayload} standard />}
        {d && (
          <>
            <p>
              <b>学生作答方式</b>　
              {q.geometryDocument
                ? q.continueOnProblem
                  ? '在原题图形上接着作图'
                  : '使用独立编辑器 · ' + editorRegistry[q.studentEditorType!].name
                : '图片作答'}
            </p>
            {q.geometryDocument && (
              <details open>
                <summary>题目图形</summary>
                <GeometryEditor
                  value={q.geometryDocument}
                  readOnly
                  role="teacher"
                  documentName="题干图纸"
                />
              </details>
            )}
          </>
        )}
        {q.reference.content && (
          <p>
            <b>参考答案说明</b>　{q.reference.content}
          </p>
        )}
        <Files ids={q.reference.assetIds} label="参考答案附件" />
        <ExplanationView value={q.explanation} />
      </section>
      {d && q.answerGeometryDocument && (
        <AnswerPreview doc={q.answerGeometryDocument} explanation={q.explanation} edit={edit} />
      )}
      <details className="panel">
        <summary>评分细则 · 满分 {q.rubric.maxPoints / 10} 分</summary>
        {q.rubric.items.map((c) => (
          <div key={c.id}>
            <h4>
              {c.name} · {c.maxPoints / 10} 分
            </h4>
            <p>{c.correctness}</p>
            {c.partialCredit && <p>{c.partialCredit}</p>}
            {c.deductions && <p>{c.deductions}</p>}
          </div>
        ))}
      </details>
    </div>
  );
}
