import { useEffect, useState, useMemo } from 'react';
import type { GeometryDocument } from '@tuheng/contracts';
import type { DrawingReconstructionResult } from '@tuheng/geometry-core';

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

// 三维计算留在工作线程。二维和三维只交换可追溯的视图与图元 ID。
export function useSolidPreview(
  doc: GeometryDocument,
  revision: string,
  active: boolean,
  selected: string[],
  verify: boolean,
) {
  const [link, setLink] = useState(true);
  const [entityHover, setEntityHover] = useState<string>();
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
    presentedRevision === revision && current?.result?.ok ? current.result.scene : undefined;
  const linkedFace =
    active && scene && link ? (faceHover ?? (entityHover ? undefined : faceSelection)) : undefined;
  const linked3D = useMemo(
    () =>
      active && link
        ? new Set(linkedFace ? [] : entityHover ? [entityHover] : selected)
        : undefined,
    [active, link, linkedFace, entityHover, selected],
  );
  const view =
    linkedFace && scene?.sourceViewMapping.find(({ viewId }) => viewId === linkedFace.viewId);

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
    linkedFace,
    linked2D:
      linkedFace?.entityIds ??
      (linkedFace?.entityId ? [linkedFace.entityId] : (view?.entityIds ?? [])),
    linked3D,
    setEntityHover,
    setFaceHover: (next: LinkedFace | undefined) =>
      setFaceHover((current) => {
        if (current?.surfaceId !== undefined && current.surfaceId === next?.surfaceId)
          return current;
        return next;
      }),
    selectFace: setFaceSelection,
  };
}
