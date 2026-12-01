import type { ReconstructedSolid3D } from '@tuheng/geometry-core';
import type { SolidCamera } from './scene-camera';
import type { SceneColors } from './scene-theme';
import type { Source, Target } from './scene-ink';
import { pickSpatialFeature } from './scene-ink';
import { paintAuxiliary } from './auxiliary-canvas';
import { auxiliaryOcclusion } from './auxiliary-occlusion';
import { solidDepth } from './solid-depth';
import { paintSolidProjectors } from './solid-projectors';
import { pickSolidFace, projectSolid, type SolidStyle, type SolidView } from './solid-view';
import { paintSolidFallback } from './solid-canvas';

export function prepareSolidFrame(
  solid: ReconstructedSolid3D,
  camera: SolidCamera,
  w: number,
  h: number,
  auxiliary: boolean,
) {
  const view = projectSolid(solid, camera, w, h, auxiliary);
  const planes = auxiliary ? solid.auxiliaryPlanes : [];
  let front = planes.length ? solidDepth(solid, view) : undefined;
  const layers = front ? auxiliaryOcclusion(planes, view, front) : [];
  return (
    ctx: CanvasRenderingContext2D,
    style: SolidStyle,
    projections: boolean,
    highlight: (sources: Source[]) => boolean,
    drawGPU: (view: SolidView, style: SolidStyle) => boolean,
  ) => {
    const targets: Target[][] = [];
    function annotations(inFront: boolean, palette: SceneColors) {
      for (const layer of layers) {
        ctx.save();
        ctx.clip(inFront ? layer.front : layer.behind, inFront ? 'nonzero' : 'evenodd');
        const drawn = paintAuxiliary(
          ctx,
          [layer.plane],
          view.at,
          palette,
          projections,
          highlight,
          false,
        );
        if (!inFront) targets.push(drawn);
        ctx.restore();
      }
      if (layers.length && projections && front)
        paintSolidProjectors(ctx, planes, view.at, palette, highlight, front, inFront);
    }
    annotations(false, style.palette);
    const hardware = drawGPU(view, style);
    if (!hardware) {
      front ??= solidDepth(solid, view);
      paintSolidFallback(ctx, solid, view, style, front);
    }
    annotations(true, style.palette);
    return {
      renderer: hardware ? 'webgl' : 'canvas2d',
      pick(x: number, y: number) {
        for (let i = layers.length - 1; i >= 0; i--) {
          if (!layers[i].inFront(x, y)) continue;
          const feature = pickSpatialFeature(targets[i], x, y);
          if (feature) return feature;
        }
        return pickSolidFace(solid, view, x, y);
      },
    };
  };
}
