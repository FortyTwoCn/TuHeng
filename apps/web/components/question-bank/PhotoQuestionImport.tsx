import { useState, type ReactNode } from 'react';
import { PhotoProgress, PhotoAnalysisFields, newSteps, type Step } from './PhotoImportSteps';
import { questionAITask, type PhotoAnalysis } from '@tuheng/contracts';
import { createDocument } from '@tuheng/geometry-core';
import { answerIssue, type QuestionIssue } from './prepare-question';
import type { z } from 'zod';
import { Uploader, type UploadedAsset } from '../Uploader';
import { ScopePicker } from './ScopePicker';
import { explanationCommand, questionAI } from './question-client';
import { formatFields, type Attachments, type Draft, type Update } from './model';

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
  onRepair,
  onPhoto,
  modelStatus,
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
  onRepair: (issue: QuestionIssue) => void;
  onPhoto: () => void;
  modelStatus: ReactNode;
  onReview: (v: Draft) => QuestionIssue | undefined;
  onSuggestions: (s: string[]) => void;
}) {
  const [steps, setSteps] = useState(newSteps),
    [analysis, setAnalysis] = useState<z.infer<typeof PhotoAnalysis>>(),
    [pause, setPause] = useState(false),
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
  async function start(from = next, single = false) {
    if (busy || uploading || !files.stem[0] || from >= 4) return;
    onPhoto();
    setBusy(true);
    setSteps((old) => old.map((s, n) => (n < from ? s : { state: '等待' })));
    setNext(from);
    let d = draft,
      a = analysis,
      i = from,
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
        if (pause || single) return;
      }
      if (!a) throw Error('请重新选择题目图片并开始识别');
      if (i === 1) {
        if (d.questionFormat === 'DRAWING') {
          begin('photo-geometry');
          const result = await questionAI({
            action: 'photo-geometry',
            ...photos,
            editorType: d.geometryDocument!.editorType,
            continueOnProblem: d.continueOnProblem,
            studentEditorType: d.studentEditorType,
          });
          d = {
            ...d,
            geometryDocument: result.geometryDocument,
            answerGeometryDocument: result.answerGeometryDocument,
            explanation: null,
          };
          update(d);
          done(result);
          const issue = answerIssue(d);
          if (issue) {
            const message = [issue.message, ...result.warnings].join(' ');
            mark(2, { state: '跳过', note: '修正格式后可生成讲解。' });
            mark(3, { state: '待人工补全', note: message });
            setNext(4);
            onRepair({ ...issue, message });
            return;
          }
        } else if (a.hasIllustration) {
          begin('image-to-svg');
          const result = await questionAI({
            action: 'image-to-svg',
            schoolId,
            questionAssetId: photos.questionAssetId,
          });
          d = { ...d, stemSvg: result.stemSvg, explanation: null };
          update(d);
          done(result);
        } else {
          mark(i, { state: '跳过', note: '题目未识别到插图' });
          setNext(i + 1);
        }
        i++;
        if (single) return;
      }
      if (i === 2) {
        const missing = answerIssue(d);
        if (missing) {
          mark(i, { state: '跳过', note: '补全标准答案后可生成讲解。' });
          setNext(i + 1);
        } else {
          begin(d.questionFormat === 'DRAWING' ? 'animation' : 'explain');
          const cmd = explanationCommand(d, schoolId);
          const result = await questionAI(cmd);
          d = { ...d, explanation: result.explanation };
          update(d);
          done(result);
        }
        i++;
        if (single) return;
      }
      if (i === 3) {
        begin('assemble');
        const issue = onReview(d);
        if (issue) {
          mark(i, { state: '待人工补全', note: issue.message });
          setNext(4);
        } else done();
      }
    } catch (e) {
      mark(i, { state: '失败', task, ms: performance.now() - started, note: (e as Error).message });
      setNext(i);
    } finally {
      setBusy(false);
    }
  }
  const progress = (
    <PhotoProgress steps={steps} busy={busy || uploading} rerun={(i) => void start(i, true)} />
  );
  if (!active)
    return steps.some((s) => s.state !== '等待') ? (
      <details className="panel">
        <summary>查看 AI 录入记录</summary>
        {progress}
        <button
          type="button"
          className="button secondary"
          disabled={busy || uploading}
          onClick={() => void start(0)}
        >
          重新识别全部
        </button>
      </details>
    ) : null;
  return (
    <section className="panel">
      <h2>拍照 AI 录入</h2>
      {modelStatus}
      <fieldset disabled={busy}>
        <div className="qb-tabs" role="group" aria-label="识别模式">
          <button type="button" aria-pressed={!pause} onClick={() => setPause(false)}>
            一键全自动
          </button>
          <button type="button" aria-pressed={pause} onClick={() => setPause(true)}>
            识别后先核对再建图
          </button>
        </div>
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
      {progress}
      {analysis && next === 1 && !busy && <PhotoAnalysisFields draft={draft} update={update} />}
      <div className="button-row">
        <button
          type="button"
          className="button primary"
          disabled={busy || uploading || !files.stem.length || next >= 4}
          onClick={() => void start()}
        >
          {steps.some((s) => s.state === '失败')
            ? '重试该步骤'
            : next > 0
              ? '继续后续步骤'
              : '开始 AI 智能解析生成'}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy || uploading}
          onClick={onManual}
        >
          直接进入手动编辑补充
        </button>
        {steps[0].state !== '等待' && (
          <button
            type="button"
            className="button secondary"
            disabled={busy || uploading}
            onClick={() => void start(0)}
          >
            重新识别全部
          </button>
        )}
      </div>
    </section>
  );
}
