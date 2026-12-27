import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl';

export interface Column { lon: number; lat: number; /** 화면에서의 높이와 굵기(px) */ height: number; radius: number; color: string }

const SIDES = 24;
/** 도시가 한 점처럼 작게 보일 때는 기둥도 작게 그린다. */
export const columnScale = (zoom: number) => Math.min(1, Math.max(0.4, 0.4 + (zoom - 7) * 0.15));
/** 크기를 화면 px로 정하므로 지도를 확대하는 동안에도 기둥이 커지지 않는다. */
const VERTEX = `#version 300 es
layout(location=0) in vec4 shape;
layout(location=1) in vec2 place;
layout(location=2) in vec2 size;
layout(location=3) in vec3 paint;
uniform mat4 u_matrix;
uniform float u_pixel;
out vec3 v_color;
void main() {
  gl_Position = u_matrix * vec4(place + shape.xy * size.x * u_pixel, shape.z * size.y * u_pixel, 1.0);
  // 옆면은 한쪽을 어둡게, 윗면은 밝게 해서 둥글게 보이게 한다.
  v_color = paint * (shape.w > 0.5 ? 1.12 : 0.82 + 0.16 * shape.x) * (0.75 + 0.25 * shape.z);
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 v_color;
out vec4 color;
void main() { color = vec4(min(v_color, 1.0) * 0.85, 0.85); }`;

/** 놀거리 빛기둥 */
export class ColumnLayer implements CustomLayerInterface {
  readonly id = 'columns';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  private gl!: WebGL2RenderingContext;
  private map!: GlMap;
  private program!: WebGLProgram;
  private vao!: WebGLVertexArrayObject;
  private data!: WebGLBuffer;
  private count = 0;
  private anchor: [number, number] = [0, 0];

  onAdd(map: GlMap, context: WebGLRenderingContext | WebGL2RenderingContext): void {
    const gl = (this.gl = context as WebGL2RenderingContext), program = (this.program = gl.createProgram()!);
    this.map = map;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? '셰이더 오류');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    const shape: number[] = [], at = (i: number) => [Math.cos((i / SIDES) * 2 * Math.PI), Math.sin((i / SIDES) * 2 * Math.PI)];
    for (let i = 0; i < SIDES; i++) {
      const [a, b] = at(i), [c, d] = at(i + 1);
      shape.push(a, b, 0, 0, c, d, 0, 0, a, b, 1, 0, c, d, 0, 0, c, d, 1, 0, a, b, 1, 0, 0, 0, 1, 1, a, b, 1, 1, c, d, 1, 1);
    }
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.data = gl.createBuffer()!);
    for (const [index, length, offset] of [[1, 2, 0], [2, 2, 8], [3, 3, 16]]) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, length, gl.FLOAT, false, 28, offset);
      gl.vertexAttribDivisor(index, 1);
    }
    gl.bindVertexArray(null);
  }

  set(columns: Column[]): void {
    this.count = columns.length;
    const spots = columns.map((c) => MercatorCoordinate.fromLngLat([c.lon, c.lat]));
    if (spots.length) this.anchor = [spots[0].x, spots[0].y];
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.data);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(columns.flatMap((c, i) => {
      const paint = parseInt(c.color.slice(1), 16);
      return [spots[i].x - this.anchor[0], spots[i].y - this.anchor[1], c.radius, c.height, (paint >> 16) / 255, ((paint >> 8) & 255) / 255, (paint & 255) / 255];
    })), gl.DYNAMIC_DRAW);
    this.map.triggerRepaint();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, input: CustomRenderMethodInput): void {
    if (!this.count) return;
    const { gl, program } = this, m = input.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>, [x, y] = this.anchor, matrix = Float32Array.from(m);
    // 원점을 옮겨 확대했을 때 좌표가 떨리지 않게 한다.
    for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * x + m[4 + i] * y + m[12 + i];
    gl.useProgram(program);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, 'u_matrix'), false, matrix);
    gl.uniform1f(gl.getUniformLocation(program, 'u_pixel'), columnScale(this.map.getZoom()) / (512 * 2 ** this.map.getZoom()));
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    // 깊이만 먼저 그려 비치는 기둥의 뒷면이 겹쳐 보이지 않게 한다.
    gl.colorMask(false, false, false, false);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, SIDES * 9, this.count);
    gl.colorMask(true, true, true, true);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, SIDES * 9, this.count);
    gl.bindVertexArray(null);
  }
}
