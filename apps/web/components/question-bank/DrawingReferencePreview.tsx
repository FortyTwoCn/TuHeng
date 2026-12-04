'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnswerAuditStatus,
  GeometryEditor,
  type GeometryEditorHandle,
} from '@tuheng/geometry-editor';
import { auditDrawing, orthographic } from '@tuheng/geometry-core';
import type { GeometryDocument, QuestionExplanation } from '@tuheng/contracts';

export function DrawingReferencePreview({
  answer,
  problem,
  explanation,
  role,
  showAnswerAudit = false,
}: {
  answer: GeometryDocument;
  problem?: GeometryDocument | null;
  explanation?: QuestionExplanation | null;
  role: 'teacher' | 'student';
  showAnswerAudit?: boolean;
}) {
  const [sheet, setSheet] = useState<'answer' | 'problem'>('answer');
  const showingAnswer = sheet === 'answer' || !problem;
  const editor = useRef<GeometryEditorHandle>(null);
  const [auditRequest, setAuditRequest] = useState<{ id?: string }>();
  const answerAudit = useMemo(
    () =>
      showAnswerAudit && !showingAnswer ? auditDrawing(answer, { requireAnswer: true }) : undefined,
    [showAnswerAudit, showingAnswer, answer],
  );
  useEffect(() => {
    if (auditRequest) editor.current?.showAudit(auditRequest.id);
  }, [auditRequest]);
  const source = showingAnswer ? answer : problem;
  const separateSolid =
    showingAnswer && !orthographic(answer) && problem && orthographic(problem)
      ? problem
      : undefined;
  const animation = showingAnswer ? explanation?.constructionAnimation : undefined;
  return (
    <div className="qb-reference-preview">
      {problem && (
        <div className="qb-tabs" role="group" aria-label="终审图纸视角">
          <button type="button" aria-pressed={showingAnswer} onClick={() => setSheet('answer')}>
            参考答案与步骤
          </button>
          <button type="button" aria-pressed={!showingAnswer} onClick={() => setSheet('problem')}>
            查看题目图形
          </button>
        </div>
      )}
      {separateSolid && <p className="qb-preview-source">由题目正交视图生成的 3D 立体参考</p>}
      {answerAudit && (
        <AnswerAuditStatus
          report={answerAudit}
          pending={false}
          locate={(id) => {
            setSheet('answer');
            setAuditRequest({ id });
          }}
        />
      )}
      <GeometryEditor
        ref={editor}
        key={sheet}
        value={animation ? { ...source, constructionAnimation: animation } : source}
        readOnly
        role={role}
        showAnswerAudit={showAnswerAudit && showingAnswer}
        documentName={showingAnswer ? '标准答案图纸' : '题干图纸'}
        workspaceMode="teaching"
        enabledModules={{
          solid3d: !!separateSolid || orthographic(source),
          animation: showingAnswer,
          timeline: showingAnswer,
        }}
        autoPreviewSolid
        solidPreviewDocument={separateSolid}
      />
    </div>
  );
}
