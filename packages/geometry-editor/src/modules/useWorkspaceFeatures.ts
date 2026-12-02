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
  layout,
  readOnly,
  selected,
  commit,
  report,
  resetCommand,
  referenceDocument,
  referenceTitle,
}: {
  doc: GeometryDocument;
  drawingRevision: object;
  autoPreviewSolid: boolean;
  layout: WorkspaceLayout;
  readOnly: boolean;
  selected: string[];
  commit: (doc: GeometryDocument, label: string) => GeometryDocument | undefined;
  report: (message: string) => void;
  resetCommand: () => void;
  referenceDocument?: GeometryDocument | null;
  referenceTitle?: string;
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
  const auditNeeded = layout.showAudit || layout.showSolid;
  const preliminary = useMemo(
    () => (auditNeeded ? inspectDrawing(doc).report : undefined),
    [doc, auditNeeded],
  );
  const verify = layout.solidEnabled && !!preliminary?.canReconstruct3D;
  const solid = useSolidPreview(
    doc,
    revision,
    layout.showSolid,
    selected,
    verify,
    autoPreviewSolid,
  );
  const audit = useDrawingAudit(
    solid.audit ??
      (verify && preliminary ? { ...preliminary, canReconstruct3D: false } : preliminary),
    revision,
    layout.showAudit,
  );
  const reference = useReferenceDrawing(referenceDocument, referenceTitle);

  return {
    animation,
    audit,
    solid,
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
      if (!layout.solidEnabled || !audit.report?.canReconstruct3D) return;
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
