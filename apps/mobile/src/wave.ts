import type { CustomLayerInterface, CustomRenderMethodInput, Map as GlMap } from 'maplibre-gl';
import type { Found } from './protocol';
import { tone, type Theme } from './theme';

const VERTEX = `#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec4 ends;
layout(location=2) in vec3 info;
uniform mat4 u_matrix;
uniform vec2 u_size;
uniform float u_width;
out float v_time;
out float v_side;
out float v_rank;
const float NEAR = 1.0;
void main() {
  vec4 a = u_matrix * vec4(ends.xy, 0.0, 1.0);
  vec4 b = u_matrix * vec4(ends.zw, 0.0, 1.0);
  // 3D로 기울이면 선의 한쪽이 카메라 뒤로 갈 수 있다. 앞에 있는 부분만 남긴다.
  float from = 0.0, to = 1.0;
  if (a.w < NEAR && b.w < NEAR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.w < NEAR) from = (NEAR - a.w) / (b.w - a.w);
  if (b.w < NEAR) to = (NEAR - a.w) / (b.w - a.w);
  vec4 whole = b - a;
  b = a + whole * to;
  a = a + whole * from;
  vec2 d = (b.xy / b.w - a.xy / a.w) * u_size;
  float len = length(d);
  vec2 n = len > 0.0 ? vec2(-d.y, d.x) / len : vec2(0.0);
  vec4 p = mix(a, b, corner.x);
  p.xy += n * corner.y * u_width * (0.45 + info.z) / u_size * p.w;
  gl_Position = p;
  v_time = mix(info.x, info.y, mix(from, to, corner.x));
  v_side = corner.y;
  v_rank = info.z;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 u_color;
uniform float u_now;
uniform float u_tail;
uniform float u_rest;
uniform bool u_light;
in float v_time;
in float v_side;
in float v_rank;
out vec4 color;
void main() {
  float age = u_now - v_time;
  if (age < 0.0) discard;
  float edge = 1.0 - v_side * v_side;
  float front = exp(-age / u_tail);
  float strength = edge * (front * 0.85 + u_rest * (0.25 + v_rank));
  color = vec4(u_light ? 1.0 - (1.0 - u_color) * min(strength, 1.0) : u_color * strength, 1.0);
}`;

/** 사람마다 다른 색을 도착시간 순서로 그린다. 어두운 지도에서는 빛을 더해 겹친 곳이 희어지고, 밝은 지도에서는 물감처럼 곱해 겹친 곳이 진해진다. */
export class WaveLayer implements CustomLayerInterface {
  readonly id = 'wave';
  readonly type = 'custom' as const;
  private gl!: WebGL2RenderingContext;
  private map!: GlMap;
  private program!: WebGLProgram;
  private corner!: WebGLBuffer;
  private people: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number; color: string }[] = [];
  private theme: Theme = 'dark';
  private anchor: [number, number] = [0, 0];
  private until = 1;
  now = 0;
  rest = 0.3;
  /** 다른 길을 보는 동안 빛을 숨긴다. */
  hidden = false;

  onAdd(map: GlMap, context: WebGLRenderingContext | WebGL2RenderingContext): void {
    const gl = (this.gl = context as WebGL2RenderingContext);
    this.map = map;
    const program = (this.program = gl.createProgram()!);
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? '셰이더 오류');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    this.corner = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corner);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  }

  show(found: Found, colors: string[]): void {
    this.clear();
    const gl = this.gl;
    this.anchor = found.anchor;
    this.until = found.until;
    this.people = found.waves.map((data, i) => {
      const vao = gl.createVertexArray()!, buffer = gl.createBuffer()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corner);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 28, 16);
      gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null);
      return { vao, buffer, count: data.length / 7, color: colors[i] };
    });
  }

  paint(theme: Theme): void {
    this.theme = theme;
    this.map?.triggerRepaint();
  }

  clear(): void {
    for (const p of this.people) {
      this.gl.deleteVertexArray(p.vao);
      this.gl.deleteBuffer(p.buffer);
    }
    this.people = [];
    this.map?.triggerRepaint();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, input: CustomRenderMethodInput): void {
    if (!this.people.length || this.hidden) return;
    const gl = this.gl, m = input.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>, [x, y] = this.anchor;
    // 원점을 옮겨 확대했을 때 좌표가 떨리지 않게 한다.
    const matrix = Float32Array.from(m);
    for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * x + m[4 + i] * y + m[12 + i];
    const at = (name: string) => gl.getUniformLocation(this.program, name);
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(at('u_matrix'), false, matrix);
    gl.uniform2f(at('u_size'), gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(at('u_width'), (1.1 + Math.max(0, this.map.getZoom() - 9) * 0.35) * devicePixelRatio);
    gl.uniform1f(at('u_now'), this.now);
    gl.uniform1f(at('u_tail'), this.until * 0.07);
    gl.uniform1f(at('u_rest'), this.rest);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    const light = this.theme === 'light';
    gl.uniform1i(at('u_light'), +light);
    if (light) gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE); else gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    for (const p of this.people) {
      const c = parseInt(tone(p.color, this.theme).slice(1), 16);
      gl.uniform3f(at('u_color'), (c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
      gl.bindVertexArray(p.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, p.count);
    }
    gl.bindVertexArray(null);
  }
}
