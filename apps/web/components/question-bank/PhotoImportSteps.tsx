import type { EditorType, QuestionFormat } from '@tuheng/contracts';
import { createDocument, editorRegistry } from '@tuheng/geometry-core';
import { formats, formatFields, type Draft, type Update } from './model';

export type Step = {
  state: '等待' | '进行中' | '完成' | '跳过' | '失败' | '待人工补全';
  task?: string;
  model?: string;
  ms?: number;
  note?: string;
};
export const newSteps = (): Step[] => Array.from({ length: 4 }, () => ({ state: '等待' }));
export function PhotoProgress({
  steps,
  rerun,
  busy,
}: {
  steps: Step[];
  rerun: (i: number) => void;
  busy: boolean;
}) {
  return (
    <ol className="qb-progress" aria-label="AI 录入进度" aria-live="polite">
      {steps.map((s, i) => (
        <li key={i} data-state={s.state}>
          <span className="qb-step-number">{i + 1}</span>
          <div>
            <strong>{['识别题目与考点', '提取图形', '生成讲解与步骤', '组装终审草稿'][i]}</strong>
            <small>
              {[s.task, s.model, s.ms != null ? (s.ms / 1000).toFixed(2) + ' 秒' : null]
                .filter(Boolean)
                .join(' · ')}
            </small>
            {s.note && <p>{s.note}</p>}
          </div>
          <span>{s.state}</span>
          {s.state !== '等待' && s.state !== '进行中' && (
            <button type="button" className="button ghost" disabled={busy} onClick={() => rerun(i)}>
              重跑此步
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

export function PhotoAnalysisFields({ draft, update }: { draft: Draft; update: Update }) {
  return (
    <fieldset className="form-grid">
      <legend>核对识别结果</legend>
      <label>
        识别题型
        <select
          value={draft.questionFormat}
          onChange={(e) =>
            update({
              ...formatFields(e.target.value as QuestionFormat),
              stemSvg: null,
            })
          }
        >
          {Object.entries(formats).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {draft.questionFormat === 'DRAWING' && (
        <>
          <label>
            题图编辑器
            <select
              value={draft.geometryDocument?.editorType}
              onChange={(e) =>
                update({
                  geometryDocument: createDocument(e.target.value as EditorType),
                  answerGeometryDocument: null,
                  explanation: null,
                })
              }
            >
              {Object.entries(editorRegistry).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.continueOnProblem}
              onChange={(e) =>
                update({
                  continueOnProblem: e.target.checked,
                  studentEditorType: e.target.checked ? null : 'ISOMETRIC',
                  answerGeometryDocument: null,
                  explanation: null,
                })
              }
            />
            在原题图形上接着作图
          </label>
          {!draft.continueOnProblem && (
            <label>
              独立作答编辑器
              <select
                value={draft.studentEditorType ?? 'ISOMETRIC'}
                onChange={(e) =>
                  update({
                    studentEditorType: e.target.value as EditorType,
                    answerGeometryDocument: null,
                    explanation: null,
                  })
                }
              >
                {Object.entries(editorRegistry).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
    </fieldset>
  );
}
