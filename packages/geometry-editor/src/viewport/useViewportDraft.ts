/* 视口草稿随文档及工具作用域结束，正式文档仍由工作区提交。 */
import { useState } from 'react';
import type { GeometryDocument, Vec2 } from '@tuheng/contracts';
import type { SessionInteraction } from './interaction-controller';
import type { AxisDraft } from '../commands/projection-command';

export function useViewportDraft() {
  const [constructionPreview, setConstructionPreview] = useState<{
    revision: object;
    next: GeometryDocument;
  } | null>(null);
  const [preview, setPreview] = useState<Vec2[]>([]);
  const [previewDoc, setPreviewDoc] = useState<GeometryDocument | null>(null);
  const [operationView, setOperationView] = useState<string>();
  const [steps, setSteps] = useState<Vec2[]>([]);
  const [state, setState] = useState<SessionInteraction>('idle');
  const [axisDraft, setAxisDraft] = useState<AxisDraft | null>(null);

  function clearSteps() {
    setSteps([]);
    setOperationView(undefined);
    setPreview([]);
    setPreviewDoc(null);
  }

  return {
    constructionPreview,
    setConstructionPreview,
    preview,
    setPreview,
    previewDoc,
    setPreviewDoc,
    operationView,
    setOperationView,
    steps,
    setSteps,
    state,
    setState,
    axisDraft,
    setAxisDraft,
    clearSteps,
  };
}
