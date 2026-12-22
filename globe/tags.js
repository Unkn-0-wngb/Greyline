import { mapFont } from './globe.js';
import { at } from './motion.js';
import { label } from './routes.js';

const font = `400 semi-condensed 11.5px ${mapFont}`;
const here = { x: 0, y: 0, z: 0 };
const spot = { x: 0, y: 0, depth: 0 };

export function createTags(globe, rank, fill) {
  const live = new Map();
  let want = [];
  let gap = 0;
  let most = 0;

  globe.fit(1.5, now => {
    const { width, height } = globe;
    const r = gap - 4;
    for (const c of want) {
      at(c.item, now, here);
      globe.project(here.x, here.y, here.z, spot);
      c.x = spot.x;
      c.y = spot.y;
      c.out = spot.depth < 0.05 || spot.x < 0 || spot.x > width || spot.y < 0 || spot.y > height;
      if (r > 0 && !c.out) globe.hold(c.x - r, c.y - r, c.x + r, c.y + r);
    }
  });

  globe.fit(rank, () => {
    for (const t of live.values()) t.on = false;
    if (!want.length) return;
    const { pen, mx } = globe;
    for (const c of want) c.far = (c.x - mx.cx) ** 2 + (c.y - mx.cy) ** 2 + (c.bias || 0);
    want.sort((p, q) => live.has(q.item) - live.has(p.item) || p.far - q.far);
    pen.font = font;
    let n = 0;
    for (const { item, text, x, y, out } of want) {
      if (n === most) break;
      if (out) continue;
      let t = live.get(item);
      const w = t?.text === text ? t.w : pen.measureText(text).width;
      if (!globe.claim(x + gap - 3, y - 8, x + gap + w + 3, y + 8)) continue;
      if (!t) live.set(item, t = { a: 0 });
      Object.assign(t, { text, w, on: true });
      n++;
    }
  });

  return {
    lay(list, space = 0, cap = 0) {
      want = list;
      gap = space;
      most = cap;
    },
    draw(now, dt, space) {
      if (!live.size) return;
      const { pen } = globe;
      const ease = Math.min(1, dt * 7);
      gap = space;
      for (const [item, t] of live) {
        t.a += ((t.on ? 0.94 : 0) - t.a) * ease;
        if (t.a < 0.02 && !t.on) { live.delete(item); continue; }
        at(item, now, here);
        globe.project(here.x, here.y, here.z, spot);
        if (spot.depth < 0.05) continue;
        pen.globalAlpha = t.a;
        label(pen, t.text, spot.x + space, spot.y, fill, font);
      }
      pen.globalAlpha = 1;
    },
  };
}
