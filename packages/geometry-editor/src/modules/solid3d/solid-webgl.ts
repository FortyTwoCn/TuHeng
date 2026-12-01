import type { ReconstructedSolid3D } from '@tuheng/geometry-core';
import { dot, type Point3 } from './scene-camera';
import {
  shellOpacity,
  translucentHighlightOpacity,
  type SolidView,
  type SolidStyle,
} from './solid-view';

const vertexSource = `
attribute vec3 position;
attribute vec3 normal;
uniform mat4 camera;
varying float light;
void main() {
  gl_Position = camera * vec4(position, 1.0);
  light = max(dot(normal, vec3(0.38,0.47,0.79)), 0.0);
}`;
const fragmentSource = `
precision mediump float;
varying float light;
uniform vec4 ink;
uniform vec3 tone;
uniform float lightRange;
uniform float material;
void main() {
  float l = clamp(tone.z + light * lightRange, 0.0, 1.0);
  vec3 hue = clamp(abs(mod(tone.x*6.0 + vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
  vec3 rgb = l + tone.y*(hue-0.5)*(1.0-abs(2.0*l-1.0));
  gl_FragColor = vec4(mix(ink.rgb,rgb,material),ink.a);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw Error('无法分配着色器');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    throw Error('着色器编译失败');
  }
  return shader;
}
function colorHex(value: string) {
  const bytes = value
    .slice(1)
    .match(/../g)!
    .map((n) => parseInt(n, 16) / 255);
  return [bytes[0], bytes[1], bytes[2], bytes[3] ?? 1] as const;
}
const hsl = (value: string) =>
  value.split(/\s+/).map((n, i) => parseFloat(n) / (i === 0 ? 360 : 100));

/** A retained, depth-enabled offscreen canvas. The visible 2D canvas composites it with annotation layers. */
export function createSolidGL(canvas: HTMLCanvasElement, solid: ReconstructedSolid3D) {
  let context: WebGLRenderingContext | null;
  try {
    context = canvas.getContext('webgl', {
      depth: true,
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
    });
  } catch {
    return;
  }
  if (!context || !context.getContextAttributes()?.depth) return;
  const gl = context;
  const program = gl.createProgram(),
    buffer = gl.createBuffer();
  const release = () => {
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
  if (!program || !buffer) {
    release();
    return;
  }
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ] as const) {
      const shader = compile(gl, type, source);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('无法链接实体渲染程序');
    gl.useProgram(program);
    const origin = solid.bounds.min;
    const data: number[] = [],
      ranges: { start: number; count: number }[] = [];
    function vertex(id: number, n: Point3) {
      const p = solid.vertices[id];
      data.push(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2], ...n);
    }
    for (const surface of solid.surfaces) {
      const start = data.length / 6;
      for (const i of surface.triangleIndices)
        for (const id of solid.triangles[i]) {
          let n = surface.normal ?? solid.normals[i];
          if (surface.cylinder) {
            const { origin, direction } = surface.cylinder,
              p = solid.vertices[id];
            const delta = p.map((v, k) => v - origin[k]) as Point3;
            const along = dot(delta, direction),
              radial = delta.map((v, k) => v - along * direction[k]) as Point3;
            const len = Math.hypot(...radial);
            if (len > 1e-8)
              n = radial.map((v) => (v * (dot(radial, n) < 0 ? -1 : 1)) / len) as Point3;
          }
          vertex(id, n);
        }
      ranges.push({ start, count: data.length / 6 - start });
    }
    const edgeStart = data.length / 6;
    for (const {
      vertices: [a, b],
    } of solid.surfaceEdges) {
      vertex(a, [0, 0, 0]);
      vertex(b, [0, 0, 0]);
    }
    const edgeCount = data.length / 6 - edgeStart;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (const [name, offset] of [
      ['position', 0],
      ['normal', 12],
    ] as const) {
      const attr = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(attr);
      gl.vertexAttribPointer(attr, 3, gl.FLOAT, false, 24, offset);
    }
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const camera = uniform('camera'),
      ink = uniform('ink'),
      tone = uniform('tone'),
      range = uniform('lightRange'),
      material = uniform('material');
    return {
      release,
      draw(view: SolidView, style: SolidStyle, width: number, height: number) {
        if (gl.isContextLost()) return false;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        gl.viewport(0, 0, width, height);
        const { right, up, toward, scale, depthExtent, center } = view;
        const axes = [right, up, toward],
          factors = [(2 * scale) / view.width, (2 * scale) / view.height, -1.8 / depthExtent];
        const delta = origin.map((v, i) => v - center[i]) as Point3;
        const matrix = new Float32Array(16);
        for (const [row, axis] of axes.entries()) {
          for (let k = 0; k < 3; k++) matrix[k * 4 + row] = axis[k] * factors[row];
          matrix[12 + row] = dot(delta, axis) * factors[row];
        }
        matrix[15] = 1;
        gl.uniformMatrix4fv(camera, false, matrix);
        gl.depthMask(true);
        gl.clearColor(0, 0, 0, 0);
        gl.clearDepth(1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const colors = style.palette.solid,
          highlight = hsl(colors.highlight);
        const translucent = style.transparent && !style.wireframe;
        const allTriangles = () => gl.drawArrays(gl.TRIANGLES, 0, edgeStart);
        function prepareDepth(draw: () => void) {
          gl.enable(gl.POLYGON_OFFSET_FILL);
          gl.polygonOffset(1, 1);
          gl.depthMask(true);
          gl.depthFunc(gl.LESS);
          gl.colorMask(false, false, false, false);
          gl.clear(gl.DEPTH_BUFFER_BIT);
          draw();
          gl.colorMask(true, true, true, true);
          gl.depthMask(false);
          gl.depthFunc(gl.EQUAL);
        }
        function shell(back: boolean) {
          gl.enable(gl.CULL_FACE);
          gl.cullFace(back ? gl.FRONT : gl.BACK);
          prepareDepth(allTriangles);
          gl.uniform1f(material, 1);
          const base = hsl(back ? colors.back : colors.front);
          for (const [i, { start, count }] of ranges.entries()) {
            const selected = !translucent && style.highlighted.has(i);
            if (style.wireframe && !selected) continue;
            const color = selected ? highlight : base;
            gl.uniform3f(tone, color[0], color[1], selected ? color[2] : colors.lightness / 100);
            gl.uniform1f(range, selected ? 0 : colors.lightRange / 100);
            gl.uniform4f(ink, 0, 0, 0, shellOpacity(style, back));
            gl.drawArrays(gl.TRIANGLES, start, count);
          }
          gl.disable(gl.POLYGON_OFFSET_FILL);
          gl.disable(gl.CULL_FACE);
        }
        if (translucent) shell(true);
        shell(false);
        if (translucent && style.highlighted.size) {
          // Blend one selected fragment per pixel, including surfaces inside the shell.
          const selection = () => {
            for (const id of style.highlighted) {
              const { start, count } = ranges[id];
              gl.drawArrays(gl.TRIANGLES, start, count);
            }
          };
          prepareDepth(selection);
          gl.uniform3f(tone, highlight[0], highlight[1], highlight[2]);
          gl.uniform1f(range, 0);
          gl.uniform4f(ink, 0, 0, 0, translucentHighlightOpacity);
          selection();
          gl.enable(gl.CULL_FACE);
          gl.cullFace(gl.BACK);
          prepareDepth(allTriangles);
          gl.disable(gl.CULL_FACE);
          gl.disable(gl.POLYGON_OFFSET_FILL);
        }
        gl.uniform1f(material, 0);
        const [r, g, b, alpha] = colorHex(
          style.wireframe ? colors.wire : style.transparent ? colors.translucentEdge : colors.edge,
        );
        if (style.transparent || style.wireframe) {
          gl.depthFunc(gl.GREATER);
          gl.uniform4f(ink, r, g, b, style.wireframe ? 0.48 : 0.31);
          gl.drawArrays(gl.LINES, edgeStart, edgeCount);
        }
        gl.depthFunc(gl.LEQUAL);
        gl.uniform4f(ink, r, g, b, alpha);
        gl.drawArrays(gl.LINES, edgeStart, edgeCount);
        return true;
      },
    };
  } catch {
    release();
    return;
  }
}
