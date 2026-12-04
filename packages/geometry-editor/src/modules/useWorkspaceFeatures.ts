import { useMemo } from 'react';
import type { GeometryDocument } from '@tuheng/contracts';
import { inspectDrawing } from '@tuheng/geometry-core';
import { useAnimationWorkspace } from './animation/useAnimationWorkspace';
import { useDrawingAudit } from './audit/useDrawingAudit';
import { useSolidPreview } from './solid3d/useSolidPreview';
import { useReferenceDrawing } from './reference/useReferenceDrawing';
import type { WorkspaceLayout } from './useWorkspaceLayout';

/* 工作区统筹讲解、审核、三维和参考图纸，正式修改统一交给文档会话。 */
export function useWorkspaceFeatures({
  doc,
  drawingRevision,
  autoPreviewSolid,
  solidPreviewDocument,
  layout,
  readOnly,
  selected,
  commit,
  report,
  resetCommand,
  referenceDocument,
  referenceTitle,
  showAnswerAudit,
}: {
  doc: GeometryDocument;
  drawingRevision: object;
  autoPreviewSolid: boolean;
  solidPreviewDocument?: GeometryDocument;
  layout: WorkspaceLayout;
  readOnly: boolean;
  selected: string[];
  commit: (doc: GeometryDocument, label: string) => GeometryDocument | undefined;
  report: (message: string) => void;
  resetCommand: () => void;
  referenceDocument?: GeometryDocument | null;
  referenceTitle?: string;
  showAnswerAudit: boolean;
}) {
  const revision = useMemo(
    () => JSON.stringify({ ...doc, constructionAnimation: undefined }),
    [doc],
  );
  const animation = useAnimationWorkspace({
    doc,
    revision: drawingRevision,
    enabled: layout.playback,
    readOnly,
    commit,
    report,
    opened() {
      resetCommand();
      if (layout.mode !== 'teaching') layout.changeMode('teaching');
      layout.setAuthoring(false);
      layout.showNarrationPane();
    },
  });
  const auditNeeded =
    showAnswerAudit || layout.showAudit || (layout.showSolid && !solidPreviewDocument);
  const preliminary = useMemo(
    () =>
      auditNeeded ? inspectDrawing(doc, { requireAnswer: showAnswerAudit }).report : undefined,
    [doc, auditNeeded, showAnswerAudit],
  );
  const solidDoc = solidPreviewDocument ?? doc;
  const solidRevision = useMemo(
    () => (solidPreviewDocument ? JSON.stringify(solidPreviewDocument) : revision),
    [solidPreviewDocument, revision],
  );
  const projections = useMemo(() => {
    if (!solidPreviewDocument) return preliminary;
    if (layout.showSolid) return inspectDrawing(solidPreviewDocument).report;
  }, [solidPreviewDocument, layout.showSolid, preliminary]);
  const verify = layout.solidEnabled && !!projections?.canReconstruct3D;
  const solid = useSolidPreview(
    solidDoc,
    solidRevision,
    layout.showSolid,
    selected,
    verify,
    autoPreviewSolid,
    !solidPreviewDocument,
  );
  const solidReport =
    solid.audit ??
    (verify && projections ? { ...projections, canReconstruct3D: false } : projections);
  const audit = useDrawingAudit(
    solidPreviewDocument ? preliminary : solidReport,
    revision,
    layout.showAudit,
  );
  const reference = useReferenceDrawing(referenceDocument, referenceTitle);

  return {
    animation,
    audit,
    solid,
    solidReport,
    separateSolid: !!solidPreviewDocument,
    reference,
    resetTeachingInteraction() {
      resetCommand();
      animation.playback.stop();
      animation.playback.jump(animation.playback.index);
    },
    switchAnimationMode(mode: 'play' | 'author') {
      if (mode === 'author' && readOnly) return;
      resetCommand();
      animation.playback.stop();
      animation.playback.jump(animation.playback.index);
      layout.setAuthoring(mode === 'author');
    },
    generateSolid() {
      if (!layout.solidEnabled || !solidReport?.canReconstruct3D) return;
      if (layout.mode !== 'teaching' && !layout.showSolid) {
        resetCommand();
        layout.changeMode('teaching');
        animation.playback.stop();
        animation.playback.jump(animation.animation.steps.length - 1);
      }
      layout.showSolidPane();
      solid.generate();
    },
    resetAfterLoad() {
      animation.resetAfterLoad();
      solid.hoverEntity();
    },
  };
}
