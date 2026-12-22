const url = 'https://clouds.matteason.co.uk/images/4096x2048/clouds.jpg';
const W = 4096;
const H = 2048;
const S = 4;
const w = W / S;
const h = H / S;

function blurX(src, dst, r) {
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[o + ((i + w) % w)];
    for (let x = 0; x < w; x++) {
      dst[o + x] = sum * k;
      sum += src[o + ((x + r + 1) % w)] - src[o + ((x - r + w) % w)];
    }
  }
}

function blurY(src, dst, r) {
  const k = 1 / (2 * r + 1);
  const at = y => Math.max(0, Math.min(h - 1, y)) * w;
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[at(i) + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum * k;
      sum += src[at(y + r + 1) + x] - src[at(y - r) + x];
    }
  }
}

function blur(a, r, times = 3) {
  const b = new Float32Array(a.length);
  for (let i = 0; i < times; i++) {
    blurX(a, b, r);
    blurY(b, a, r);
  }
  return a;
}

function texture(low) {
  const mean = blur(Float32Array.from(low), 2, 1);
  const sq = blur(low.map(v => v * v), 2, 1);
  for (let i = 0; i < sq.length; i++) sq[i] = Math.sqrt(Math.max(0, sq[i] - mean[i] * mean[i]));
  const out = new Float32Array(sq.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let least = 1;
      for (let j = -4; j <= 4; j += 4) {
        const row = Math.max(0, Math.min(h - 1, y + j)) * w;
        for (let i = -4; i <= 4; i += 4) least = Math.min(least, sq[row + ((x + i + w) % w)]);
      }
      out[y * w + x] = least;
    }
  }
  return blur(out, 2, 1);
}

const step = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

async function build() {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  const bmp = await createImageBitmap(await r.blob());
  const canvas = new OffscreenCanvas(W, H);
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.drawImage(bmp, 0, 0, W, H);
  bmp.close();
  const full = new Uint8Array(W * H);
  const band = 256;
  for (let y = 0; y < H; y += band) {
    const d = c.getImageData(0, y, W, band).data;
    for (let i = 0, o = y * W; i < W * band; i++) full[o + i] = d[i * 4];
  }

  const low = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) sum += full[(y * S + j) * W + x * S + i];
      low[y * w + x] = sum / (S * S * 255);
    }
  }
  const mean = blur(Float32Array.from(low), 11);
  const spread = new Float32Array(w * h);
  for (let i = 0; i < spread.length; i++) spread[i] = (low[i] - mean[i]) ** 2;
  blur(spread, 11);
  const rough = texture(low);
  for (let i = 0; i < spread.length; i++) {
    spread[i] = Math.max(0.05, Math.sqrt(spread[i]));
    rough[i] = step(0.045, 0.14, rough[i] / spread[i]);
  }

  for (let y = 0; y < H; y++) {
    const lat = Math.abs(90 - ((y + 0.5) / H) * 180);
    const polar = 1 - step(60, 72, lat);
    const warm = 1 - step(28, 40, lat);
    const fy = Math.max(0, Math.min(h - 1.001, (y + 0.5) / S - 0.5));
    const y0 = fy | 0;
    const ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const o = y * W + x;
      if (!polar) { full[o] = 0; continue; }
      const fx = (x + 0.5) / S - 0.5;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const a = y0 * w + ((x0 + w) % w);
      const b = y0 * w + ((x0 + 1) % w);
      const at = f => (f[a] * (1 - tx) + f[b] * tx) * (1 - ty) + (f[a + w] * (1 - tx) + f[b + w] * tx) * ty;
      const v = full[o] / 255;
      const m = at(mean);
      const mix = step(0.5, 0.78, m);
      const cloud = step(0.42, 0.98, v) * (1 - mix) + step(-0.1, 1.9, (v - m) / at(spread)) * 0.85 * mix;
      full[o] = cloud * Math.max(at(rough), step(0.84, 0.91, v) * warm) * polar * 255;
    }
  }
  return full;
}

onmessage = async () => {
  try {
    const data = await build();
    postMessage({ data, w: W, h: H }, [data.buffer]);
  } catch (e) {
    postMessage({ error: String(e) });
  }
};
