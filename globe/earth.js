import { proxy } from './util.js';

const rad = Math.PI / 180;
const base = 2;
const maxLevel = 14;
const grid = 16;
const verts = (grid + 1) * (grid + 1);
const perTile = grid * grid * 6;
const starCount = 2200;

const sources = {
  eox: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`,
  esri: (z, x, y) => `${proxy}/esri/${z}/${y}/${x}`,
  night: (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_CityLights_2012/default/2012-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpg`,
};

const groundVert = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
uniform vec4 uRot;
uniform vec2 uScale;
uniform highp sampler2D uInfo;
out vec3 vPos;
out vec2 vUV;
out vec2 vNightUV;
flat out vec3 vTile;
void main() {
  int slot = gl_VertexID / ${verts};
  vec4 a = texelFetch(uInfo, ivec2(slot, 0), 0);
  vec4 b = texelFetch(uInfo, ivec2(slot, 1), 0);
  float f = aPos.x * uRot.x + aPos.y * uRot.y;
  vPos = aPos;
  vUV = aUV;
  vNightUV = b.xy + aUV * b.z;
  vTile = vec3(float(slot), a.x, a.y);
  float back = uRot.z * f + uRot.w * aPos.z;
  gl_Position = vec4((aPos.y * uRot.x - aPos.x * uRot.y) * uScale.x, (uRot.z * aPos.z - uRot.w * f) * uScale.y, back < -0.06 ? 2.0 : 0.0, 1.0);
}`;

const groundFrag = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 vPos;
in vec2 vUV;
in vec2 vNightUV;
flat in vec3 vTile;
uniform sampler2DArray uDay;
uniform sampler2DArray uNight;
uniform sampler2D uClouds;
uniform vec3 uSun;
uniform vec3 uSunView;
uniform vec3 uDisc;
uniform vec4 uMix;
uniform float uNear;
uniform float uLod;
out vec4 o;

float cloudAt(vec3 n, float lod) {
  vec2 g = vec2(atan(n.y, n.x) * 0.15915494 + 0.5, 0.5 - asin(clamp(n.z, -1.0, 1.0)) * 0.31830989);
  return textureLod(uClouds, g, lod).r;
}

void main() {
  vec2 q = (gl_FragCoord.xy - uDisc.xy) / uDisc.z;
  float r = length(q);
  float edge = clamp((1.0 - r) * uDisc.z, 0.0, 1.0);
  if (edge <= 0.0) discard;
  float depth = sqrt(max(0.0, 1.0 - r * r));
  vec3 n = normalize(vPos);
  float mu = dot(n, uSun);

  vec3 c = texture(uDay, vec3(vUV, vTile.x)).rgb;
  float water = smoothstep(0.05, 0.16, c.b - c.r) * (1.0 - smoothstep(0.35, 0.7, c.g));
  float grey = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(grey), c, mix(1.12, 0.94, uNear));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  c = mix(c, c * vec3(0.5, 0.68, 0.9), water * 0.85 * (1.0 - uNear));
  vec3 ground = c * c;

  float low = smoothstep(-0.03, 0.3, mu);
  vec3 sun = mix(vec3(1.0, 0.34, 0.1), vec3(1.0, 0.97, 0.92), low);
  float day = mix(pow(clamp(mu, 0.0, 1.0), 0.62), smoothstep(-0.04, 0.2, mu), uNear);
  vec3 dark = mix(vec3(0.06, 0.092, 0.19), vec3(0.26, 0.32, 0.5), uNear);
  vec3 dusk = vec3(0.05, 0.1, 0.22) * smoothstep(-0.3, 0.05, mu);
  vec3 light = sun * day * 1.42 + dark + dusk;

  float cover = 0.0;
  if (uMix.x > 0.004) {
    float lod = uLod + 0.8 * log2(1.0 / max(depth, 0.12));
    cover = cloudAt(n, lod) * uMix.x;
    vec3 toward = uSun - n * mu;
    float shade = cloudAt(normalize(n + toward * 0.011 / max(mu, 0.3)), lod + 0.6) * uMix.x;
    light -= sun * day * 0.8 * shade * (1.0 - cover);
  }
  vec3 lin = ground * light;

  if (uMix.z > 0.004) {
    vec3 h = normalize(uSunView + vec3(1.0, 0.0, 0.0));
    float s = max(dot(vec3(depth, q), h), 0.0);
    lin += sun * (pow(s, 420.0) * 0.3 + pow(s, 70.0) * 0.1 + pow(s, 12.0) * 0.022) * water * low * uMix.z;
  }

  lin = mix(lin, sun * (day * 1.08) + vec3(0.016, 0.024, 0.046) + dusk * 0.5, cover * 0.94);

  if (vTile.z >= 0.0 && uMix.y > 0.004) {
    vec3 lamp = max(texture(uNight, vec3(vNightUV, vTile.z)).rgb - vec3(0.1, 0.07, 0.22), 0.0) * vec3(1.2, 1.05, 1.12);
    lamp *= lamp;
    float gone = smoothstep(0.03, -0.12, mu);
    float street = mix(1.0, 0.08 + 5.2 * grey * grey, uNear);
    lin += lamp * street * mix(1.7, 0.62, uNear) * gone * uMix.y * (1.0 - cover * 0.8);
  }

  float rim = 1.0 - depth;
  float lit = smoothstep(-0.16, 0.36, mu);
  vec3 sky = mix(vec3(0.95, 0.34, 0.1), vec3(0.15, 0.4, 0.95), smoothstep(-0.1, 0.22, mu));
  lin += sky * (0.012 + 0.62 * rim * rim * rim) * lit * (1.0 - 0.8 * uNear);
  lin += vec3(0.01, 0.02, 0.05) * pow(rim, 3.0);
  lin = lin / (1.0 + lin * 0.16);

  float a = vTile.y * edge * uMix.w;
  o = vec4(sqrt(lin) * a, a);
}`;

const skyVert = `#version 300 es
const vec2 p[4] = vec2[4](vec2(-1, -1), vec2(1, -1), vec2(-1, 1), vec2(1, 1));
void main() { gl_Position = vec4(p[gl_VertexID], 0.0, 1.0); }`;

const airFrag = `#version 300 es
precision highp float;
uniform vec3 uSunView;
uniform vec3 uDisc;
uniform float uSat;
out vec4 o;
void main() {
  vec2 q = (gl_FragCoord.xy - uDisc.xy) / uDisc.z;
  float r = length(q);
  float inside = clamp((1.0 - r) * uDisc.z + 0.5, 0.0, 1.0);
  float up = max(r - 1.0, 0.0);
  vec2 d = q / max(r, 0.001);
  float lit = dot(d, uSunView.yz);
  float day = smoothstep(-0.3, 0.34, lit);
  day *= day;
  vec3 tint = mix(vec3(0.95, 0.36, 0.12), vec3(0.15, 0.4, 0.95), smoothstep(-0.12, 0.2, lit));
  float thin = exp(-up * 70.0);
  float wide = exp(-up * 15.0);
  vec3 glow = tint * (thin * 0.6 + wide * 0.075) * day + vec3(0.01, 0.02, 0.05) * thin;
  float behind = smoothstep(0.1, -0.7, uSunView.x);
  glow += vec3(1.0, 0.72, 0.44) * pow(max(lit, 0.0), 7.0) * behind * (thin * 1.1 + exp(-up * 9.0) * 0.2);
  glow *= mix(0.3, 1.0, uSat);
  vec3 sea = mix(vec3(0.055, 0.085, 0.13), vec3(0.018, 0.03, 0.054), smoothstep(0.1, 1.0, r));
  vec3 c = mix(sqrt(glow), sea, inside * smoothstep(1.0, 0.955, r));
  o = vec4(c, max(inside, max(c.r, max(c.g, c.b))));
}`;

const starVert = `#version 300 es
layout(location = 0) in vec4 aStar;
layout(location = 1) in vec4 aLook;
uniform vec2 uDrift;
uniform vec3 uView;
uniform float uTime;
out vec4 vColour;
void main() {
  vec2 p = fract(aStar.xy + uDrift * aStar.z);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = (1.7 + aLook.x * 3.2) * uView.x;
  float a = min(1.0, 0.2 + 1.5 * aLook.x) * (0.78 + 0.22 * sin(uTime * (0.4 + aStar.w * 1.8) + aStar.w * 40.0));
  vColour = vec4(mix(vec3(1.0, 0.84, 0.68), vec3(0.74, 0.85, 1.0), aLook.y), a * uView.y);
}`;

const starFrag = `#version 300 es
precision highp float;
in vec4 vColour;
out vec4 o;
void main() {
  float d = length(gl_PointCoord * 2.0 - 1.0);
  float a = vColour.a * smoothstep(1.0, 0.1, d);
  o = vec4(vColour.rgb * a, a);
}`;

const meteorVert = `#version 300 es
uniform vec4 uLine;
uniform vec2 uHalf;
out vec2 vAt;
void main() {
  float t = float(gl_VertexID / 2);
  float s = float(gl_VertexID % 2) * 2.0 - 1.0;
  vec2 d = normalize(uLine.zw - uLine.xy);
  vec2 p = mix(uLine.xy, uLine.zw, t) + vec2(-d.y, d.x) * s * 1.6;
  vAt = vec2(t, s);
  gl_Position = vec4(p / uHalf - 1.0, 0.0, 1.0);
  gl_Position.y = -gl_Position.y;
}`;

const meteorFrag = `#version 300 es
precision highp float;
in vec2 vAt;
uniform float uAlpha;
out vec4 o;
void main() {
  float a = uAlpha * pow(1.0 - vAt.x, 1.8) * smoothstep(1.0, 0.2, abs(vAt.y));
  o = vec4(a);
}`;

export function program(gl, vert, frag) {
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error([gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s))].join('\n'));
  }
  const at = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const name = gl.getActiveUniform(p, i).name;
    at[name] = gl.getUniformLocation(p, name);
  }
  return { p, at };
}

function tileStore(gl, unit, layers, url, keep) {
  const tiles = new Map();
  const free = Array.from({ length: layers }, (_, i) => layers - 1 - i);
  const arrived = [];
  let active = 0;
  let frame = 0;
  let gen = 0;
  const store = { onReady: null };

  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 4, gl.RGBA8, 256, 256, layers);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));

  async function read(u) {
    if (!keep) {
      const r = await fetch(u);
      if (!r.ok) throw new Error(String(r.status));
      return r.blob();
    }
    const box = await caches.open(keep);
    const hit = await box.match(u);
    if (hit) return hit.blob();
    const r = await fetch(u);
    if (!r.ok) throw new Error(String(r.status));
    box.put(u, r.clone()).catch(() => {});
    return r.blob();
  }

  async function load(t, again) {
    if (!again) t.state = 1;
    t.gen = gen;
    active++;
    try {
      const full = await createImageBitmap(await read(url(t.z, t.x, t.y)), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const small = await Promise.all([128, 64, 32].map(s => createImageBitmap(full, { resizeWidth: s, resizeHeight: s, resizeQuality: 'medium' })));
      arrived.push({ t, maps: [full, ...small] });
    } catch {
      if (!again) t.state = 0;
      t.retry = performance.now() + 20000;
    }
    active--;
  }

  function slot() {
    if (free.length) return free.pop();
    let old = null;
    for (const t of tiles.values()) if (t.state === 2 && t.z > base && t.used < frame - 2 && (!old || t.used < old.used)) old = t;
    if (!old) return -1;
    tiles.delete(old.key);
    old.state = 3;
    return old.slot;
  }

  store.get = (z, x, y) => {
    const key = z * 1e10 + y * 1e5 + x;
    let t = tiles.get(key);
    if (!t) tiles.set(key, t = { key, z, x, y, state: 0, retry: 0, slot: -1, used: 0, at: 0, up: null });
    return t;
  };

  store.parent = t => {
    if (t.z <= base) return null;
    if (!t.up || t.up.state === 3) t.up = store.get(t.z - 1, t.x >> 1, t.y >> 1);
    return t.up;
  };

  store.want = (t, now) => {
    t.used = frame;
    if (active >= 12 || now <= t.retry) return;
    if (t.state === 0) load(t);
    else if (t.state === 2 && t.gen !== gen) load(t, true);
  };

  store.renew = () => { gen++; };

  store.flush = now => {
    frame++;
    let n = 0;
    while (arrived.length && n++ < 5) {
      const { t, maps } = arrived.shift();
      const s = tiles.get(t.key) !== t ? -1 : t.state === 2 ? t.slot : slot();
      if (s >= 0) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        maps.forEach((m, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, s, m.width, m.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, m));
        t.slot = s;
        t.at = now;
        t.state = 2;
        if (store.onReady) store.onReady(t);
      } else t.state = 0;
      for (const m of maps) m.close();
    }
    if (tiles.size > layers * 6) for (const t of tiles.values()) if (t.state === 0 && t.used < frame - 600) tiles.delete(t.key);
    return n;
  };

  store.frame = () => frame;
  store.busy = () => active + arrived.length;
  return store;
}

const mercator = (lat, n) => {
  const p = Math.max(-85.05, Math.min(85.05, lat)) * rad;
  return ((1 - Math.log(Math.tan(p) + 1 / Math.cos(p)) / Math.PI) / 2) * n;
};
const rowLat = (y, n) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));

function tilesInView(z, lon, lat, theta) {
  const n = 2 ** z;
  const out = [];
  const top = Math.max(0, Math.floor(mercator(lat + theta / rad, n)));
  const bottom = Math.min(n - 1, Math.floor(mercator(lat - theta / rad, n)));
  const cols = [];
  if (Math.abs(lat * rad) + theta >= Math.PI / 2 - 0.02) for (let x = 0; x < n; x++) cols.push(x);
  else {
    const d = Math.asin(Math.min(1, Math.sin(theta) / Math.cos(lat * rad))) / rad;
    const from = Math.floor(((lon - d + 180) / 360) * n);
    const to = Math.floor(((lon + d + 180) / 360) * n);
    for (let x = from; x <= to && cols.length < n; x++) cols.push(((x % n) + n) % n);
  }
  const c = Math.cos(lat * rad);
  const s = Math.sin(lat * rad);
  const reach = theta + (Math.PI * 1.45) / n;
  for (let y = top; y <= bottom; y++) {
    const la = rowLat(y + 0.5, n);
    for (const x of cols) {
      const d = Math.acos(Math.max(-1, Math.min(1, s * Math.sin(la) + c * Math.cos(la) * Math.cos((((x + 0.5) / n) * 360 - 180 - lon) * rad))));
      if (d <= reach) out.push({ x, y, d });
    }
  }
  return out.sort((a, b) => a.d - b.d).slice(0, 260);
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createEarth(canvas, globe, settings) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  const ground = program(gl, groundVert, groundFrag);
  const air = program(gl, skyVert, airFrag);
  const star = program(gl, starVert, starFrag);
  const meteor = program(gl, meteorVert, meteorFrag);
  const multi = gl.getExtension('WEBGL_multi_draw');

  const layers = { balanced: 280, light: 160 }[settings.quality] || 400;
  let source = 'eox';
  const day = tileStore(gl, 0, layers, (z, x, y) => sources[source](z, x, y), null);
  const night = tileStore(gl, 1, { balanced: 110, light: 70 }[settings.quality] || 150, sources.night, 'night');

  const info = new Float32Array(layers * 2 * 4);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, layers, 2);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  let cloudsAt = -1e9;
  let cloudFade = 0;
  let cloudTex = null;
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, cloudTex = gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));

  gl.useProgram(ground.p);
  gl.uniform1i(ground.at.uDay, 0);
  gl.uniform1i(ground.at.uNight, 1);
  gl.uniform1i(ground.at.uClouds, 2);
  gl.uniform1i(ground.at.uInfo, 3);

  const mesh = gl.createVertexArray();
  gl.bindVertexArray(mesh);
  const points = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, points);
  gl.bufferData(gl.ARRAY_BUFFER, layers * verts * 20, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  const index = new Uint32Array(layers * perTile);
  for (let s = 0, k = 0; s < layers; s++) {
    for (let j = 0; j < grid; j++) {
      for (let i = 0; i < grid; i++) {
        const a = s * verts + j * (grid + 1) + i;
        const c = a + grid + 1;
        index[k++] = a; index[k++] = c; index[k++] = a + 1;
        index[k++] = a + 1; index[k++] = c; index[k++] = c + 1;
      }
    }
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

  const blank = gl.createVertexArray();

  const sky = gl.createVertexArray();
  gl.bindVertexArray(sky);
  let seed = 91;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const starData = new Float32Array(starCount * 8);
  for (let i = 0; i < starCount; i++) {
    const bright = Math.min(1, 0.09 * Math.pow(1 - rnd() * 0.998, -0.5));
    starData.set([rnd(), rnd(), 0.25 + bright * 0.75, rnd(), bright, rnd(), 0, 0], i * 8);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, starData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
  gl.bindVertexArray(null);

  const shape = new Float32Array(verts * 5);
  day.onReady = t => {
    const n = 2 ** t.z;
    const cap = t.y === 0 ? 0 : t.y === n - 1 ? grid : -1;
    let k = 0;
    for (let j = 0; j <= grid; j++) {
      let v = j / grid;
      if (cap === 0) v = Math.max(0, (j - 1) / (grid - 1));
      else if (cap === grid) v = Math.min(1, j / (grid - 1));
      const lat = j === cap ? (cap === 0 ? Math.PI / 2 : -Math.PI / 2) : rowLat(t.y + v, n);
      const c = Math.cos(lat);
      const s = Math.sin(lat);
      for (let i = 0; i <= grid; i++) {
        const lon = (((t.x + i / grid) / n) * 360 - 180) * rad;
        shape[k++] = c * Math.cos(lon);
        shape[k++] = c * Math.sin(lon);
        shape[k++] = s;
        shape[k++] = i / grid;
        shape[k++] = v;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferSubData(gl.ARRAY_BUFFER, t.slot * verts * 20, shape);
  };

  let worker = null;
  function loadClouds() {
    if (worker) return;
    worker = new Worker('./clouds.js');
    worker.onmessage = e => {
      worker.terminate();
      worker = null;
      if (!e.data.data) { cloudsAt = performance.now() - 2.75 * 3600000; return; }
      gl.activeTexture(gl.TEXTURE2);
      gl.deleteTexture(cloudTex);
      gl.bindTexture(gl.TEXTURE_2D, cloudTex = gl.createTexture());
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texStorage2D(gl.TEXTURE_2D, 12, gl.R8, e.data.w, e.data.h);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, e.data.w, e.data.h, gl.RED, gl.UNSIGNED_BYTE, e.data.data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      cloudFade = Math.max(cloudFade, 0.001);
    };
    worker.postMessage(0);
  }

  let wanted = [];
  let lit = [];
  const plan = { z: -1, lat: 99, lon: 0, R: 1, at: 0 };
  const byLevel = Array.from({ length: maxLevel + 1 }, () => []);
  const counts = new Int32Array(layers).fill(perTile);
  const offsets = new Int32Array(layers);

  function collect(now, R, theta) {
    const v = globe.view;
    const c = Math.max(0.35, Math.cos(v.lat * rad));
    const z = Math.max(base + 1, Math.min(maxLevel, Math.round(Math.log2((2 * Math.PI * R * globe.dpr * c) / 256))));
    const gone = Math.hypot((v.lon - plan.lon) * c, v.lat - plan.lat);
    if (z !== plan.z || gone > (theta / rad) * 0.03 || Math.abs(R / plan.R - 1) > 0.02 || now - plan.at > 500) {
      Object.assign(plan, { z, lat: v.lat, lon: v.lon, R, at: now });
      wanted = [];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) wanted.push(day.get(base, x, y));
      for (const k of [z - 1, z]) if (k > base) for (const t of tilesInView(k, v.lon, v.lat, theta * 1.03)) wanted.push(day.get(k, t.x, t.y));
      const nz = Math.max(base, Math.min(8, z - 1));
      lit = [];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) lit.push(night.get(base, x, y));
      if (nz > base && v.z < 8.5) for (const t of tilesInView(nz, v.lon, v.lat, theta * 1.03)) lit.push(night.get(nz, t.x, t.y));
    }
    return z;
  }

  function lamps(t) {
    const top = Math.min(8, t.z);
    for (let z = Math.min(top, Math.max(base, plan.z - 1)); z >= base; z--) {
      const k = t.z - z;
      const p = night.get(z, t.x >> k, t.y >> k);
      if (p.state !== 2) continue;
      p.used = night.frame();
      const s = 1 / 2 ** k;
      return [p.slot, (t.x & (2 ** k - 1)) * s, (t.y & (2 ** k - 1)) * s, s];
    }
    return null;
  }

  let stamp = 0;
  function gather(now, level) {
    stamp++;
    for (const l of byLevel) l.length = 0;
    const add = t => {
      if (t.stamp === stamp) return;
      t.stamp = stamp;
      t.used = day.frame();
      byLevel[t.z].push(t);
    };
    for (const t of wanted) {
      day.want(t, now);
      if (t.z < level && t.z > base) continue;
      const fresh = t.state === 2 && now - t.at < 450;
      if (t.state === 2 && t.z === level) add(t);
      if (t.state === 2 && !fresh) continue;
      for (let up = day.parent(t); up; up = day.parent(up)) if (up.state === 2) { add(up); break; }
    }
    let n = 0;
    for (const l of byLevel) for (const t of l) {
      const i = t.slot * 4;
      const k = layers * 4 + i;
      const lamp = settings.lights ? lamps(t) : null;
      info[i] = t.z <= base ? 1 : Math.min(1, (now - t.at) / 400);
      info[i + 1] = lamp ? lamp[0] : -1;
      if (lamp) { info[k] = lamp[1]; info[k + 1] = lamp[2]; info[k + 2] = lamp[3]; }
      offsets[n++] = t.slot * perTile * 4;
    }
    return n;
  }

  const drift = [0, 0];
  let lastLon = null;
  let lastLat = 0;
  let last = 0;
  let shot = null;
  let nextShot = 5000;

  function drawSky(now, W, H, dt) {
    const v = globe.view;
    if (lastLon !== null) {
      let d = v.lon - lastLon;
      if (d > 180) d -= 360; else if (d < -180) d += 360;
      drift[0] -= d * 0.0011;
      drift[1] -= (v.lat - lastLat) * 0.0011;
    }
    lastLon = v.lon;
    lastLat = v.lat;
    drift[0] += dt * 0.005;
    drift[1] -= dt * 0.0014;
    const fade = 1 - smooth(1.4, 2.6, v.z);
    if (fade <= 0) return;
    gl.useProgram(star.p);
    gl.uniform2f(star.at.uDrift, drift[0], drift[1]);
    gl.uniform3f(star.at.uView, globe.dpr, fade, 0);
    gl.uniform1f(star.at.uTime, (now / 1000) % 10000);
    gl.bindVertexArray(sky);
    gl.drawArrays(gl.POINTS, 0, starCount);

    if (!shot && settings.shooting && now > nextShot) {
      const a = (18 + Math.random() * 28) * rad;
      const dir = Math.random() < 0.5 ? -1 : 1;
      shot = { x: W * (dir > 0 ? Math.random() * 0.5 : 0.5 + Math.random() * 0.5), y: H * Math.random() * 0.4, dx: Math.cos(a) * dir, dy: Math.sin(a), at: now };
    }
    if (!shot) return;
    const t = (now - shot.at) / 900;
    if (t >= 1) {
      shot = null;
      nextShot = now + 9000 + Math.random() * 16000;
      return;
    }
    const go = W * 0.42 * (t * 0.9 + t * t * 0.1);
    const tail = W * 0.11 * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5);
    const x = shot.x + shot.dx * go;
    const y = shot.y + shot.dy * go;
    gl.useProgram(meteor.p);
    gl.uniform2f(meteor.at.uHalf, W / 2, H / 2);
    gl.uniform4f(meteor.at.uLine, x, y, x - shot.dx * tail, y - shot.dy * tail);
    gl.uniform1f(meteor.at.uAlpha, Math.sin(t * Math.PI) * 0.85 * fade);
    gl.bindVertexArray(blank);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function draw(now, sat) {
    if (gl.isContextLost()) return;
    const { view: v, width: w, height: h, dpr } = globe;
    const W = canvas.width;
    const H = canvas.height;
    const R = globe.radius();
    const px = R * dpr;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.012, 0.018, 0.03, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawSky(now, W, H, dt);

    const s = globe.sunVector();
    const c = [Math.cos(v.lon * rad), Math.sin(v.lon * rad), Math.cos(v.lat * rad), Math.sin(v.lat * rad)];
    const f = s[0] * c[0] + s[1] * c[1];
    const sv = [c[2] * f + c[3] * s[2], s[1] * c[0] - s[0] * c[1], c[2] * s[2] - c[3] * f];

    if (R < Math.hypot(w, h) * 0.75) {
      gl.useProgram(air.p);
      gl.uniform3f(air.at.uSunView, sv[0], sv[1], sv[2]);
      gl.uniform3f(air.at.uDisc, W / 2, H / 2, px);
      gl.uniform1f(air.at.uSat, sat);
      gl.bindVertexArray(blank);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (sat < 1) {
      gl.clearColor(0.036, 0.054, 0.08, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    if (sat <= 0.004) return;

    if (settings.clouds && now - cloudsAt > 3 * 3600000) {
      cloudsAt = now;
      loadClouds();
    }
    if (cloudFade > 0) cloudFade = Math.max(0.001, Math.min(1, cloudFade + (settings.clouds ? dt : -dt) / 1.6));

    const reach = Math.hypot(w, h) / 2;
    const theta = reach >= R ? Math.PI / 2 : Math.asin(reach / R);
    const level = collect(now, R, theta);
    day.flush(now);
    night.flush(now);
    if (settings.lights) for (const t of lit) night.want(t, now);
    const n = gather(now, level);
    if (!n) return;

    gl.activeTexture(gl.TEXTURE3);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, layers, 2, gl.RGBA, gl.FLOAT, info);
    gl.useProgram(ground.p);
    gl.uniform4f(ground.at.uRot, c[0], c[1], c[2], c[3]);
    gl.uniform2f(ground.at.uScale, R / (w / 2), R / (h / 2));
    gl.uniform3f(ground.at.uSun, s[0], s[1], s[2]);
    gl.uniform3f(ground.at.uSunView, sv[0], sv[1], sv[2]);
    gl.uniform3f(ground.at.uDisc, W / 2, H / 2, px);
    gl.uniform1f(ground.at.uNear, smooth(1.6, 4.2, v.z));
    gl.uniform1f(ground.at.uLod, Math.max(0, Math.log2(4096 / (2 * Math.PI * px))));
    gl.uniform4f(ground.at.uMix, smooth(0, 1, cloudFade) * (1 - smooth(1.5, 3.1, v.z)), settings.lights ? 1 - smooth(5.8, 7.6, v.z) : 0, settings.sun ? 1 - smooth(2.2, 4, v.z) : 0, sat);
    gl.bindVertexArray(mesh);
    if (multi) multi.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 0, gl.UNSIGNED_INT, offsets, 0, n);
    else for (let i = 0; i < n; i++) gl.drawElements(gl.TRIANGLES, perTile, gl.UNSIGNED_INT, offsets[i]);
    gl.bindVertexArray(null);
  }

  function imagery(kind) {
    if (kind === source || !sources[kind]) return;
    source = kind;
    day.renew();
  }

  return { draw, imagery, busy: () => day.busy() + night.busy(), lively: () => !!shot };
}
