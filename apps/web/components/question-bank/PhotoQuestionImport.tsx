import { useState } from 'react';
import { questionAITask, type PhotoAnalysis } from '@tuheng/contracts';
import { createDocument } from '@tuheng/geometry-core';
import type { z } from 'zod';
import { Uploader, type UploadedAsset } from '../Uploader';
import { ScopePicker } from './ScopePicker';
import { explanationCommand, questionAI } from './question-client';
import { formatFields, type Attachments, type Draft, type Update } from './model';

type Step = {
  state: '等待' | '进行中' | '完成' | '跳过' | '失败';
  task?: string;
  model?: string;
  ms?: number;
  note?: string;
};
const newSteps = (): Step[] => Array.from({ length: 4 }, () => ({ state: '等待' }));
function Progress({ steps }: { steps: Step[] }) {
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
        </li>
      ))}
    </ol>
  );
}
function fromAnalysis(base: Draft, a: z.infer<typeof PhotoAnalysis>): Draft {
  const p = a.objectivePayload;
  const fields = formatFields(a.questionFormat);
  return {
    ...base,
    ...fields,
    questionFormat: a.questionFormat,
    title: a.title,
    content: a.content,
    geometryDocument:
      a.editorType && a.questionFormat === 'DRAWING' ? createDocument(a.editorType) : null,
    stemSvg: null,
    chapter: a.chapter ?? '',
    knowledgeIds: a.knowledgeIds,
    continueOnProblem: a.continueOnProblem ?? true,
    studentEditorType: a.studentEditorType,
    objectivePayload: p
      ? 'options' in p
        ? { ...p, correctKeys: p.correctKeys ?? [] }
        : { blanks: p.blanks.map((b) => ({ ...b, acceptedAnswers: b.acceptedAnswers ?? [''] })) }
      : fields.objectivePayload,
    reference: { ...base.reference, content: '' },
  };
}
export function PhotoQuestionImport({
  active,
  draft,
  update,
  files,
  setFiles,
  schoolId,
  busy,
  setBusy,
  onManual,
  onReview,
  onSuggestions,
  onUploading,
  uploading,
}: {
  active: boolean;
  draft: Draft;
  update: Update;
  files: Attachments;
  setFiles: (patch: Partial<Attachments>) => void;
  onUploading: (active: boolean) => void;
  uploading: boolean;
  schoolId?: string | null;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onManual: () => void;
  onReview: (v: Draft) => void;
  onSuggestions: (s: string[]) => void;
}) {
  const [steps, setSteps] = useState(newSteps),
    [analysis, setAnalysis] = useState<z.infer<typeof PhotoAnalysis>>(),
    [next, setNext] = useState(0);
  function resetFiles(key: keyof Attachments, v: UploadedAsset[]) {
    setFiles({ [key]: v });
    setSteps(newSteps());
    setNext(0);
    setAnalysis(undefined);
  }
  function mark(i: number, step: Step) {
    setSteps((old) => old.map((s, n) => (i === n ? step : s)));
  }
  async function start() {
    if (busy || !files.stem[0]) return;
    setBusy(true);
    let d = draft,
      a = analysis,
      i = next,
      started = 0,
      task = '';
    const photos = {
      schoolId,
      questionAssetId: files.stem[0].id,
      answerAssetId: files.reference[0]?.id,
    };
    function begin(key: keyof typeof questionAITask | 'assemble') {
      task = key === 'assemble' ? '' : questionAITask[key];
      started = performance.now();
      mark(i, { state: '进行中', task });
    }
    function done(result?: { modelName: string; warnings: string[] }) {
      mark(i, {
        state: '完成',
        task,
        ms: performance.now() - started,
        model: result?.modelName,
        note: result?.warnings.join('，'),
      });
      setNext(i + 1);
    }
    try {
      if (i === 0) {
        begin('photo-analyze');
        const result = await questionAI({ action: 'photo-analyze', ...photos });
        a = result;
        setAnalysis(a);
        d = fromAnalysis(d, a);
        update(d);
        onSuggestions(a.suggestedKnowledge);
        done(result);
        i++;
      }
      if (!a) throw Error('请重新选择题目图片并开始识别');
      if (i === 1) {
        if (a.questionFormat === 'DRAWING') {
          begin('photo-geometry');
          const result = await questionAI({
            action: 'photo-geometry',
            ...photos,
            editorType: a.editorType!,
            continueOnProblem: d.continueOnProblem,
            studentEditorType: d.studentEditorType,
          });
          d = {
            ...d,
            geometryDocument: result.geometryDocument,
            answerGeometryDocument: result.answerGeometryDocument,
          };
          update(d);
          done(result);
        } else if (a.hasIllustration) {
          begin('image-to-svg');
          const result = await questionAI({
            action: 'image-to-svg',
            schoolId,
            questionAssetId: photos.questionAssetId,
          });
          d = { ...d, stemSvg: result.stemSvg };
          update(d);
          done(result);
        } else {
          mark(i, { state: '跳过', note: '题目未识别到插图' });
          setNext(i + 1);
        }
        i++;
      }
      if (i === 2) {
        begin(d.questionFormat === 'DRAWING' ? 'animation' : 'explain');
        const cmd = explanationCommand(d, schoolId);
        const result = await questionAI(cmd);
        d = { ...d, explanation: result.explanation };
        update(d);
        done(result);
        i++;
      }
      if (i === 3) {
        begin('assemble');
        onReview(d);
        done();
      }
    } catch (e) {
      mark(i, { state: '失败', task, ms: performance.now() - started, note: (e as Error).message });
      setNext(i);
    } finally {
      setBusy(false);
    }
  }
  if (!active)
    return steps.some((s) => s.state !== '等待') ? (
      <details className="panel">
        <summary>查看 AI 录入记录</summary>
        <Progress steps={steps} />
      </details>
    ) : null;
  return (
    <section className="panel">
      <h2>拍照 AI 录入</h2>
      <fieldset disabled={busy}>
        <div className="form-grid">
          <Uploader
            onUploading={onUploading}
            realm="STAFF"
            target={{ kind: 'QUESTION', schoolId }}
            value={files.stem}
            onChange={(v) => resetFiles('stem', v)}
            label="题目图片（必填）"
            limit={1}
            imageOnly
          />
          <Uploader
            onUploading={onUploading}
            realm="STAFF"
            target={{ kind: 'REFERENCE', schoolId }}
            value={files.reference}
            onChange={(v) => resetFiles('reference', v)}
            label="答案图片（推荐）"
            limit={1}
            imageOnly
          />
        </div>
        <ScopePicker
          value={draft.visibility}
          onChange={(visibility) => update({ visibility })}
          schoolId={schoolId}
        />
      </fieldset>
      <Progress steps={steps} />
      <div className="button-row">
        <button
          type="button"
          className="button primary"
          disabled={busy || uploading || !files.stem.length || next >= 4}
          onClick={() => void start()}
        >
          {steps.some((s) => s.state === '失败') ? '重试该步骤' : '开始 AI 智能解析生成'}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy || uploading}
          onClick={onManual}
        >
          直接进入手动编辑补充
        </button>
      </div>
    </section>
  );
}
