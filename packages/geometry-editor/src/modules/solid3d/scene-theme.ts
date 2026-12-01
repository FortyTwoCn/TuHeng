/* Canvas 2D 需要解析后的绘制颜色。主题切换从画布继承的语义变量取值。 */
import { themeValue } from '../../workspace/theme';

export function readSceneColors(canvas: HTMLCanvasElement) {
  const style = getComputedStyle(canvas);
  const color = (name: string) => themeValue(style, name);
  return {
    background: { center: color('scene-center'), edge: color('scene-edge') },
    solid: {
      lightness: Number(color('solid-lightness')),
      lightRange: Number(color('solid-light-range')),
      front: color('solid-front-tone'),
      back: color('solid-back-tone'),
      highlight: color('solid-highlight'),
      edge: color('solid-edge'),
      translucentEdge: color('solid-transparent-edge'),
      wire: color('solid-wire'),
    },
    spatial: {
      roles: {
        PROBLEM: color('spatial-problem'),
        ANSWER: color('spatial-answer'),
        AI_CORRECTION: color('correction'),
        CONSTRUCTION: color('spatial-construction'),
      },
      planes: { V: color('spatial-front'), H: color('spatial-top'), W: color('spatial-side') },
      auxiliary: color('spatial-auxiliary'),
      foot: color('spatial-foot'),
      rayOpacity: color('spatial-ray-alpha'),
      projected: color('spatial-projected'),
      axis: color('spatial-axis'),
      linked: color('spatial-linked'),
      halo: color('spatial-halo'),
    },
  };
}

export type SceneColors = ReturnType<typeof readSceneColors>;

export function paintSceneBackground(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  { center, edge }: SceneColors['background'],
) {
  const x = width * 0.48;
  const y = height * 0.43;
  const gradient = context.createRadialGradient(x, y, 0, x, y, Math.hypot(width, height) * 0.62);
  gradient.addColorStop(0, center);
  gradient.addColorStop(1, edge);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
}
