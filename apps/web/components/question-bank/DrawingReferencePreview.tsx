'use client';
import { useState } from 'react';
import { GeometryEditor } from '@tuheng/geometry-editor';
import { orthographic } from '@tuheng/geometry-core';
import type { GeometryDocument, QuestionExplanation } from '@tuheng/contracts';

export function DrawingReferencePreview({
  answer,
  problem,
  explanation,
  role,
}: {
  answer: GeometryDocument;
  problem?: GeometryDocument | null;
  explanation?: QuestionExplanation | null;
  role: 'teacher' | 'student';
}) {
  const [sheet, setSheet] = useState<'answer' | 'problem'>('answer');
  const showingAnswer = sheet === 'answer' || !problem;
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
      <GeometryEditor
        key={sheet}
        value={animation ? { ...source, constructionAnimation: animation } : source}
        readOnly
        role={role}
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
