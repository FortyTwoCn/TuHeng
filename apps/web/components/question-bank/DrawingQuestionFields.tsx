import { useState } from 'react';
import { GeometryEditor } from '@tuheng/geometry-editor';
import { useConfirmation } from '@tuheng/ui';
import { createDocument, editorRegistry, combineAnswer } from '@tuheng/geometry-core';
import { type EditorType, type GeometryDocument, isSubmissionGeometry } from '@tuheng/contracts';
import type { Draft, Update } from './model';

export function DrawingQuestionFields({
  draft: d,
  update,
  selftest = false,
  tab,
  setTab,
  legacy = false,
}: {
  draft: Draft;
  update: Update;
  selftest?: boolean;
  tab: 'problem' | 'answer';
  setTab: (tab: 'problem' | 'answer') => void;
  legacy?: boolean;
}) {
  const confirm = useConfirmation();
  const [error, setError] = useState('');
  const stem = d.geometryDocument,
    answer = d.answerGeometryDocument;
  const counts = {
    problem: stem?.entities.length ?? 0,
    answer: answer?.entities.filter(isSubmissionGeometry).length ?? 0,
  };
  const editors = Object.entries(editorRegistry).map(([key, def]) => (
    <option key={key} value={key}>
      {def.name}
    </option>
  ));
  async function reset(patch: Partial<Draft>, changesStem = false) {
    if (
      (answer?.entities.some(isSubmissionGeometry) || (changesStem && stem?.entities.length)) &&
      !(await confirm('切换编辑器会清空当前受影响图纸和对应动画。继续吗？'))
    )
      return;
    update({ ...patch, answerGeometryDocument: null, explanation: null });
    setError('');
    if (changesStem) setTab('problem');
  }
  function changeStem(next: GeometryDocument) {
    if (!answer || !stem || !d.continueOnProblem) {
      update({ geometryDocument: next });
      return;
    }
    // 保留答案图独有的图元、约束和学生辅助视图；失效引用交由几何契约校验。
    const extra = <T extends { id: string }>(original: T[], all: T[]) =>
      all.filter((x) => !original.some((o) => o.id === x.id));
    try {
      const merged = combineAnswer(next, {
        ...next,
        entities: [...next.entities, ...extra(stem.entities, answer.entities)],
        constraints: [...next.constraints, ...extra(stem.constraints, answer.constraints)],
        views: [...next.views, ...extra(stem.views, answer.views)],
        projectionGroups: [
          ...next.projectionGroups,
          ...extra(stem.projectionGroups, answer.projectionGroups),
        ],
        auxiliarySystems: [
          ...next.auxiliarySystems,
          ...extra(stem.auxiliarySystems, answer.auxiliarySystems),
        ],
        referenceRelations: [
          ...(next.referenceRelations ?? []),
          ...extra(stem.referenceRelations ?? [], answer.referenceRelations ?? []),
        ],
      });
      update({ geometryDocument: next, answerGeometryDocument: merged });
      setError('');
    } catch {
      setError('此次修改影响标准答案的几何引用，请先在标准答案图中移除关联图元。');
    }
  }
  return (
    <section className="panel qb-cad">
      <h2>作图设置</h2>
      {legacy && (
        <p className="alert">
          此题的旧版本使用图片或文字参考答案。请补绘标准参考答案图形，再确认新版本。
        </p>
      )}
      <label>
        题目图形编辑器
        <select
          aria-label="作答方式"
          value={stem?.editorType ?? 'IMAGE'}
          onChange={(e) => {
            const type = e.target.value;
            void reset(
              {
                geometryDocument: type === 'IMAGE' ? null : createDocument(type as EditorType),
                continueOnProblem: true,
                studentEditorType: null,
              },
              true,
            );
          }}
        >
          {editors}
          {selftest && <option value="IMAGE">图片作答</option>}
        </select>
      </label>
      {stem && !selftest && (
        <fieldset>
          <legend>学生作图是否在题目图形编辑器上接着做？</legend>
          <div className="qb-modes">
            {[true, false].map((cont) => (
              <label key={String(cont)}>
                <input
                  type="radio"
                  name="continue-mode"
                  checked={d.continueOnProblem === cont}
                  onChange={() =>
                    void reset({
                      continueOnProblem: cont,
                      studentEditorType: cont ? null : 'ISOMETRIC',
                    })
                  }
                />
                {cont ? '是（在原题图形上接着作图）' : '否（使用独立编辑器作答）'}
              </label>
            ))}
          </div>
          {!d.continueOnProblem && (
            <label>
              学生独立编辑器
              <select
                value={d.studentEditorType ?? 'ISOMETRIC'}
                onChange={(e) => void reset({ studentEditorType: e.target.value as EditorType })}
              >
                {editors}
              </select>
            </label>
          )}
        </fieldset>
      )}
      {stem && !selftest && (
        <div className="qb-tabs" role="group" aria-label="编辑图纸">
          {(['problem', 'answer'] as const).map((v, i) => (
            <button key={v} type="button" aria-pressed={tab === v} onClick={() => setTab(v)}>
              {['① 题目图形（标准编辑器）', '② 参考答案图形（标准编辑器）'][i]}
              <small>{counts[v] ? '已绘 ' + counts[v] + ' 项 ✓' : '待绘制'}</small>
            </button>
          ))}
        </div>
      )}
      {stem && (tab === 'problem' || selftest) && (
        <GeometryEditor
          key={'stem' + stem.editorType}
          value={stem}
          role="teacher"
          questionAuthoring
          onChange={changeStem}
          documentName="题干图纸"
        />
      )}
      {stem && tab === 'answer' && !selftest && (
        <AnswerEditor
          stem={stem}
          answer={answer}
          independent={d.continueOnProblem ? null : d.studentEditorType}
          onChange={(doc) => update({ answerGeometryDocument: doc })}
        />
      )}
      {error && (
        <p role="alert" className="alert error">
          {error}
        </p>
      )}
    </section>
  );
}
function AnswerEditor({
  stem,
  answer,
  independent,
  onChange,
}: {
  stem: GeometryDocument;
  answer?: GeometryDocument | null;
  independent?: EditorType | null;
  onChange: (doc: GeometryDocument) => void;
}) {
  return (
    <GeometryEditor
      key={independent ?? stem.editorType}
      role="student"
      editorType={independent ?? stem.editorType}
      value={answer ?? (independent ? undefined : stem)}
      problemDocument={independent ? undefined : stem}
      referenceDocument={stem}
      referenceInitiallyOpen={!!independent}
      referenceTitle="题目参考图纸"
      documentName="标准答案图纸"
      onChange={onChange}
    />
  );
}
