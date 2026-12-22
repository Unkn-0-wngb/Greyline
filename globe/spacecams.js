import { rad } from './util.js';
import { sunVector } from './globe.js';
import { clock } from './routes.js';

const player = 'https://www.youtube-nocookie.com';
const hour = 3600000;

const sen = 'UCkvW_7kp9LJrztmgA4q4bJQ';
const streams = [
  { by: 'Sen', id: 'fO9e9jnhYK8' },
  { by: 'NASA', id: '1NnJYU17ulc' },
  { by: 'NASA', id: '-7rurBIgjgw' },
];

export const spaceCams = new Map([
  [25544, { name: 'ISS', live: true, views: ['Earth', 'Outside', 'Crew'] }],
  [36395, { name: 'SDO', over: 'the Sun', views: ['Corona', 'Prominences', 'Sunspots'], sun: ['0171', '0304', 'HMIIC'] }],
  [60133, { name: 'GOES 19', over: 'the Americas', disc: 'star', sat: 'GOES19', by: 'NOAA/NESDIS/STAR' }],
  [51850, { name: 'GOES 18', over: 'the Pacific', disc: 'star', sat: 'GOES18', by: 'NOAA/NESDIS/STAR' }],
  [38552, { name: 'Meteosat 10', over: 'Europe and Africa', disc: 'eumetsat', lon: 0, scan: 'msg_fes', by: '© EUMETSAT' }],
  [28912, { name: 'Meteosat 9', over: 'the Indian Ocean', disc: 'eumetsat', lon: 45.5, scan: 'msg_iodc', by: '© EUMETSAT' }],
  [41836, { name: 'Himawari 9', over: 'Japan and Australia', disc: 'jma', lon: 140.7, by: 'Japan Meteorological Agency' }],
  [43013, { name: 'NOAA 20', day: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', night: 'VIIRS_NOAA20_DayNightBand' }],
  [54234, { name: 'NOAA 21', day: 'VIIRS_NOAA21_CorrectedReflectance_TrueColor', night: 'VIIRS_NOAA21_DayNightBand' }],
  [27424, { name: 'Aqua', day: 'MODIS_Aqua_CorrectedReflectance_TrueColor', night: 'MODIS_Aqua_Brightness_Temp_Band31_Night', heat: true }],
  [58928, { name: 'PACE', day: 'OCI_PACE_True_Color' }],
]);

const discs = {};
const swaths = {};
let changed = () => { };

export const onPicture = f => { changed = f; };

function ended(source) {
  const frame = [...document.querySelectorAll('iframe')].find(f => f.contentWindow === source);
  const s = frame && streams.find(s => s.id && frame.src.includes(`/embed/${s.id}?`));
  if (!s) return;
  s.id = '';
  s.by = 'Sen';
  changed();
}

addEventListener('message', e => {
  if (e.origin !== player || typeof e.data !== 'string' || e.data[0] !== '{') return;
  const m = JSON.parse(e.data);
  const video = m.info?.videoData;
  if (m.event === 'onError' || m.info?.playerState === 0 || (video?.author && !video.isLive)) ended(e.source);
  if (m.event !== 'onError' && !(m.info?.currentTime > 0)) return;
  for (const frame of document.querySelectorAll('.wait iframe')) if (frame.contentWindow === e.source) frame.parentNode.classList.remove('wait');
});

export function embed(box, src) {
  const old = box.querySelector('iframe');
  if (old?.getAttribute('src') === src) return;
  old?.remove();
  box.classList.add('wait');
  const frame = document.createElement('iframe');
  frame.allow = 'autoplay; encrypted-media';
  frame.sandbox = 'allow-scripts allow-same-origin';
  frame.tabIndex = -1;
  frame.onload = () => frame.contentWindow?.postMessage('{"event":"listening","id":1,"channel":"widget"}', player);
  frame.src = src;
  box.prepend(frame);
}

const loads = src => new Promise(done => {
  const i = new Image();
  i.onload = () => done(true);
  i.onerror = () => done(false);
  i.src = src;
});

function darkUnder(lon) {
  const [x, y] = sunVector(new Date());
  return Math.cos(lon * rad) * x + Math.sin(lon * rad) * y < -0.34;
}

async function findDisc(id) {
  const d = discs[id] ??= { asked: 0 };
  if (Date.now() - d.asked < 300000) return;
  d.asked = Date.now();
  const cam = spaceCams.get(id);
  try {
    if (cam.disc === 'star') {
      const src = `https://cdn.star.nesdis.noaa.gov/${cam.sat}/ABI/FD/GEOCOLOR/1808x1808.jpg`;
      const r = await fetch(src, { method: 'HEAD' });
      d.at = Date.parse(r.headers.get('last-modified')) || Date.now();
      d.src = `${src}?t=${d.at}`;
    } else if (cam.disc === 'jma') {
      const band = darkUnder(cam.lon) ? 'b13' : 'trm';
      for (let back = 20; back <= 70; back += 10) {
        const t = new Date(Math.floor((Date.now() - back * 60000) / 600000) * 600000);
        const iso = t.toISOString();
        const src = `https://www.data.jma.go.jp/mscweb/data/himawari/img/fd_/fd__${band}_${iso.slice(11, 13)}${iso.slice(14, 16)}.jpg?d=${iso.slice(0, 10)}`;
        if (!(await loads(src))) continue;
        d.at = +t;
        d.src = src;
        break;
      }
    } else {
      const layer = darkUnder(cam.lon) ? `${cam.scan}:ir108` : `${cam.scan}:rgb_naturalenhncd`;
      const edge = 6378137;
      d.at = 0;
      d.src = `https://view.eumetsat.int/geoserver/ows?service=WMS&request=GetMap&version=1.3.0&layers=${layer}&styles=&format=image/jpeg&crs=AUTO2:42003,1,${cam.lon},0&bbox=${-edge},${-edge},${edge},${edge}&width=1000&height=1000&bgcolor=0x000000&t=${Math.floor(Date.now() / 900000)}`;
    }
    changed();
  } catch { }
}

function box(lat, lon, polar) {
  const wide = 1000, high = 550;
  if (polar) {
    const north = lat > 0;
    const far = 6371000 * (1 + Math.sin((north ? 70 : 71) * rad)) * Math.tan(Math.PI / 4 - (Math.abs(lat) * rad) / 2);
    const turn = (north ? lon + 45 : lon) * rad;
    const x = far * Math.sin(turn);
    const y = far * Math.cos(turn) * (north ? -1 : 1);
    return [north ? 'EPSG:3413' : 'EPSG:3031', [x - wide * 1000, y - high * 1000, x + wide * 1000, y + high * 1000].map(Math.round)];
  }
  const up = high / 111.2;
  const side = wide / 111.2 / Math.cos(lat * rad);
  return ['EPSG:4326', [lat - up, lon - side, lat + up, lon + side].map(v => v.toFixed(3))];
}

function swath(id, lat, lon) {
  const had = swaths[id];
  if (had && Date.now() - had.at < 60000) return had;
  const cam = spaceCams.get(id);
  const [x, y, z] = sunVector(new Date());
  const height = Math.sin(lat * rad) * z + Math.cos(lat * rad) * (Math.cos(lon * rad) * x + Math.sin(lon * rad) * y);
  const noon = 90 - Math.abs(lat - Math.asin(z) / rad);
  const dark = noon < 9 || (cam.night && height < -0.1);
  const polar = Math.abs(lat) > 60 && id !== 58928;
  const layer = dark ? cam.night : cam.day;
  const when = new Date(Date.now() - 27 * hour);
  const on = when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (!layer) return { src: '', line: 'Too dark here for its camera' };
  const [crs, edges] = box(Math.max(-84, Math.min(84, lat)), lon, polar);
  const src = `https://wvs.earthdata.nasa.gov/api/v1/snapshot?REQUEST=GetSnapshot&TIME=${when.toISOString().slice(0, 10)}&BBOX=${edges}&CRS=${crs}&LAYERS=${layer}&FORMAT=image/jpeg&WIDTH=800&HEIGHT=440`;
  return (swaths[id] = { at: Date.now(), src, night: dark && !cam.heat, line: `${dark ? (cam.heat ? 'This area in infrared' : 'This area at night') : 'This area'}, ${on}` });
}

export function shot(id, view, lat, lon) {
  const cam = spaceCams.get(id);
  if (cam.live) {
    const s = streams[view] ?? streams[0];
    const origin = encodeURIComponent(location.origin);
    const video = s.id ? `${s.id}?` : `live_stream?channel=${sen}&`;
    return { kind: 'frame', src: `${player}/embed/${video}autoplay=1&mute=1&controls=0&playsinline=1&rel=0&enablejsapi=1&origin=${origin}`, line: `Live from ${s.by} on YouTube` };
  }
  if (cam.sun) {
    return { kind: 'image', whole: true, src: `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_${cam.sun[view] ?? cam.sun[0]}.jpg?t=${Math.floor(Date.now() / 900000)}`, line: 'New picture every 15 minutes', by: 'courtesy of NASA/SDO and the AIA, EVE, and HMI science teams' };
  }
  if (cam.disc) {
    findDisc(id);
    const d = discs[id];
    return { kind: 'image', whole: true, src: d.src || '', line: d.at ? `Taken at ${clock(d.at)}` : d.src ? 'Refreshed every 15 minutes' : '', by: cam.by };
  }
  return { kind: 'image', ...swath(id, lat, lon), by: 'NASA Worldview' };
}
