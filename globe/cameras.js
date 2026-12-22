import { glyphs, tint } from './marks.js';
import { tones } from './glyphs.js';
import { button } from './icons.js';
import { unit } from './globe.js';
import { embed } from './spacecams.js';
import { away, clamp, degrees, km, post, proxy, rad, recall, remember, setText, wait } from './util.js';

const sizes = [360, 520, 760, 1040];
const sourceNames = { tfl: 'Powered by TfL Open Data', sg: 'LTA Singapore', fi: 'Fintraffic / digitraffic.fi, CC BY 4.0', bc: 'DriveBC', nz: 'NZTA', wy: 'Webcams provided by Windy.com', cal: 'Caltrans', wa: 'Camera image provided by WSDOT', calg: 'City of Calgary', fl: 'FL511', nsw: 'Transport for NSW', co: 'CDOT', nyc: 'NYC TMC', les: 'Live Environment Streams (William Ricchiuti)', ia: 'Iowa DOT', mn: 'MnDOT', in: 'INDOT', la: 'Louisiana DOTD', nv: 'Nevada DOT', ga: 'Georgia DOT', de: 'DelDOT', mo: 'MoDOT', ts: 'Traffic Scotland' };
const sites = { la: 'https://511la.org', nv: 'https://www.nvroads.com', ga: 'https://511ga.org' };
const ownPageOnly = /-lq-0[145678]\.navigator\.dot\.ga\.gov/;
const ownFeed = new Set(['caltrans', 'mndot', 'iowa_dot', 'ladotd_511', 'deldot']);
const ink = tint(tones.cam);
const pale = tint('#c9a5b4');
const goodFor = 12 * 3600000;
const badFor = 30 * 60000;

const sides = { N: 'north', S: 'south', E: 'east', W: 'west' };
const upper = t => t[0].toUpperCase() + t.slice(1);
const points = { n: 0, nne: 22.5, ne: 45, ene: 67.5, e: 90, ese: 112.5, se: 135, sse: 157.5, s: 180, ssw: 202.5, sw: 225, wsw: 247.5, w: 270, wnw: 292.5, nw: 315, nnw: 337.5 };
const ways = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
const compass = w => /^[nsew]{1,3}$/.test(w ?? '');

function heading(text) {
  const words = String(text ?? '').toLowerCase().replace(/north|south|east|west/g, w => w[0]).split(/[^a-z]+/).map(w => w.replace(/(bound|b)$/, ''));
  let i = words.findIndex(compass);
  if (i < 0) return null;
  let run = '';
  while (compass(words[i]) && run.length < 3) run += words[i++];
  while (run && !(run in points)) run = run.slice(0, -1);
  return run ? points[run] : null;
}

function pointed(name) {
  const t = String(name ?? '');
  const m = t.match(/\blooking\s+([a-z -]+)/i) || t.match(/\b[NSEW]B\b/) || t.match(/^\s*(?:north|south|east|west)(?:[ -]?(?:east|west))?\s*$/i);
  return m ? heading(m[1] ?? m[0]) : null;
}

function facing(view) {
  const t = String(view ?? '').replace(/\(?\bhome\b\)?|\bfacing\b/gi, '').replace(/\btwds\b\.?/gi, 'towards').trim();
  if (/^[NSEW](-?[NSEW])?$/.test(t)) return upper(t.replace('-', '').split('').map(x => sides[x]).join('-'));
  const [, way, rest] = t.match(/^((?:north|south|east|west)(?:[ -]?(?:east|west))?(?:bound)?)\b[\s(-]*(.*?)\)?$/i) || [];
  return way ? [upper(way.toLowerCase().replace(' ', '-')), rest].filter(Boolean).join(', ') : '';
}

export function createCameras({ globe, marks, ui, settings, card, changed }) {
  const cams = [];
  const byId = new Map();
  const wins = new Map();
  const layer = marks.layer();
  const spot = { x: 0, y: 0, depth: 0 };
  const probed = recall('camprobe2', {});
  let picked = null;
  let calm = false;
  let dirty = true;
  let builtAt = -1e9;
  let sortAt = 0;
  let top = 30;
  let drag = null;
  let probing = 0;
  let queue = [];
  let probeDirty = false;
  let shown = 0;
  const old = localStorage.getItem('windyKey');
  if (old) {
    post({ t: 'key', name: 'windy', v: old });
    localStorage.removeItem('windyKey');
  }
  let key = !!old;
  let blocked = new Set();
  let lastFetch = null;
  let wbusy = false;
  let usState = 'off';
  let sky = () => null;
  localStorage.removeItem('camprobe');

  const wrap = document.createElement('div');
  wrap.id = 'camwins';
  ui.append(wrap);

  function add(c) {
    [c.x, c.y, c.z] = unit(c.lon, c.lat);
    if (c.hdg == null) c.hdg = heading(c.look);
    const p = probed[c.id];
    if (p && Date.now() - p[1] < (p[0] ? goodFor : badFor)) { c.bad = !p[0]; c.dead = !!p[2]; c.checked = true; }
    c.zoom = 12;
    cams.push(c);
    byId.set(c.id, c);
    sortAt = performance.now() + 400;
  }

  function spread() {
    sortAt = 0;
    const list = cams.filter(shows).sort((a, b) => live(b) - live(a));
    for (const c of list) c.zoom = 12;
    for (let z = 1; z <= 11; z++) {
      const step = 46 / (497 * 2 ** z) / rad;
      const taken = new Set();
      const cellOf = c => {
        const row = Math.floor(c.lat / step);
        return row * 1e6 + Math.floor((c.lon * Math.cos(row * step * rad)) / step);
      };
      for (const c of list) if (c.zoom < 12) taken.add(cellOf(c));
      for (const c of list) {
        if (c.zoom < 12) continue;
        const k = cellOf(c);
        if (taken.has(k)) continue;
        taken.add(k);
        c.zoom = Math.max(1.4, z);
      }
    }
    dirty = true;
  }

  async function loadTfl() {
    const r = await fetch('https://api.tfl.gov.uk/Place/Type/JamCam');
    const j = await r.json();
    for (const p of j) {
      const o = Object.fromEntries((p.additionalProperties || []).map(x => [x.key, x.value]));
      if (o.available === 'false' || !o.imageUrl) continue;
      add({ id: 'tfl:' + p.id.replace('JamCams_', ''), name: p.commonName, lat: p.lat, lon: p.lon, src: 'tfl', img: o.imageUrl, video: o.videoUrl, look: o.view });
    }
  }

  async function loadSg(first) {
    const r = await fetch('https://api.data.gov.sg/v1/transport/traffic-images');
    const j = await r.json();
    const list = (j.items && j.items[0] && j.items[0].cameras) || [];
    for (const c of list) {
      const id = 'sg:' + c.camera_id;
      const have = byId.get(id);
      if (have) have.img = c.image;
      else if (first) add({ id, name: 'Singapore traffic camera ' + c.camera_id, lat: c.location.latitude, lon: c.location.longitude, src: 'sg', img: c.image });
    }
  }

  async function loadFi() {
    const r = await fetch('https://tie.digitraffic.fi/api/weathercam/v1/stations');
    const j = await r.json();
    for (const f of j.features || []) {
      const preset = (f.properties.presets || []).find(p => p.inCollection);
      if (!preset || !f.geometry) continue;
      add({ id: 'fi:' + preset.id, name: String(f.properties.name || f.id).replace(/_/g, ' '), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], src: 'fi', img: `https://weathercam.digitraffic.fi/${preset.id}.jpg` });
    }
  }

  async function loadBc() {
    const r = await fetch(proxy + '/bc/api/webcams/');
    const j = await r.json();
    for (const w of j) {
      if (!w.location || w.marked_stale || w.is_on === false) continue;
      const co = w.location.coordinates;
      add({ id: 'bc:' + w.id, name: w.name, lat: co[1], lon: co[0], src: 'bc', img: `https://www.drivebc.ca/images/${w.id}.jpg`, look: w.orientation });
    }
  }

  async function loadNz() {
    const r = await fetch(proxy + '/nz/service/traffic/rest/4/cameras/all');
    const doc = new DOMParser().parseFromString(await r.text(), 'text/xml');
    for (const c of doc.getElementsByTagName('camera')) {
      const f = k => { const e = c.getElementsByTagName(k)[0]; return e ? e.textContent : ''; };
      if (f('offline') === 'true' || f('underMaintenance') === 'true') continue;
      const lat = parseFloat(f('latitude')), lon = parseFloat(f('longitude'));
      if (isNaN(lat) || isNaN(lon)) continue;
      add({ id: 'nz:' + f('id'), name: f('name').trim() || f('description'), lat, lon, src: 'nz', img: 'https://trafficnz.info' + f('imageUrl'), look: f('direction') });
    }
  }

  function addWindy(w) {
    const loc = w.location || {};
    const img = w.images && w.images.current && (w.images.current.preview || w.images.current.thumbnail);
    if (typeof loc.latitude !== 'number' || !img) return;
    const id = 'wy:' + w.webcamId;
    const have = byId.get(id);
    if (have) { have.img = img; return; }
    const place = [loc.city, loc.country].filter(Boolean).join(', ');
    add({ id, name: w.title || place || 'Webcam', lat: loc.latitude, lon: loc.longitude, src: 'wy', img, where: place });
  }

  async function windyGet(query) {
    const r = await fetch(`${proxy}/wy/webcams?${query}&include=location,images`);
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()).webcams || [];
  }

  async function windyView() {
    if (!key || wbusy || !settings.cameras) return;
    const v = globe.view;
    if (v.z < 3.2 || calm || away()) return;
    if (lastFetch) {
      if (km(v.lat, v.lon, lastFetch.lat, lastFetch.lon) < 120 && Date.now() - lastFetch.at < 540000) return;
    }
    wbusy = true;
    lastFetch = { lat: v.lat, lon: v.lon, at: Date.now() };
    try {
      for (let off = 0; off < 150; off += 50) {
        const list = await windyGet(`nearby=${v.lat.toFixed(3)},${v.lon.toFixed(3)},250&limit=50&offset=${off}`);
        for (const w of list) addWindy(w);
        if (list.length < 50) break;
      }
    } catch {
      lastFetch = null;
    }
    wbusy = false;
  }

  async function windyRefresh() {
    const ids = new Set();
    if (picked?.src === 'wy') ids.add(picked.id.slice(3));
    for (const w of wins.values()) if (w.cam.src === 'wy') ids.add(w.cam.id.slice(3));
    if (!key || !ids.size) return;
    try {
      for (const w of await windyGet(`webcamIds=${[...ids].join(',')}`)) addWindy(w);
    } catch { }
  }

  function proxied(state) {
    const was = usOn();
    const back = state === 'on' && usState !== 'on';
    usState = state;
    if (back || usOn() !== was) {
      for (const c of cams) if (c.us) c.dead = false;
      sortAt = performance.now();
      dirty = true;
    }
    refreshOpen();
  }

  function setProxy(text) {
    usState = usOn() ? usState : 'wait';
    post({ t: 'proxy', v: text });
  }

  function setKey(k) {
    key = !!k;
    post({ t: 'key', name: 'windy', v: k });
    lastFetch = null;
  }

  function keys(list) {
    if (key === list.includes('windy')) return;
    key = !key;
    lastFetch = null;
  }

  const https = u => (u || '').replace(/^http:/, 'https:');

  async function loadCaltrans() {
    for (let d = 1; d <= 12; d++) {
      try {
        const r = await fetch(`https://cwwp2.dot.ca.gov/data/d${d}/cctv/cctvStatusD${String(d).padStart(2, '0')}.json`);
        if (!r.ok) continue;
        const j = await r.json();
        for (const item of j.data || []) {
          const c = item.cctv;
          const img = c && c.imageData && c.imageData.static && c.imageData.static.currentImageURL;
          if (!img || c.inService !== 'true') continue;
          const lat = parseFloat(c.location.latitude), lon = parseFloat(c.location.longitude);
          if (isNaN(lat) || isNaN(lon)) continue;
          add({ id: `cal:${d}:${c.index}`, name: c.location.locationName, lat, lon, src: 'cal', img: https(img), hls: https(c.imageData.streamingVideoURL || ''), look: c.location.direction });
        }
      } catch { }
    }
  }

  async function loadWsdot() {
    const r = await fetch('https://data.wsdot.wa.gov/travelcenter/Cameras.json');
    const j = await r.json();
    for (const f of j.features || []) {
      const a = f.attributes;
      if (!a || !a.ImageURL || !f.geometry) continue;
      const lon = f.geometry.x / 20037508.34 * 180;
      const lat = Math.atan(Math.sinh(f.geometry.y / 20037508.34 * Math.PI)) / rad;
      add({ id: 'wa:' + a.CameraID, name: a.CameraTitle, lat, lon, src: 'wa', img: https(a.ImageURL), look: a.CompassDirection });
    }
  }

  async function loadCalgary() {
    const r = await fetch('https://data.calgary.ca/resource/k7p9-kppz.json?$limit=5000');
    const j = await r.json();
    for (const c of j) {
      const co = c.point && c.point.coordinates;
      if (!co || !c.camera_url || !c.camera_url.url) continue;
      add({ id: 'calg:' + c.camera_url.url.split('/').pop().replace('.jpg', ''), name: c.camera_location, lat: co[1], lon: co[0], src: 'calg', img: https(c.camera_url.url) });
    }
  }

  async function loadFl() {
    const base = 'https://services.arcgis.com/3wFbqsFPLeKqOlIK/ArcGIS/rest/services/FL511_Traffic_Cameras/FeatureServer/0/query?where=1%3D1&outFields=ID,DESCRIPT,DIRECTION,LATITUDE,LONGITUDE,IMAGE&returnGeometry=false&f=json';
    for (let off = 0; off < 20000; off += 2000) {
      const r = await fetch(`${base}&resultOffset=${off}&resultRecordCount=2000`);
      const j = await r.json();
      const list = j.features || [];
      for (const f of list) {
        const a = f.attributes;
        if (!a.IMAGE || typeof a.LATITUDE !== 'number') continue;
        add({ id: 'fl:' + a.ID, name: a.DESCRIPT, lat: a.LATITUDE, lon: a.LONGITUDE, src: 'fl', img: https(a.IMAGE), look: a.DIRECTION });
      }
      if (list.length < 2000) break;
    }
  }

  async function loadNsw() {
    const r = await fetch(proxy + '/nsw/cameras/traffic-cam.json');
    const j = await r.json();
    for (const f of j.features || []) {
      const p = f.properties;
      if (!p || !p.href || !f.geometry) continue;
      add({ id: 'nsw:' + f.id, name: p.title, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], src: 'nsw', img: https(p.href), look: p.direction });
    }
  }

  async function loadNyc() {
    const r = await fetch(proxy + '/nyc/api/cameras');
    const j = await r.json();
    for (const c of j) {
      if (!c.id || c.latitude == null || c.longitude == null || c.isOnline === 'false' || c.isOnline === false) continue;
      add({ id: 'nyc:' + c.id, name: c.name || 'NYC camera', lat: c.latitude, lon: c.longitude, src: 'nyc', img: `https://webcams.nyctmc.org/api/cameras/${c.id}/image` });
    }
  }

  async function loadLes() {
    const r = await fetch('https://raw.githubusercontent.com/william-ricchiuti/Live-Environment-Streams/main/streams.geojson');
    const j = await r.json();
    for (const f of j.features || []) {
      const p = f.properties || {};
      const co = f.geometry && f.geometry.coordinates;
      if (!co || p.status !== 'active' || p.coordinates_quality !== 'exact' || !p.url || ownFeed.has(p.source_family)) continue;
      const c = { id: 'les:' + p.source_family + ':' + p.url, name: p.name, lat: co[1], lon: co[0], src: 'les', img: '', where: p.attribution, hdg: pointed(p.name) };
      if (p.url_type === 'hls') add({ ...c, hls: https(p.url) });
      else if (p.url_type === 'mp4') add({ ...c, mp4: https(p.url) });
      else if (p.url_type === 'mjpeg') add({ ...c, img: https(p.url), mjpeg: true });
    }
  }

  async function loadCars(src, us = false) {
    const r = await fetch(`https://${src}tg.carsprogram.org/cameras_v1/api/cameras`);
    const j = await r.json();
    for (const c of j) {
      if (!c.public || c.active === false || !c.location) continue;
      const views = c.views || [];
      const v = views.find(x => x.url?.includes('.m3u8')) || views.find(x => x.type === 'STILL_IMAGE' && x.url);
      if (!v) continue;
      const video = v.url.includes('.m3u8');
      const road = [c.location.routeId, c.location.cityReference].filter(x => x && x !== 'Unknown').join(', ');
      add({ id: `${src}:${c.id}`, name: c.name, lat: c.location.latitude, lon: c.location.longitude, src, img: https(video ? v.videoPreviewUrl || '' : v.url), hls: video ? https(v.url) : '', us, road, hdg: pointed(v.name) ?? pointed(c.name) });
    }
  }

  async function loadIteris(src) {
    for (let start = 0; start < 8000; start += 100) {
      const q = encodeURIComponent(JSON.stringify({ columns: [{ data: null, name: '' }, { name: 'sortOrder', s: true }], order: [{ column: 1, dir: 'asc' }], start, length: 100 }));
      const r = await fetch(`${proxy}/${src}/List/GetData/Cameras?query=${q}&lang=en`);
      const list = (await r.json()).data || [];
      for (const c of list) {
        const i = (c.images || []).find(x => x.videoUrl && !x.disabled && !x.blocked && !x.videoDisabled);
        const [lon, lat] = (c.latLng?.geography?.wellKnownText?.match(/-?[\d.]+/g) || []).map(Number);
        if (!i || isNaN(lat) || isNaN(lon)) continue;
        const name = ([c.location, c.roadway].find(x => x && x !== 'N/A') || 'Traffic camera').replace(/^[A-Z]+-\d+:\s*/, '');
        add({ id: `${src}:${i.id}`, name, lat, lon, src, img: `${sites[src]}/map/Cctv/${i.id}`, hls: ownPageOnly.test(i.videoUrl) ? '' : https(i.videoUrl), token: i.isVideoAuthRequired ? `${proxy}/${src}/Camera/GetVideoUrl?imageId=${i.id}` : '', road: c.roadway !== name ? c.roadway : '', look: c.direction });
      }
      if (list.length < 100) break;
    }
  }

  async function loadDe() {
    const r = await fetch('https://tmc.deldot.gov/json/videocamera.json');
    const j = await r.json();
    for (const c of j.videoCameras || []) {
      if (!c.enabled || !c.urls?.m3u8s || typeof c.lat !== 'number') continue;
      add({ id: 'de:' + c.id, name: c.title, lat: c.lat, lon: c.lon, src: 'de', img: '', hls: https(c.urls.m3u8s), hdg: pointed(c.title) });
    }
  }

  async function loadMo() {
    const r = await fetch(proxy + '/mo/timconfig/feed/desktop/StreamingCams2.json');
    const j = await r.json();
    for (const c of j) {
      if (c.err || !c.html?.includes('.m3u8') || typeof c.y !== 'number') continue;
      const name = c.location.replace(/_/g, ' ');
      add({ id: 'mo:' + c.location, name, lat: c.y, lon: c.x, src: 'mo', img: '', hls: https(c.html), hdg: pointed(name) });
    }
  }

  async function loadTs() {
    const r = await fetch(proxy + '/ts/tsis/cameras');
    const j = await r.json();
    for (const c of j.results || []) {
      const lat = +c.lat, lon = +c.lng;
      if (!lat || !lon) continue;
      add({ id: 'ts:' + c.sid, name: c.title, lat, lon, src: 'ts', img: '', page: `${proxy}/ts/tsis/camerahtml?sid=${c.sid}&title=${encodeURIComponent(c.title)}`, where: c.region });
    }
  }

  async function shoot(c) {
    if (c.busy || Date.now() - (c.shotAt || 0) < 120000) return;
    c.busy = true;
    c.shotAt = Date.now() - 100000;
    try {
      const html = await (await fetch(c.page, { signal: AbortSignal.timeout(20000) })).text();
      const shot = html.match(/data:image\/\w+;base64,[\w+/=]+/)?.[0];
      settle(c, !!shot);
      if (shot) {
        c.shot = shot;
        c.shotAt = Date.now();
      }
      const way = html.match(/cam-link active[^>]*><span>[^<]*?\b(north|south|east|west)(?:bound)?\s*</i)?.[1];
      if (way && c.hdg == null) {
        c.look = way;
        c.hdg = heading(way);
        dirty = true;
      }
    } catch { }
    c.busy = false;
    refreshOpen();
  }

  async function start() {
    for (const w of recall('camwins', [])) if (w?.cam?.id) makeWin(w.cam, w.x, w.y, w.s);
    while (!settings.cameras) await wait(2000);
    const cars = [['co', true], ['ia'], ['mn'], ['in', true]].map(([s, us]) => () => loadCars(s, us));
    for (const load of [loadTfl, () => loadSg(true), loadFi, loadBc, loadNz, loadWsdot, loadCalgary, loadFl, loadNsw, loadCaltrans, loadNyc, loadLes, loadDe, loadMo, loadTs, ...cars, () => loadIteris('la'), () => loadIteris('nv'), () => loadIteris('ga')]) load().catch(() => { });
    fetch(proxy + '/fences').then(r => r.json()).then(j => {
      blocked = new Set(j.blocked);
      if (j.on && usState === 'off') proxied('on');
      for (const c of cams) if (c.us) c.dead = false;
      dirty = true;
      changed?.();
    }).catch(() => { });
    setInterval(() => { if (picked?.src === 'sg' || [...wins.values()].some(w => w.cam.src === 'sg')) loadSg(false).catch(() => { }); }, 60000);
    setInterval(refreshOpen, 20000);
    setInterval(saveProbes, 15000);
    setInterval(() => windyRefresh().then(refreshOpen), 300000);
    setInterval(windyView, 4000);
  }

  function saveProbes() {
    if (!probeDirty) return;
    probeDirty = false;
    for (const k in probed) if (Date.now() - probed[k][1] > (probed[k][0] ? goodFor : badFor)) delete probed[k];
    remember('camprobe2', probed);
  }

  const from = c => sourceNames[c.src] || '';
  const stamp = c => Math.floor(Date.now() / (c.src === 'tfl' ? 240000 : 30000));

  let hlsReady = null;
  function loadHls() {
    if (!hlsReady) hlsReady = new Promise((res, rej) => {
      if (window.Hls) return res(window.Hls);
      const s = document.createElement('script');
      s.src = 'hls.min.js';
      s.onload = () => res(window.Hls);
      s.onerror = rej;
      document.head.appendChild(s);
    });
    return hlsReady;
  }

  function imageOk(url) {
    return new Promise(res => {
      const im = new Image();
      const t = setTimeout(() => { im.src = ''; res(null); }, 20000);
      im.onload = () => { clearTimeout(t); res(im.naturalWidth > 8); };
      im.onerror = () => { clearTimeout(t); res(false); };
      im.src = url;
    });
  }

  async function playlistOk(url) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) return false;
      return (await r.text()).includes('#EXTM3U');
    } catch (e) {
      return e.name === 'AbortError' ? null : false;
    } finally { clearTimeout(t); }
  }

  const usOn = () => usState === 'on' || usState === 'down';
  const fenced = c => c.us && blocked.has('us');
  const live = c => !!((c.hls && !c.dead && (!fenced(c) || usOn())) || c.mp4 || c.mjpeg);
  const shows = c => !c.bad && (!settings.liveOnly || live(c));
  const reach = new URL(proxy + '/us/', location.href).href;
  const via = u => reach + u.replace(/^https?:\/\//, '');
  const relay = (x, u) => { if (!u.startsWith(reach)) x.open('GET', via(u), true); };

  const turns = {};
  async function signed(c) {
    const now = Date.now();
    const turn = Math.max(now, turns[c.src] ?? 0);
    turns[c.src] = turn + 600;
    await wait(turn - now);
    const r = await fetch(c.token, { signal: AbortSignal.timeout(15000) });
    if (r.status === 429) {
      turns[c.src] = Date.now() + 15000;
      throw new Error('busy');
    }
    const url = await r.json();
    if (typeof url !== 'string' || !url.includes('.m3u8')) throw new Error('no stream');
    return url;
  }

  async function playable(c) {
    const url = c.token ? await signed(c) : c.hls;
    return c.us ? via(url) : url;
  }

  async function probe(c) {
    if (c.hls && !c.dead && (!fenced(c) || usOn())) {
      let ok = await playable(c).then(playlistOk, e => (e.message === 'busy' ? null : false));
      if (ok === false && c.img) {
        c.dead = true;
        ok = await imageOk(still(c));
      }
      return ok;
    }
    if (c.img && !c.mjpeg && !c.mp4) return imageOk(still(c));
    return undefined;
  }

  async function check(c) {
    let ok = await probe(c);
    if (ok === undefined) return;
    if (ok === false) {
      await wait(3000);
      ok = await probe(c);
    }
    if (ok !== null) settle(c, ok);
  }

  function settle(c, ok) {
    const still = c.dead && !fenced(c) ? 1 : 0;
    if (c.bad === !ok && probed[c.id]?.[2] === still) return;
    c.bad = !ok;
    probed[c.id] = [ok ? 1 : 0, Date.now(), still];
    probeDirty = true;
    if (!ok) sortAt = performance.now() + 1500;
  }

  function pump() {
    while (probing < 3 && queue.length) {
      const c = queue.shift();
      c.checked = true;
      probing++;
      check(c).finally(() => { probing--; pump(); });
    }
  }

  function release(v) {
    v._hls?.destroy();
    v._hls = null;
    v.dataset.hls = '';
  }

  function attach(v, c, fail) {
    release(v);
    v.dataset.hls = c.hls;
    Promise.all([loadHls(), playable(c)]).then(([Hls, url]) => {
      if (v.dataset.hls !== c.hls) return;
      if (!Hls.isSupported()) { v.src = url; return; }
      const h = new Hls({ maxBufferLength: 6, liveSyncDurationCount: 2, xhrSetup: c.us ? relay : undefined });
      v._hls = h;
      let mended = -1e9;
      h.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && performance.now() - mended > 30000) {
          mended = performance.now();
          h.recoverMediaError();
          return;
        }
        release(v);
        if (fail) fail();
      });
      h.loadSource(url);
      h.attachMedia(v);
      v.play().catch(() => { });
    }).catch(() => { if (fail) fail(); });
  }

  const still = c => (c.src === 'sg' || c.src === 'wy' ? c.img : c.img && `${c.img}${c.img.includes('?') ? '&' : '?'}t=${stamp(c)}`);

  function media(c) {
    if (c.sat) return sky(c);
    const credit = from(c);
    if (c.hls && !c.dead && (!fenced(c) || usOn())) {
      const lost = () => { c.dead = true; if (c.img) check(c); else settle(c, false); };
      return { kind: 'hls', src: c.hls, fallback: still(c), credit, attach: (v, fail) => attach(v, c, () => { lost(); fail?.(); }) };
    }
    if (c.src === 'tfl' && c.video) return { kind: 'video', src: `${c.video}?t=${stamp(c)}`, fallback: still(c), credit };
    if (c.mp4) return { kind: 'video', src: c.mp4, fallback: '', credit };
    if (c.page) {
      shoot(c);
      return { kind: 'image', src: c.shot || '', credit };
    }
    return { kind: 'image', src: c.mjpeg ? c.img : still(c), credit, link: c.src === 'wy' ? 'windy:' + c.id.slice(3) : '' };
  }

  function offer(c) {
    if (!fenced(c) || !c.hls || usState === 'on' || usState === 'down' && !c.dead) return null;
    if (usState === 'wait') return { text: 'Checking the connection to the US' };
    if (usState === 'down') return { text: 'The connection to the US is not working', label: 'Fix it', act: 'us' };
    if (usState === 'off' || usState === 'bad') return { text: 'Live video only plays inside the US', label: 'Set it up', act: 'us' };
    return { text: 'Waiting for the file from Proton', label: 'Show steps', act: 'us' };
  }

  function cadence(c) {
    if (live(c)) return 'Live video';
    if (c.src === 'tfl' && c.video) return 'Recent clip, new every few minutes';
    return c.src === 'sg' ? 'New picture about every 20 s' : 'New picture every few minutes';
  }

  const source = {
    kind: 'cam',
    id: () => picked?.id,
    close() { picked = null; dirty = true; },
    data() {
      const c = picked;
      if (!c) return null;
      return {
        title: c.name,
        sub: from(c),
        glyph: 'camera',
        tone: tones.cam,
        tags: c.bad ? [{ text: 'Not responding right now', kind: 'bad' }] : [],
        offer: offer(c),
        media: media(c),
        popout: true,
        rows: [
          ['Facing', facing(c.look) || (c.hdg == null ? '' : ways[Math.round(c.hdg / 45) % 8])],
          [c.src === 'les' ? 'Run by' : c.road ? 'Road' : 'Where', c.road || c.where],
          ['Position', degrees(c.lat, c.lon)],
        ],
        fresh: cadence(c),
      };
    },
  };

  function select(c) {
    picked = c;
    dirty = true;
    card.show(source);
    if (!c.checked) { queue.unshift(c); pump(); }
  }

  function refreshOpen() {
    if (away()) return;
    if (picked) card.fill(source);
    for (const w of wins.values()) fill(w);
  }

  function saveWins() {
    remember('camwins', [...wins.values()].map(w => ({ cam: w.cam, x: w.x, y: w.y, s: w.s })));
  }

  function place(w) {
    const width = Math.min(sizes[w.s], innerWidth - 20);
    w.el.style.width = width + 'px';
    w.x = clamp(w.x, 0, innerWidth - width);
    w.y = clamp(w.y, 0, innerHeight - 60);
    w.el.style.left = w.x + 'px';
    w.el.style.top = w.y + 'px';
  }

  function fill(w) {
    const c = byId.get(w.cam.id) || w.cam;
    const m = media(c);
    if (!m) return;
    const box = w.el.querySelector('.view');
    setText(w.el.querySelector('header p'), m.line === undefined ? `${from(c)}, ${cadence(c).toLowerCase()}` : [m.line, m.by].filter(Boolean).join(', '));
    box.classList.toggle('night', !!m.night);
    if (m.kind === 'frame') return embed(box, m.src);
    const want = m.kind === 'image' ? 'IMG' : 'VIDEO';
    let node = box.firstElementChild;
    if (node?.tagName !== want) {
      if (node?._hls) release(node);
      box.innerHTML = want === 'VIDEO' ? '<video muted loop autoplay playsinline></video>' : '<img alt="">';
      node = box.firstElementChild;
      if (want === 'VIDEO' && m.fallback) node.poster = m.fallback;
      if (m.kind === 'video') node.onerror = () => { if (m.fallback) { box.innerHTML = '<img alt="">'; box.firstElementChild.src = m.fallback; } };
    }
    if (m.kind === 'hls') {
      if (node.dataset.hls !== m.src) m.attach(node, () => { w.cam.dead = true; fill(w); });
    } else if (m.src && node.getAttribute('src') !== m.src) node.src = m.src;
  }

  function makeWin(cam, x, y, s = 1) {
    if (wins.has(cam.id)) return;
    const el = document.createElement('section');
    el.className = 'camwin panel';
    el.innerHTML = `<header data-act="camdrag:${cam.id}"><div><h2></h2><p></p></div>${button(`cam:size:${cam.id}`, 'popout', 'Change size')}${button(`cam:close:${cam.id}`, 'close', 'Close')}</header><div class="view"></div>`;
    setText(el.querySelector('h2'), cam.name);
    el.style.zIndex = ++top;
    wrap.append(el);
    const w = { cam, el, x, y, s };
    wins.set(cam.id, w);
    place(w);
    fill(w);
  }

  function open(c) {
    if (wins.has(c.id)) return;
    const n = wins.size % 5;
    makeWin(c, 380 + n * 36, 90 + n * 36, 1);
    saveWins();
    card.close();
  }

  function popout() {
    if (!picked) return;
    const { id, name, lat, lon, src, img, video, look, hdg, road, where, hls, mp4, mjpeg, us, token, page } = picked;
    open({ id, name, lat, lon, src, img, video, look, hdg, road, where, hls, mp4, mjpeg, us, token, page });
  }

  function rest(on) {
    if (on) for (const f of ui.querySelectorAll('iframe')) f.remove();
    else refreshOpen();
    for (const v of ui.querySelectorAll('video')) {
      if (on) {
        v.pause();
        v._hls?.stopLoad();
      } else {
        v._hls?.startLoad(-1);
        v.play().catch(() => { });
      }
    }
    for (const w of wins.values()) {
      if (!w.cam.mjpeg) continue;
      if (on) w.el.querySelector('img')?.removeAttribute('src');
      else fill(w);
    }
  }

  function act(a) {
    const [, kind, ...id] = a.split(':');
    const w = wins.get(id.join(':'));
    if (!w) return;
    if (kind === 'close') {
      const v = w.el.querySelector('video');
      if (v) release(v);
      w.el.remove();
      wins.delete(w.cam.id);
    } else if (kind === 'size') {
      w.s = (w.s + 1) % sizes.length;
      place(w);
    }
    saveWins();
  }

  function dragStart(id, x, y) {
    const w = wins.get(id);
    if (!w) return false;
    w.el.style.zIndex = ++top;
    drag = { w, dx: x - w.x, dy: y - w.y };
    return true;
  }

  function dragMove(x, y) {
    if (!drag) return;
    drag.w.x = x - drag.dx;
    drag.w.y = y - drag.dy;
    place(drag.w);
  }

  function dragEnd() {
    if (drag) saveWins();
    drag = null;
  }

  function build(now) {
    builtAt = now;
    dirty = false;
    shown = 0;
    layer.begin(now);
    for (const c of cams) {
      if (c !== picked && !shows(c)) continue;
      shown++;
      layer.add(c, 1, c.hdg == null ? glyphs.camera : glyphs.cctv, live(c) ? ink : pale, 0, c.zoom, c === picked ? 1 : 0);
    }
    layer.end();
  }

  function findWork() {
    const { width: w, height: h, view } = globe;
    if (calm || view.z < 4.4 || queue.length > 40) return;
    for (const c of cams) {
      if (c.checked || c.zoom > view.z + 0.2) continue;
      globe.project(c.x, c.y, c.z, spot);
      if (spot.depth < 0 || spot.x < 0 || spot.x > w || spot.y < 0 || spot.y > h) continue;
      c.checked = true;
      queue.push(c);
      if (queue.length > 60) break;
    }
    pump();
  }

  let lookedAt = 0;
  function update(now, dt, quiet) {
    calm = quiet;
    layer.show = settings.cameras;
    if (!settings.cameras) return;
    if (sortAt && now > sortAt) spread();
    if (dirty && now - builtAt > 400) build(now);
    if (now - lookedAt > 1200) {
      lookedAt = now;
      findWork();
    }
    const z = globe.view.z;
    layer.size = clamp(9 + z * 1.1, 11, 19);
    layer.glyph = clamp((z - 2) * 1.4, 0, 1);
    layer.dot = 1.3;
  }

  function hit(x, y, reach) {
    if (!settings.cameras) return null;
    const z = globe.view.z;
    let best = null;
    let low = reach * reach;
    for (const c of cams) {
      if (c !== picked && (!shows(c) || c.zoom > z)) continue;
      globe.project(c.x, c.y, c.z, spot);
      if (spot.depth < 0.05) continue;
      const d = (spot.x - x) ** 2 + (spot.y - y) ** 2;
      if (d < low) { low = d; best = c; }
    }
    if (!best) return null;
    return {
      d: low * 1.3,
      same: best === picked,
      pick: () => select(best),
      tip: [best.name, `${live(best) ? 'Live camera' : 'Camera'}, ${from(best)}`],
      at: () => globe.project(best.x, best.y, best.z, spot),
    };
  }

  const entry = c => ({ title: c.name, sub: from(c), glyph: 'camera', tone: tones.cam, go: () => { select(c); return [c.lat, c.lon, Math.max(globe.view.z, 6.5)]; } });

  function search(q) {
    const t = q.toLowerCase();
    if (t.length < 3) return [];
    const out = [];
    for (const c of cams) {
      if (shows(c) && c.name.toLowerCase().includes(t)) out.push(c);
      if (out.length >= 10) break;
    }
    return out.map(c => ({ ...entry(c), kind: 'Camera' }));
  }

  const get = id => (byId.has(id) ? entry(byId.get(id)) : null);

  start();

  return {
    update, draw() { }, hit, search, get, open, popout, act, rest, dragStart, dragMove, dragEnd, setKey, setProxy, proxied,
    fill: refreshOpen,
    lend: f => { sky = f; },
    hasKey: () => key,
    keys,
    proxy: () => usState,
    blocked: () => [...blocked],
    count: () => shown,
    refresh: () => { dirty = true; builtAt = -1e9; sortAt = performance.now(); },
  };
}
