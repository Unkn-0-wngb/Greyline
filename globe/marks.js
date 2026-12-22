import { program } from './earth.js';
import { shapes } from './glyphs.js';
import { turnLeft, decay } from './motion.js';

const rad = Math.PI / 180;
const cell = 96;
const cols = 4;
const unit = 3;
const spread = 4;
const stride = 18;
export const glyphs = Object.fromEntries(Object.keys(shapes).map((k, i) => [k, i]));

const vert = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aVel;
layout(location = 2) in vec3 aOff;
layout(location = 3) in vec4 aTurn;
layout(location = 4) in vec4 aLook;
layout(location = 5) in vec4 aTint;
uniform vec4 uRot;
uniform vec3 uDisc;
uniform vec2 uHalf;
uniform vec4 uTime;
uniform vec4 uSize;
uniform float uZoom;
uniform int uTail;
out vec2 vAt;
out vec2 vPx;
flat out vec4 vTint;
flat out vec4 vLook;
flat out float vDot;

vec3 view(vec3 p) {
  float a = p.x * uRot.x + p.y * uRot.y;
  return vec3(uRot.z * a + uRot.w * p.z, p.y * uRot.x - p.x * uRot.y, uRot.z * p.z - uRot.w * a);
}

void main() {
  vec3 p = normalize(aPos + aVel * uTime.x + aOff * uTime.y);
  vec3 v = view(p);
  float state = aLook.w;
  bool picked = state == 1.0;
  float up = aTurn.z;
  float fade = up > 1.0 ? (v.x < 0.0 ? (length(v.yz) * up < 1.0 ? 0.0 : 0.6) : 1.0) : smoothstep(0.02, 0.16, v.x);
  fade *= picked ? 1.0 : smoothstep(aLook.z - 0.12, aLook.z + 0.12, uZoom);
  vec2 c = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;
  if (fade <= 0.004) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }

  vec2 f = vec2(0.0, 1.0);
  vec2 g = vec2(1.0, 0.0);
  if (aTurn.x > -900.0) {
    float h = state == 3.0 ? uTime.w * 9.0 : aTurn.x + aTurn.y * uTime.z;
    vec3 e = normalize(vec3(-p.y, p.x + 1e-6, 0.0));
    vec3 d = cross(p, e) * cos(h) + e * sin(h);
    f = view(d).yz;
    g = view(cross(d, p)).yz;
    f = mix(f / max(length(f), 0.001), f, 0.6);
    g = mix(g / max(length(g), 0.001), g, 0.6);
  }
  float size = aLook.x * uSize.x;
  float glyph = uSize.z;
  if (picked) { size = max(size * 1.2, 24.0 * uSize.w); glyph = 1.0; }
  if (state == 2.0) { size = max(size, 18.0 * uSize.w); glyph = 1.0; }
  vec2 mid = v.yz * up * uDisc.z;
  vec2 at;
  if (uTail == 1) {
    float t = float(gl_VertexID / 2);
    at = mid - f * (size * 0.3 + t * aTurn.w * size) + normalize(g) * c.x * (0.7 + 0.5 * uSize.w);
    vAt = vec2(t, c.x);
    fade *= aTurn.w > 0.0 ? glyph : 0.0;
  } else {
    vDot = uSize.y * uSize.w * aLook.x;
    float half_ = mix(vDot + 2.0, size * ${(cell / unit / 48).toFixed(4)}, glyph);
    at = mid + (g * c.x + f * c.y) * half_;
    vPx = c * half_;
    vAt = c;
  }
  vTint = vec4(aTint.rgb, aTint.a * fade);
  vLook = vec4(size / 24.0, aLook.y, state, glyph);
  gl_Position = vec4((at + uDisc.xy) / uHalf, 0.0, 1.0);
}`;

const frag = `#version 300 es
precision highp float;
precision highp int;
in vec2 vAt;
in vec2 vPx;
flat in vec4 vTint;
flat in vec4 vLook;
flat in float vDot;
uniform sampler2D uAtlas;
uniform vec4 uTime;
uniform vec4 uSize;
uniform vec2 uGrid;
uniform int uTail;
out vec4 o;
void main() {
  if (uTail == 1) {
    float a = vTint.a * pow(1.0 - vAt.x, 1.5) * (1.0 - vAt.y * vAt.y) * 0.5;
    o = vec4(mix(vTint.rgb, vec3(1.0), 0.5) * a, a);
    return;
  }
  vec2 tile = vec2(mod(vLook.y, uGrid.x), floor(vLook.y / uGrid.x));
  float d = (texture(uAtlas, (tile + vec2(vAt.x, -vAt.y) * 0.5 + 0.5) / uGrid).r - 0.5) * ${(spread * 2).toFixed(1)} * vLook.x;
  float w = uSize.w;
  float fill = clamp(d + 0.5, 0.0, 1.0);
  float line = clamp(d + 0.5 + w, 0.0, 1.0);
  float r = length(vPx);
  float spot = clamp(vDot - r + 0.5, 0.0, 1.0);
  fill = mix(spot, fill, vLook.w);
  line = mix(clamp(vDot + w - r + 0.5, 0.0, 1.0) * 0.45, line, vLook.w);
  vec4 c = vec4(vTint.rgb * fill, fill) + vec4(0.012, 0.027, 0.05, 1.0) * max(line - fill, 0.0) * 0.72;
  if (vLook.z == 1.0 || vLook.z == 2.0) {
    float beat = 0.5 + 0.5 * sin(uTime.w * (vLook.z == 1.0 ? 4.2 : 7.0));
    vec3 ink = vLook.z == 1.0 ? vec3(1.0) : vec3(1.0, 0.24, 0.2);
    float ring = clamp(d + 0.5 + w * (1.5 + beat * 0.9), 0.0, 1.0) - fill;
    float glow = smoothstep(-${(spread * 0.95).toFixed(2)} * vLook.x, 0.0, d) * (0.2 + 0.35 * beat);
    float a = max(ring * (0.7 + 0.3 * beat), glow * (1.0 - fill));
    c = vec4(vTint.rgb * fill, fill) + vec4(ink * a, a);
  }
  o = c * vTint.a;
}`;

const lampVert = `#version 300 es
layout(location = 0) in vec4 aCity;
uniform vec4 uRot;
uniform vec3 uDisc;
uniform vec2 uHalf;
uniform vec3 uSun;
uniform vec2 uLook;
out float vA;
void main() {
  float a = aCity.x * uRot.x + aCity.y * uRot.y;
  float x = uRot.z * a + uRot.w * aCity.z;
  vA = smoothstep(0.06, -0.14, dot(aCity.xyz, uSun)) * smoothstep(0.03, 0.2, x) * uLook.x;
  gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 0.0, 1.0) : vec4((vec2(aCity.y * uRot.x - aCity.x * uRot.y, uRot.z * aCity.z - uRot.w * a) * uDisc.z + uDisc.xy) / uHalf, 0.0, 1.0);
  gl_PointSize = aCity.w * uLook.y;
}`;

const lampFrag = `#version 300 es
precision highp float;
in float vA;
out vec4 o;
void main() {
  float d = length(gl_PointCoord * 2.0 - 1.0);
  float a = (smoothstep(0.34, 0.1, d) * 0.9 + pow(max(0.0, 1.0 - d), 2.0) * 0.3) * vA;
  o = vec4(vec3(1.0, 0.8, 0.5) * a, a * 0.3);
}`;

function pass(g, o, step, n, f, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 0; q < n; q++) f[q] = g[o + q * step];
  for (let q = 1, s = 0; q < n; q++) {
    do {
      const r = v[k];
      s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    v[++k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  for (let q = 0, i = 0; q < n; q++) {
    while (z[i + 1] < q) i++;
    g[o + q * step] = f[v[i]] + (q - v[i]) ** 2;
  }
}

function drawAtlas() {
  const names = Object.keys(shapes);
  const rows = Math.ceil(names.length / cols);
  const W = cell * cols;
  const out = new Uint8Array(W * cell * rows);
  const pen = new OffscreenCanvas(cell, cell).getContext('2d', { willReadFrequently: true });
  const far = new Float64Array(cell * cell);
  const near = new Float64Array(cell * cell);
  const f = new Float64Array(cell), v = new Uint16Array(cell), z = new Float64Array(cell + 1);
  names.forEach((name, i) => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, cell, cell);
    pen.setTransform(unit, 0, 0, unit, cell / 2, cell / 2);
    pen.fill(new Path2D(shapes[name]));
    const px = pen.getImageData(0, 0, cell, cell).data;
    for (let k = 0; k < cell * cell; k++) {
      const a = px[k * 4 + 3] / 255;
      far[k] = a === 1 ? 0 : a === 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2;
      near[k] = a === 1 ? 1e20 : a === 0 ? 0 : Math.max(0, a - 0.5) ** 2;
    }
    for (const g of [far, near]) {
      for (let x = 0; x < cell; x++) pass(g, x, cell, cell, f, v, z);
      for (let y = 0; y < cell; y++) pass(g, y * cell, 1, cell, f, v, z);
    }
    const ox = (i % cols) * cell;
    const oy = Math.floor(i / cols) * cell;
    for (let k = 0; k < cell * cell; k++) {
      const d = Math.sqrt(near[k]) - Math.sqrt(far[k]);
      out[(oy + Math.floor(k / cell)) * W + ox + (k % cell)] = Math.max(0, Math.min(255, 127.5 + (d / (spread * unit)) * 127.5));
    }
  });
  return { out, W, H: cell * rows, rows };
}

export function tint(hex, alpha = 1) {
  const n = parseInt(hex.slice(1), 16);
  return ((Math.round(alpha * 255) << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
}

export function createMarks(canvas, globe) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => location.reload());
  const main = program(gl, vert, frag);
  const lamp = program(gl, lampVert, lampFrag);
  const { out, W, H, rows } = drawAtlas();
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, W, H, 0, gl.RED, gl.UNSIGNED_BYTE, out);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3);
  gl.useProgram(main.p);
  gl.uniform2f(main.at.uGrid, cols, rows);

  const layers = [];

  function layer() {
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let from = 0;
    [3, 3, 3, 4, 4].forEach((n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, from);
      gl.vertexAttribDivisor(i, 1);
      from += n * 4;
    });
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, stride * 4, from);
    gl.vertexAttribDivisor(5, 1);
    gl.bindVertexArray(null);

    let room = 1024;
    let data = new Float32Array(room * stride);
    let ink = new Uint32Array(data.buffer);
    const l = { vao, count: 0, since: 0, size: 10, dot: 1.2, glyph: 0, tails: false, show: true };

    l.begin = now => {
      l.count = 0;
      l.since = now;
    };
    l.add = (m, size, shape, colour, tail = 0, zoom = -1, state = 0, height = 1) => {
      if (l.count === room) {
        room *= 2;
        const more = new Float32Array(room * stride);
        more.set(data);
        data = more;
        ink = new Uint32Array(data.buffer);
      }
      const now = l.since;
      const i = l.count++ * stride;
      const dt = m.limit ? Math.min(m.limit, Math.max(0, now - m.t)) / 1000 : 0;
      data[i] = m.x + (m.vx || 0) * dt;
      data[i + 1] = m.y + (m.vy || 0) * dt;
      data[i + 2] = m.z + (m.vz || 0) * dt;
      const go = m.limit && now - m.t < m.limit;
      data[i + 3] = go ? m.vx : 0;
      data[i + 4] = go ? m.vy : 0;
      data[i + 5] = go ? m.vz : 0;
      const k = m.ot ? Math.exp((m.ot - now) / decay.slide) : 0;
      data[i + 6] = k ? m.ox * k : 0;
      data[i + 7] = k ? m.oy * k : 0;
      data[i + 8] = k ? m.oz * k : 0;
      const flat = m.hdg === undefined || m.hdg === null;
      data[i + 9] = flat ? -1000 : m.hdg * rad;
      data[i + 10] = flat ? 0 : turnLeft(m, now) * rad;
      data[i + 11] = height;
      data[i + 12] = tail;
      data[i + 13] = size;
      data[i + 14] = shape;
      data[i + 15] = zoom;
      data[i + 16] = state;
      ink[i + 17] = colour;
    };
    l.end = () => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, l.count * stride), gl.DYNAMIC_DRAW);
    };
    layers.push(l);
    return l;
  }

  let towns = 0;
  const townVao = gl.createVertexArray();
  function loadTowns() {
    const list = globe.cities.filter(c => c.pop > 1e5);
    if (!list.length) return;
    const d = new Float32Array(list.length * 4);
    list.forEach((c, i) => d.set([...c.v, 4 + Math.log10(c.pop / 1e5) * 5.5], i * 4));
    gl.bindVertexArray(townVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    towns = list.length;
  }

  function draw(now, lights) {
    if (gl.isContextLost()) return;
    const { mx, dpr, view } = globe;
    const halfW = canvas.width / 2;
    const halfH = canvas.height / 2;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (lights > 0.01 && view.z < 4.5) {
      if (!towns) loadTowns();
      const s = globe.sunVector();
      gl.useProgram(lamp.p);
      gl.uniform4f(lamp.at.uRot, mx.c, mx.s, mx.cp, mx.sp);
      gl.uniform3f(lamp.at.uDisc, 0, 0, mx.R * dpr);
      gl.uniform2f(lamp.at.uHalf, halfW, halfH);
      gl.uniform3f(lamp.at.uSun, s[0], s[1], s[2]);
      gl.uniform2f(lamp.at.uLook, lights, dpr * (1 + view.z * 0.35));
      gl.bindVertexArray(townVao);
      gl.drawArrays(gl.POINTS, 0, towns);
    }

    gl.useProgram(main.p);
    gl.uniform4f(main.at.uRot, mx.c, mx.s, mx.cp, mx.sp);
    gl.uniform3f(main.at.uDisc, 0, 0, mx.R * dpr);
    gl.uniform2f(main.at.uHalf, halfW, halfH);
    gl.uniform1f(main.at.uZoom, view.z);
    for (const l of layers) {
      if (!l.show || !l.count) continue;
      const dt = now - l.since;
      gl.uniform4f(main.at.uTime, dt / 1000, Math.exp(-dt / decay.slide), Math.exp(-dt / decay.swing), (now / 1000) % 3600);
      gl.uniform4f(main.at.uSize, l.size * dpr, l.dot, l.glyph, dpr);
      gl.bindVertexArray(l.vao);
      if (l.tails && l.glyph > 0.01) {
        gl.uniform1i(main.at.uTail, 1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l.count);
      }
      gl.uniform1i(main.at.uTail, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l.count);
    }
    gl.bindVertexArray(null);
  }

  return { layer, draw };
}
