'use client';
import { useMemo, type Ref } from 'react';
import type { EditorType, GeometryDocument } from '@tuheng/contracts';
import { initialAnswerDocument } from '@tuheng/geometry-core';
import { GeometryEditor, type GeometryEditorHandle } from '@tuheng/geometry-editor';

export function useAnswerDocument(
  stem: GeometryDocument | null | undefined,
  continueOnProblem: boolean,
  studentEditorType?: EditorType | null,
  answer?: GeometryDocument | null,
) {
  return useMemo(
    () => answer ?? initialAnswerDocument(stem, continueOnProblem, studentEditorType),
    [stem, continueOnProblem, studentEditorType, answer],
  );
}

export function AnswerDrawingEditor({
  stem,
  value,
  continueOnProblem,
  onChange,
  referenceAnswer,
  editorRef,
}: {
  stem?: GeometryDocument | null;
  value: GeometryDocument;
  continueOnProblem: boolean;
  onChange: (next: GeometryDocument) => void;
  referenceAnswer?: boolean;
  editorRef?: Ref<GeometryEditorHandle>;
}) {
  return (
    <GeometryEditor
      key={`${continueOnProblem ? 'continue' : 'independent'}-${value.editorType}`}
      ref={editorRef}
      role="student"
      editorType={value.editorType}
      value={value}
      problemDocument={continueOnProblem ? (stem ?? undefined) : undefined}
      independentAnswer={!continueOnProblem}
      referenceDocument={stem}
      referenceInitiallyOpen={!continueOnProblem}
      referenceTitle="题目参考图纸"
      documentName={referenceAnswer ? '标准答案图纸' : '作答图纸'}
      showAnswerAudit={referenceAnswer}
      onChange={onChange}
    />
  );
}
