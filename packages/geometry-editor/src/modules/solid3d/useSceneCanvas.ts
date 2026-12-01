import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { ReconstructedDrawing3D } from '@tuheng/geometry-core';
import type { EditorTheme } from '../../workspace/theme';
import { prepareSolidFrame } from './solid-frame';
import { createSolidGL } from './solid-webgl';
import { paintSpatial, type spatialHighlight } from './spatial-canvas';
import { pickSpatialFeature } from './scene-ink';
import { paintSceneBackground, readSceneColors } from './scene-theme';
import type { SolidCamera } from './scene-camera';
import type { LinkedFace } from './useSolidPreview';

export function useSceneCanvas(
  canvas: RefObject<HTMLCanvasElement | null>,
  scene: ReconstructedDrawing3D,
  camera: SolidCamera,
  size: { width: number; height: number },
  theme: EditorTheme,
  transparent: boolean,
  wireframe: boolean,
  projections: boolean,
  auxiliary: boolean,
  highlighted: Set<number>,
  highlightSpatial: ReturnType<typeof spatialHighlight>,
) {
  const pick = useRef<(x: number, y: number) => LinkedFace | undefined>(() => undefined);
  const gpu = useRef<{
    layer: HTMLCanvasElement;
    renderer: ReturnType<typeof createSolidGL>;
  } | null>(null);
  const ratio = Math.min(typeof devicePixelRatio === 'undefined' ? 1 : devicePixelRatio, 2);
  const width = Math.max(1, Math.round(size.width * ratio)),
    height = Math.max(1, Math.round(size.height * ratio));
  const w = width / ratio,
    h = height / ratio;
  const paintSolid = useMemo(
    () => (scene.kind === 'SOLID' ? prepareSolidFrame(scene, camera, w, h, auxiliary) : undefined),
    [scene, camera, w, h, auxiliary],
  );
  const [revision, redraw] = useState(0);
  useEffect(() => {
    if (scene.kind !== 'SOLID') return;
    const solid = scene,
      layer = document.createElement('canvas');
    const resource = { layer, renderer: createSolidGL(layer, scene) };
    gpu.current = resource;
    function lost(event: Event) {
      event.preventDefault();
      redraw((v) => v + 1);
    }
    function restored() {
      resource.renderer = createSolidGL(layer, solid);
      redraw((v) => v + 1);
    }
    layer.addEventListener('webglcontextlost', lost);
    layer.addEventListener('webglcontextrestored', restored);
    return () => {
      layer.removeEventListener('webglcontextlost', lost);
      layer.removeEventListener('webglcontextrestored', restored);
      resource.renderer?.release();
      if (resource.renderer)
        layer.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();
      gpu.current = null;
    };
  }, [scene]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const node = canvas.current,
        ctx = node?.getContext('2d');
      if (!node || !ctx) return;
      if (node.width !== width || node.height !== height) {
        node.width = width;
        node.height = height;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const palette = readSceneColors(node);
      if (scene.kind === 'DESCRIPTIVE_GEOMETRY') {
        const targets = paintSpatial(
          ctx,
          scene,
          w,
          h,
          palette,
          camera,
          projections,
          auxiliary,
          highlightSpatial,
        );
        pick.current = (x, y) => pickSpatialFeature(targets, x, y);
        node.dataset.renderer = 'spatial';
        return;
      }
      if (!paintSolid) return;
      paintSceneBackground(ctx, w, h, palette.background);
      const result = paintSolid(
        ctx,
        { palette, transparent, wireframe, highlighted },
        projections,
        highlightSpatial,
        (view, style) => {
          const resource = gpu.current;
          if (!resource?.renderer?.draw(view, style, width, height)) return false;
          ctx.drawImage(resource.layer, 0, 0, w, h);
          return true;
        },
      );
      node.dataset.renderer = result.renderer;
      pick.current = result.pick;
    });
    return () => cancelAnimationFrame(frame);
  }, [
    canvas,
    scene,
    camera,
    paintSolid,
    ratio,
    width,
    height,
    w,
    h,
    theme,
    transparent,
    wireframe,
    projections,
    auxiliary,
    highlighted,
    highlightSpatial,
    revision,
  ]);
  return pick;
}
