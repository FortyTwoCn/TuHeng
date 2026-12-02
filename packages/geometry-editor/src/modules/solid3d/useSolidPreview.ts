import { useEffect, useState, useMemo } from 'react';
import type { GeometryDocument } from '@tuheng/contracts';
import { surfacesAtEntityPoint, type DrawingReconstructionResult } from '@tuheng/geometry-core';
import type { EntityHover } from '../../workspace/types';
import { surfaceDrawingLinks } from './solid-view';

export type LinkedFace = {
  viewId: string;
  entityId?: string;
  entityIds?: string[];
  surfaceId?: number;
  surfaceIds?: number[];
};
type VerificationOutcome =
  { result: DrawingReconstructionResult; error?: never } | { result?: never; error: string };
type Verification = { revision: string; attempt: number } & VerificationOutcome;

// 网格和精确投影在工作线程中生成。移动指针时只更新实际命中的表面集合。
export function useSolidPreview(
  doc: GeometryDocument,
  revision: string,
  active: boolean,
  selected: string[],
  verify: boolean,
  automatic = false,
  sameDrawing = true,
) {
  const [linkEnabled, setLink] = useState(true);
  const link = sameDrawing && linkEnabled;
  const [entityHover, setEntityHover] = useState<{ id: string; face?: LinkedFace }>();
  const [faceHover, setFaceHover] = useState<LinkedFace>();
  const [faceSelection, setFaceSelection] = useState<LinkedFace>();
  const [attempt, setAttempt] = useState(0);
  const [verification, setVerification] = useState<Verification>();
  const [presentedRevision, setPresentedRevision] = useState<string>();
  const [previousRevision, setPreviousRevision] = useState(revision);
  if (previousRevision !== revision) {
    setPreviousRevision(revision);
    setEntityHover(undefined);
    setFaceHover(undefined);
    setFaceSelection(undefined);
    setPresentedRevision(undefined);
    setVerification(undefined);
  }
  const current =
    verification?.revision === revision && verification.attempt === attempt
      ? verification
      : undefined;
  const scene =
    (automatic || presentedRevision === revision) && current?.result?.ok
      ? current.result.scene
      : undefined;
  const linkedFace =
    active && scene && link ? (faceHover ?? (entityHover ? undefined : faceSelection)) : undefined;
  const linked3D = useMemo(
    () =>
      active && link
        ? new Set(linkedFace ? [] : entityHover ? [entityHover.id] : selected)
        : undefined,
    [active, link, linkedFace, entityHover, selected],
  );
  const view =
    linkedFace && scene?.sourceViewMapping.find(({ viewId }) => viewId === linkedFace.viewId);
  const surfaceLinks = useMemo(
    () =>
      linkedFace && scene?.kind === 'SOLID' ? surfaceDrawingLinks(scene, linkedFace) : undefined,
    [linkedFace, scene],
  );

  function hoverEntity(target?: EntityHover) {
    if (!sameDrawing) return;
    if (!target) return setEntityHover(undefined);
    const id = typeof target === 'string' ? target : target.id;
    const face =
      typeof target !== 'string' && scene?.kind === 'SOLID'
        ? {
            viewId: target.viewId,
            entityId: id,
            surfaceIds: surfacesAtEntityPoint(
              scene,
              id,
              target.viewId,
              target.point,
              doc.settings.tolerance,
            ),
          }
        : undefined;
    setEntityHover((prev) => {
      if (
        prev?.id === id &&
        prev.face?.viewId === face?.viewId &&
        prev.face?.surfaceIds?.length === face?.surfaceIds.length &&
        (!face || face.surfaceIds.every((n, i) => n === prev.face?.surfaceIds?.[i]))
      )
        return prev;
      return { id, face };
    });
  }

  useEffect(() => {
    if (!verify || current) return;
    let live = true;
    let worker: Worker | undefined;
    const stop = () => {
      live = false;
      if (!worker) return;
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      worker = undefined;
    };
    const finish = (outcome: VerificationOutcome) => {
      if (!live) return;
      setVerification({ revision, attempt, ...outcome });
      stop();
    };
    try {
      worker = new Worker(new URL('./solid-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<DrawingReconstructionResult>) =>
        finish({ result: data });
      worker.onerror = (event) => {
        event.preventDefault();
        finish({ error: '三维计算进程启动失败，请重新校验。' });
      };
      worker.onmessageerror = () => finish({ error: '三维计算结果无法读取，请重新校验。' });
      worker.postMessage(doc);
    } catch {
      queueMicrotask(() => finish({ error: '当前浏览器无法启动三维计算进程。' }));
    }
    return stop;
  }, [verify, current, revision, attempt, doc]);

  return {
    generate() {
      if (!current?.result?.ok) return;
      setFaceHover(undefined);
      setFaceSelection(undefined);
      setPresentedRevision(revision);
    },
    retry: () => setAttempt((n) => n + 1),
    scene,
    audit: current?.result?.audit,
    pending: verify && !current,
    error: current?.error,
    link,
    setLink: (value: boolean) => {
      setLink(value);
      setEntityHover(undefined);
      setFaceHover(undefined);
    },
    linkedFace: linkedFace ?? (active && link ? entityHover?.face : undefined),
    linked2D:
      surfaceLinks?.entityIds ??
      linkedFace?.entityIds ??
      (linkedFace?.entityId ? [linkedFace.entityId] : (view?.entityIds ?? [])),
    linked3D,
    linkedSpans: surfaceLinks?.spans,
    hoverEntity,
    setFaceHover: (next: LinkedFace | undefined) =>
      setFaceHover((current) => {
        if (current?.surfaceId !== undefined && current.surfaceId === next?.surfaceId)
          return current;
        return next;
      }),
    selectFace: setFaceSelection,
  };
}
