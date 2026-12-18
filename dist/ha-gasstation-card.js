/* ha-gasstation-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Logik ohne DOM: Tankerkönig-Sensoren finden, zu Tankstellen bündeln, Preise und Wochenprofil auswerten.

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const FUELS = { e10: 'Super E10', e5: 'Super E5', diesel: 'Diesel' };
const FUEL_ORDER = ['e10', 'e5', 'diesel'];

/** Sorte aus Attribut oder Entitäts-ID: …_super_e10 → e10, …_super / …_e5 → e5, …_diesel → diesel. */
function fuelOf(entityId, attrs = {}) {
  const f = String(attrs.fuel_type || '').toLowerCase();
  if (FUELS[f]) return f;
  const id = String(entityId);
  if (/_e10(_\d+)?$/.test(id)) return 'e10';
  if (/_diesel(_\d+)?$/.test(id)) return 'diesel';
  if (/_(super|e5|super_e5)(_\d+)?$/.test(id)) return 'e5';
  return null;
}

const stripFuel = (id) => String(id).replace(/^sensor\./, '').replace(/_(super_e10|super_e5|e10|e5|super|diesel)(_\d+)?$/, '');

const BRANDS = { ESSO: 'Esso', ARAL: 'Aral', SHELL: 'Shell', CLASSIC: 'Classic', BFT: 'bft', STAR: 'star', AGIP: 'Agip', TOTAL: 'Total', TOTALENERGIES: 'TotalEnergies', AVIA: 'Avia', OIL: 'OIL!', WESTFALEN: 'Westfalen', HEM: 'HEM', JET: 'JET', Q1: 'Q1', REWE: 'REWE', SVG: 'SVG', ED: 'ED', MUNDORF: 'Mundorf' };

/** „ARAL“ → „Aral“, „bft“ bleibt. */
function brandName(brand) {
  const b = String(brand || '').trim();
  if (!b) return '';
  return BRANDS[b.toUpperCase()] || b;
}

/** Straßen in Großbuchstaben lesbar machen: „KÖNIGSWINTERER STR.“ → „Königswinterer Str.“ */
function niceStreet(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  if (!t || t !== t.toUpperCase() || !/[A-ZÄÖÜ]{3}/.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s\-(/])([a-zäöüß])/g, (m, a, c) => a + c.toUpperCase());
}

/** Sieht ein Sensor nach Spritpreis aus? Für Sensoren, die nicht von der Integration Tankerkönig kommen. */
function looksLikeFuelPrice(id, state) {
  if (!String(id).startsWith('sensor.') || !state) return false;
  const a = state.attributes || {};
  if (/tankerkoenig|tankerkönig/i.test(a.attribution || '') || (a.fuel_type && a.station_name !== undefined)) return true;
  if (!fuelOf(id, a)) return false;
  const unit = String(a.unit_of_measurement || '');
  const named = /benzin|sprit|tankstelle|fuel|kraftstoff/i.test(`${id} ${a.friendly_name || ''}`);
  return named && (!unit || /€|eur/i.test(unit));
}

/** „Benzinpreis ESSO Tankstelle St. Augustiner Str. Super E10“ → { brand: 'Esso', street: 'St. Augustiner Str.' } */
function parseName(name) {
  const t = String(name || '').replace(/_/g, ' ').replace(/^(benzinpreis|spritpreis|tankstelle)\s+/i, '').replace(/\s+(super\s*e10|super\s*e5|super\s*plus|super|e10|e5|diesel)$/i, '').trim();
  const w = t.split(/\s+/);
  const brand = brandName(w.shift() || '');
  const street = niceStreet(w.join(' ').replace(/^tankstelle\b\s*/i, ''));
  return { brand, street };
}

const toEntry = (x) => (typeof x === 'string' ? { entity: x } : x && typeof x === 'object' ? { ...x, entity: x.entity || x.entity_id } : null);

/** Entfernung in km (Luftlinie). */
function distanceKm(a, b) {
  if (!a || !b || ![a.lat, a.lon, b.lat, b.lon].every(Number.isFinite)) return null;
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Standort von Home: zone.home, sonst hass.config. */
function homeOf(hass) {
  const z = hass.states && hass.states['zone.home'];
  const a = (z && z.attributes) || {};
  const lat = Number(a.latitude !== undefined ? a.latitude : hass.config && hass.config.latitude);
  const lon = Number(a.longitude !== undefined ? a.longitude : hass.config && hass.config.longitude);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

/**
 * Alle Tankstellen der Integration Tankerkönig finden (oder die in config.entities genannten Preissensoren)
 * und je Tankstelle bündeln: { key, brand, street, city, lat, lon, km, fuels: { e10: id, … }, open: id }.
 */
function findStations(hass, config = {}) {
  const states = hass.states || {};
  const reg = Object.values(hass.entities || {});
  const regOf = (id) => (hass.entities && hass.entities[id]) || null;
  const manual = Array.isArray(config.entities) && config.entities.length;
  let entries;
  if (manual) {
    entries = config.entities.map(toEntry).filter((e) => e && e.entity);
  } else {
    // 1. Integration Tankerkönig laut Register, 2. sonst alles, was nach Spritpreis aussieht (Attribute, Einheit €, Name)
    const ids = new Set(reg.filter((e) => e.platform === 'tankerkoenig' && String(e.entity_id).startsWith('sensor.')).map((e) => e.entity_id));
    // Eigene Sensoren nur, solange es keine von Tankerkönig gibt – sonst stünde dieselbe Tankstelle doppelt da.
    if (!ids.size) for (const id of Object.keys(states)) if (looksLikeFuelPrice(id, states[id])) ids.add(id);
    const ex = new Set((config.exclude || []).map(String));
    entries = [...ids].filter((id) => !ex.has(id)).map((entity) => ({ entity }));
  }
  const names = config.names || {};
  const home = homeOf(hass);
  const byKey = new Map();
  const order = [];
  for (const e of entries) {
    const s = states[e.entity];
    const a = (s && s.attributes) || {};
    const fuel = e.fuel || fuelOf(e.entity, a);
    if (!fuel) continue;
    const r = regOf(e.entity);
    const key = (r && r.device_id) || (a.street ? `${a.brand}|${a.street}|${a.house_number}` : stripFuel(e.entity));
    let st = byKey.get(key);
    if (!st) {
      const lat = Number(a.latitude);
      const lon = Number(a.longitude);
      let brand = brandName(a.brand);
      let street = [niceStreet(a.street), a.house_number].filter(Boolean).join(' ');
      if (!brand) {
        const p = parseName(a.friendly_name || stripFuel(e.entity));
        brand = p.brand;
        if (!street) street = p.street;
      }
      st = { key, brand, street, city: niceStreet(a.city || ''), postcode: a.postcode || '', lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null, fuels: {}, open: null, device: r && r.device_id };
      byKey.set(key, st);
      order.push(st);
    }
    if (!st.fuels[fuel]) st.fuels[fuel] = e.entity;
    const nm = e.name || names[e.entity];
    if (nm) st.custom = nm;
  }
  // Geöffnet-Sensor derselben Tankstelle (gleiches Gerät, sonst gleicher Name)
  for (const st of order) {
    let open = null;
    if (st.device) {
      const b = reg.find((x) => x.platform === 'tankerkoenig' && x.device_id === st.device && String(x.entity_id).startsWith('binary_sensor.'));
      if (b) open = b.entity_id;
    }
    if (!open) {
      const any = Object.values(st.fuels)[0];
      const guess = `binary_sensor.${stripFuel(any)}_status`;
      const guess2 = `binary_sensor.${stripFuel(any)}`;
      open = states[guess] ? guess : states[guess2] ? guess2 : null;
    }
    st.open = open;
    st.km = distanceKm(home, st);
    st.name = st.custom || st.brand;
    if (names[st.key]) st.name = names[st.key];
  }
  return order;
}

/** Sorten, die mindestens eine Tankstelle hat, in fester Reihenfolge. */
function fuelsAvailable(stations) {
  return FUEL_ORDER.filter((f) => stations.some((s) => s.fuels[f]));
}

/** Preis in Euro oder null. */
function price(state) {
  if (!state) return null;
  const v = parseFloat(state.state);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** 1.689 → { main: '1,68', sup: '9' } – so wie an der Tankstelle. */
function splitPrice(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return { main: '–', sup: '' };
  const s = (Math.round(v * 1000) / 1000).toFixed(3);
  return { main: s.slice(0, -1).replace('.', ','), sup: s.slice(-1) };
}

/** „101,34 €“ */
const euro = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : `${v.toFixed(2).replace('.', ',')} €`);

/** Unterschied in Cent: „+4 ct“, „−1 ct“, „±0 ct“ (auf ganze Cent, unter 0,5 ct = ±0). */
function ctText(d) {
  if (d === null || d === undefined || !Number.isFinite(d)) return '';
  const c = Math.round(d * 100);
  if (c === 0) return '±0 ct';
  return c > 0 ? `+${c} ct` : `−${-c} ct`;
}

/** „1,3 km“ */
const kmText = (k) => (k === null || k === undefined ? '' : k < 10 ? `${k.toFixed(1).replace('.', ',')} km` : `${Math.round(k)} km`);

const toMs = (t) => (typeof t === 'number' ? (t < 1e11 ? t * 1000 : t) : Date.parse(t));

/** Verlauf aus history/history_during_period in [{t, v}] umwandeln. */
function historyPoints(list) {
  const out = [];
  for (const p of list || []) {
    const v = parseFloat(p.s !== undefined ? p.s : p.state);
    const t = toMs(p.lu !== undefined ? p.lu : p.lc !== undefined ? p.lc : p.last_updated || p.last_changed);
    if (Number.isFinite(v) && v > 0 && Number.isFinite(t)) out.push({ t, v });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Wochentag 0 = Montag. */
const weekday = (d) => (d.getDay() + 6) % 7;

/** Stundenwerte (recorder/statistics_during_period, period hour) zu Wochenprofil [7][24] mitteln. */
function buildProfile(stats) {
  const sum = Array.from({ length: 7 }, () => Array(24).fill(0));
  const n = Array.from({ length: 7 }, () => Array(24).fill(0));
  let samples = 0;
  for (const r of stats || []) {
    const v = r.mean;
    const t = toMs(r.start);
    if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(t)) continue;
    const d = new Date(t);
    sum[weekday(d)][d.getHours()] += v;
    n[weekday(d)][d.getHours()] += 1;
    samples++;
  }
  const cell = sum.map((row, w) => row.map((s, h) => (n[w][h] ? s / n[w][h] : null)));
  const hour = Array.from({ length: 24 }, (_, h) => {
    let s = 0;
    let c = 0;
    for (let w = 0; w < 7; w++) { s += sum[w][h]; c += n[w][h]; }
    return c ? s / c : null;
  });
  const vals = cell.flat().filter((v) => v !== null);
  return { cell, hour, samples, min: vals.length ? Math.min(...vals) : null, max: vals.length ? Math.max(...vals) : null };
}

/** Üblicher Preis zu einem Zeitpunkt: gleicher Wochentag und Stunde, sonst Mittel dieser Stunde. */
function typicalAt(profile, date) {
  if (!profile) return null;
  const v = profile.cell[weekday(date)][date.getHours()];
  return v !== null ? v : profile.hour[date.getHours()];
}

/** Mehrere Profile (alle Tankstellen) zu einem mitteln: wann ist es hier allgemein günstig? */
function mergeProfiles(list) {
  const ps = (list || []).filter((p) => p && p.samples);
  if (!ps.length) return null;
  const cell = Array.from({ length: 7 }, (_, w) => Array.from({ length: 24 }, (_, h) => {
    const v = ps.map((p) => p.cell[w][h]).filter((x) => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }));
  const hour = Array.from({ length: 24 }, (_, h) => {
    const v = ps.map((p) => p.hour[h]).filter((x) => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  });
  const vals = cell.flat().filter((v) => v !== null);
  return { cell, hour, samples: ps.reduce((a, p) => a + p.samples, 0), min: Math.min(...vals), max: Math.max(...vals) };
}

/** Stufe einer Zelle im Wochenprofil: Aufschlag gegenüber der günstigsten Stunde der Woche. */
function heat(v, min) {
  if (v === null || v === undefined || min === null) return 'none';
  const c = (v - min) * 100;
  if (c < 2.5) return 'good';
  if (c < 6) return 'warn';
  return 'bad';
}

/** Die nächsten Stunden mit üblichem Preis, dazu die günstigste und teuerste. */
function nextHours(profile, from, count = 12) {
  const out = [];
  const base = new Date(from);
  base.setMinutes(0, 0, 0);
  for (let i = 0; i < count; i++) {
    const d = new Date(base.getTime() + i * 3600000);
    out.push({ date: d, hour: d.getHours(), v: typicalAt(profile, d) });
  }
  const known = out.filter((x) => x.v !== null);
  const best = known.length ? known.reduce((a, b) => (b.v < a.v ? b : a)) : null;
  const worst = known.length ? known.reduce((a, b) => (b.v > a.v ? b : a)) : null;
  return { hours: out, best, worst };
}

const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Reihen sortieren: geöffnete nach Preis, dann geschlossene, dann ohne Preis. */
function sortRows(rows, by = 'price') {
  const rank = (r) => (r.cur === null ? 2 : r.isOpen === false ? 1 : 0);
  return rows.slice().sort((a, b) => rank(a) - rank(b) || (by === 'distance' ? (a.km ?? 99) - (b.km ?? 99) : (a.cur ?? 9) - (b.cur ?? 9)) || (a.km ?? 99) - (b.km ?? 99) || a.name.localeCompare(b.name, 'de'));
}

/** Ist das die Lieblingstankstelle? `fav` ist ein Preissensor der Tankstelle oder ein Text wie „Q1 Fränkische“. */
function isFavorite(st, fav) {
  if (!fav || !st) return false;
  const f = String(fav).trim();
  if (/^sensor\./.test(f)) return Object.values(st.fuels || {}).includes(f);
  const hay = `${st.name} ${st.brand} ${st.street}`.toLowerCase();
  return f.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

/** Zusammenfassung für den Kopf: Lieblingstankstelle gegen die günstigste, sonst günstigste und Spanne. */
function summary(rows, liters = 60, fav = null) {
  const open = rows.filter((r) => r.cur !== null && r.isOpen !== false);
  if (!open.length) return { text: rows.some((r) => r.cur !== null) ? 'Gerade hat keine Tankstelle geöffnet' : 'Noch keine Preise', tone: 'none', best: null };
  const tie = (r) => (isFavorite(r, fav) ? -1 : 0) + (r.km ?? 99) / 1000;
  const best = open.reduce((a, b) => (b.cur < a.cur - 0.0004 || (Math.abs(b.cur - a.cur) <= 0.0004 && tie(b) < tie(a)) ? b : a));
  const worst = open.reduce((a, b) => (b.cur > a.cur ? b : a));
  const p = splitPrice(best.cur);
  const f = fav ? rows.find((r) => isFavorite(r, fav) && r.cur !== null) : null;
  if (f) {
    const fp = splitPrice(f.cur);
    const head = `${f.name}${f.street ? ` ${f.street}` : ''} ${fp.main}${fp.sup} €`;
    if (f.isOpen === false) return { text: `${head}, gerade geschlossen · am günstigsten: ${best.name} ${p.main}${p.sup} €`, tone: 'warn', best };
    const d = f.cur - best.cur;
    if (d < 0.005) return { text: `${head} · gerade am günstigsten`, tone: 'good', best };
    return { text: `${head} · ${ctText(d)} ggü. ${best.name}${best.street ? ` ${best.street}` : ''} (${euro(d * liters)} bei ${liters} L)`, tone: d >= 0.03 ? 'warn' : 'good', best };
  }
  const spread = worst.cur - best.cur;
  const save = spread > 0.004 ? ` · ${euro(spread * liters)} weniger als bei ${worst.name}` : '';
  return { text: `Am günstigsten: ${best.name}${best.street ? ` ${best.street}` : ''} · ${p.main}${p.sup} €${save}`, tone: 'good', best };
}

const hm = (t) => {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return String(t || '');
  if (m[1] === '23' && m[2] === '59') return '24:00';
  return `${Number(m[1])}:${m[2]}`;
};

/** Antwort von tankerkoenig.get_opening_times → ['Mo-Fr 6:00–22:00', …] bzw. ['rund um die Uhr']. */
function openingLines(resp) {
  const list = (resp && resp.opening_times) || [];
  const out = list.map((o) => {
    const t = `${hm(o.start_time)}–${hm(o.end_time)}`;
    return t === '0:00–24:00' ? `${o.days === 'Mo-So' ? '' : `${o.days} `}rund um die Uhr`.trim() : `${o.days} ${t}`.trim();
  });
  return out;
}


const VERSION = '0.1.5';
const DESIGN_W = 1280;
const DESIGN_H = 1024;
const HOUR = 3600000;
const SPAN = 48; // Stunden im Verlauf

const P = {
  pump: '<path d="M4 20V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15M3 20h12M7 8h4"/><path d="M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3"/>',
  chart: '<path d="M4 19h16M6 16l4-5 3 3 5-7"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
};
const ic = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const priceHtml = (v) => {
  const p = splitPrice(v);
  return `${p.main}<sup>${p.sup}</sup>`;
};

const STYLE = `
:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;font-family:Inter,Roboto,system-ui,sans-serif;background:var(--bg);
  --bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;
  --accent:#F2B544;--good:#1E9E7A;--warn:#C98A00;--bad:#D64545}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;
  --good:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B}
*{box-sizing:border-box;margin:0}
.stage{position:absolute;left:0;top:0;width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;padding:16px;display:grid;gap:12px;
  grid-template-columns:456px minmax(0,1fr);grid-template-rows:96px minmax(0,1fr);background:var(--bg);color:var(--text);font-size:13px;line-height:1.3}
.c{background:var(--card);border-radius:12px;padding:16px;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;position:relative}
h3{font-size:11.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:8px;min-height:22px;white-space:nowrap}
h3 .r{margin-left:auto;letter-spacing:0;text-transform:none;font-weight:600}
.num{font-variant-numeric:tabular-nums}
.mu{color:var(--muted)}
sup{font-size:.55em;vertical-align:.7em;margin-left:1px}
svg.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;border:0;background:none;padding:0;text-align:left}
.pill{font-size:12px;font-weight:700;padding:3px 9px;border-radius:20px;background:var(--inner);color:var(--muted);display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.pill.good{background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}
.pill.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}
.pill.bad{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}

.head{grid-column:1/3;flex-direction:row;align-items:center;gap:18px;padding:14px 22px}
.head .ico{width:52px;height:52px;border-radius:12px;background:var(--inner);display:grid;place-items:center;flex:none}
.head .ico svg{width:28px;height:28px}
.head .t{flex:1;min-width:0}
.head .t b{font-size:26px;font-weight:700;display:block}
.head .t span{font-size:15px;font-weight:600;display:block;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.head .t span.good{color:var(--good)}.head .t span.warn{color:var(--warn)}
.star{color:var(--accent);margin-right:4px}
.top .nm b .star{display:inline;font-size:inherit;color:var(--accent);margin:0 8px 0 0}
.seg{display:flex;border:1px solid var(--border);border-radius:10px;overflow:hidden;flex:none}
.seg button{height:44px;padding:0 16px;font-size:14px;font-weight:700;color:var(--muted)}
.seg button+button{border-left:1px solid var(--border)}
.seg button.on{background:var(--inner);color:var(--text)}
.head .clock{text-align:right;flex:none}
.head .clock b{font-size:34px;font-weight:700;display:block;line-height:1}
.head .clock span{font-size:13px;color:var(--muted)}

.list{padding:12px 10px 10px}
.list h3{padding:0 8px 4px}
.rows{display:flex;flex-direction:column;min-height:0;flex:1}
.row{display:grid;grid-template-columns:minmax(0,1fr) 52px 76px 60px;align-items:center;gap:8px;width:100%;padding:0 8px;border-radius:10px;flex:none}
.row+.row{border-top:1px solid var(--line)}
.row.sel{background:var(--inner);border-top-color:transparent}
.row.sel+.row{border-top-color:transparent}
.row .nm{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px}
.row .nm b{font-weight:700}
.row .nm .st{color:var(--muted);font-weight:500}
.row .nm .sub{display:block;font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .km{font-size:12.5px;color:var(--muted);text-align:right;white-space:nowrap}
.row .v{font-size:19px;font-weight:700;text-align:right;white-space:nowrap}
.row .d{justify-self:end}
.row.shut .nm,.row.shut .v{opacity:.45}
.row.best .v{color:var(--good)}
.tag{font-size:10.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.5px}

.det{padding:18px 20px;gap:14px}
.top{display:flex;align-items:flex-start;gap:16px}
.top .nm{flex:1;min-width:0}
.top .nm b{font-size:28px;font-weight:700;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.top .nm span{display:block;font-size:13.5px;color:var(--muted);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.top .nm .oh{font-size:13px;margin-top:3px}
.top .nm .facts{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.top .big{text-align:right}
.top .big b{font-size:64px;font-weight:700;line-height:.95;display:block;white-space:nowrap}
.top .big b small{font-size:22px;color:var(--muted);font-weight:600;margin-left:4px}
.top .big b.good{color:var(--good)}
.top .big span{font-size:13px;color:var(--muted);display:block;margin-top:6px}
.box{background:var(--inner);border-radius:10px;padding:12px 14px}
.chart{display:block;width:100%;height:236px}
.chart .grid line{stroke:var(--line);stroke-width:1}
.chart text{fill:var(--muted);font-size:11px;font-family:inherit}
.chart .oth{fill:none;stroke:var(--muted);stroke-width:1;opacity:.2}
.chart .low{fill:none;stroke:var(--good);stroke-width:1.6;stroke-dasharray:4 4}
.chart .act{fill:none;stroke:var(--text);stroke-width:2.6;stroke-linejoin:round}
.chart .now{stroke:var(--accent);stroke-width:2}
.chart .dot{fill:var(--accent)}
.legend{display:flex;gap:16px;font-size:12px;color:var(--muted);margin-top:6px}
.legend i{display:inline-block;width:18px;height:0;border-top:2.6px solid var(--text);vertical-align:middle;margin-right:6px}
.legend i.o{border-top:1.5px solid var(--muted);opacity:.6}
.legend i.l{border-top:2px dashed var(--good)}
.hm{display:grid;grid-template-columns:30px repeat(24,minmax(0,1fr));gap:2px}
.hm .h{font-size:10.5px;color:var(--muted);text-align:center;height:16px}
.hm .w{font-size:11.5px;font-weight:700;color:var(--muted);display:flex;align-items:center}
.hm .w.today{color:var(--text)}
.hm .x{height:26px;border-radius:4px;display:grid;place-items:center;font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;background:var(--card);color:var(--muted)}
.hm .x.good{background:color-mix(in srgb,var(--good) 22%,var(--card));color:var(--text)}
.hm .x.warn{background:color-mix(in srgb,var(--warn) 30%,var(--card));color:var(--text)}
.hm .x.bad{background:color-mix(in srgb,var(--bad) 34%,var(--card));color:var(--text)}
.hm .x.cur{outline:2.5px solid var(--accent);outline-offset:-1px}
.next{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:6px}
.next div{background:var(--card);border-radius:8px;padding:7px 2px 6px;text-align:center}
.next div b{display:block;font-size:16px;font-weight:700}
.next div span{display:block;font-size:11px;color:var(--muted)}
.next div.best{box-shadow:inset 0 0 0 2px var(--good)}
.next div.worst{box-shadow:inset 0 0 0 2px var(--bad)}
.next div.best span,.next div.worst span{font-weight:700}
.next div.best span{color:var(--good)}.next div.worst span{color:var(--bad)}
.hint{font-size:12.5px;color:var(--muted);margin-top:8px}
.empty{flex:1;display:grid;place-items:center;text-align:center;color:var(--muted);font-size:14px;padding:20px}
`;

class HaGasstationCard extends HTMLElement {
  setConfig(config) {
    if (config && config.entities !== undefined && !Array.isArray(config.entities)) {
      throw new Error('ha-gasstation-card: "entities" muss eine Liste sein, z. B. - sensor.aral_super_e10');
    }
    this._config = { theme: 'light', days: 28, liters: 60, fuel: 'e10', sort: 'price', ...(config || {}) };
    this._fuel = String(this._config.fuel).toLowerCase();
    this._stations = null;
    this._data = {};
    this._queue();
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!this._config) return;
    if (!old || old.entities !== hass.entities) this._stations = null;
    if (this.isConnected && !this._root) this._build();
    const d = this._data[this._fuel];
    if (!d || Date.now() - d.loaded > 10 * 60000) this._load();
    this._queue();
  }

  getCardSize() {
    return 12;
  }

  connectedCallback() {
    if (this._hass && this._config && !this._root) this._build();
    this._timer = setInterval(() => { this._load(); this._queue(); }, 10 * 60000);
    this._clock = setInterval(() => this._queue(), 30000);
    if (typeof ResizeObserver !== 'undefined' && this._root && !this._ro) {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    clearInterval(this._clock);
    if (this._ro) this._ro.disconnect();
    this._ro = null;
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.style.height = String(this._config.height || 'calc(100vh - var(--header-height, 56px))');
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="stage" id="stage"></div>`;
    this._root = this.shadowRoot;
    this._stage = this._root.getElementById('stage');
    this._root.addEventListener('click', (ev) => this._onClick(ev));
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
  }

  /** Die Entwurfsfläche 1280 × 1024 als Ganzes auf die verfügbare Größe skalieren und mittig setzen. */
  _fit() {
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h || !this._stage) return;
    const k = Math.min(w / DESIGN_W, h / DESIGN_H);
    this._stage.style.transform = `translate(${Math.max(0, (w - DESIGN_W * k) / 2)}px, ${Math.max(0, (h - DESIGN_H * k) / 2)}px) scale(${k})`;
  }

  _queue() {
    if (this._raf || !this._root) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      try {
        this._render();
      } catch (e) {
        console.error('ha-gasstation-card:', e);
      }
    });
  }

  _getStations() {
    if (!this._stations) {
      this._stations = findStations(this._hass, this._config);
      const fs = fuelsAvailable(this._stations);
      if (fs.length && !fs.includes(this._fuel)) this._fuel = fs[0];
    }
    return this._stations;
  }

  /** Verlauf der letzten 48 Stunden und Stundenmittel der letzten Wochen für die gewählte Sorte holen. */
  async _load() {
    if (!this._hass || !this._config) return;
    const fuel = this._fuel;
    if (this._loading === fuel) return;
    const ids = this._getStations().map((s) => s.fuels[fuel]).filter(Boolean);
    if (!ids.length) return;
    this._loading = fuel;
    const d = (this._data[fuel] = this._data[fuel] || { hist: {}, prof: {} });
    d.loaded = Date.now();
    const now = new Date();
    try {
      const hist = await this._hass.callWS({
        type: 'history/history_during_period',
        start_time: new Date(now.getTime() - (SPAN + 2) * HOUR).toISOString(),
        end_time: now.toISOString(),
        entity_ids: ids,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
      for (const id of ids) d.hist[id] = historyPoints(hist && hist[id]);
    } catch (e) {
      console.warn('ha-gasstation-card: Verlauf nicht geladen', e);
    }
    try {
      const days = Math.max(1, Number(this._config.days) || 28);
      const stats = await this._hass.callWS({
        type: 'recorder/statistics_during_period',
        start_time: new Date(now.getTime() - days * 24 * HOUR).toISOString(),
        end_time: now.toISOString(),
        statistic_ids: ids,
        period: 'hour',
        types: ['mean'],
      });
      for (const id of ids) d.prof[id] = buildProfile(stats && stats[id]);
      d.all = mergeProfiles(ids.map((id) => d.prof[id]));
    } catch (e) {
      console.warn('ha-gasstation-card: Statistik nicht geladen', e);
    }
    this._loading = null;
    this._queue();
  }

  _rows() {
    const states = this._hass.states;
    const d = this._data[this._fuel] || { hist: {}, prof: {} };
    const rows = this._getStations().filter((s) => s.fuels[this._fuel]).map((s) => {
      const id = s.fuels[this._fuel];
      const st = states[id];
      const o = s.open && states[s.open];
      const isOpen = o ? (o.state === 'on' ? true : o.state === 'off' ? false : null) : null;
      return { ...s, id, state: st, cur: price(st), isOpen, since: st && st.last_changed ? new Date(st.last_changed) : null, hist: d.hist[id], prof: d.prof[id] };
    });
    return sortRows(rows, this._config.sort);
  }

  _render() {
    const h = this._hass;
    const c = this._config;
    if (!h || !c || !this._stage) return;
    const dark = c.theme === 'dark' || (c.theme === 'auto' && h.themes && h.themes.darkMode);
    this.setAttribute('data-theme', dark ? 'dark' : 'light');
    this._fit();
    const now = this._now ? this._now() : new Date();
    const rows = this._rows();
    if (!rows.length) {
      this._stage.innerHTML = `<div class="c head">${this._headHtml(now, { text: 'Keine Tankstellen gefunden', tone: 'none' })}</div>
        <div class="c" style="grid-column:1/3"><div class="empty"><div>Keine Spritpreis-Sensoren gefunden.<br>Unter <b>entities</b> lassen sie sich einzeln eintragen, z. B. <b>- sensor.benzinpreis_q1_scherer_super_e10</b>.</div></div></div>`;
      return;
    }
    const sum = summary(rows, Number(c.liters) || 60, c.favorite);
    this._best = sum.best ? sum.best.id : null;
    if (!this._selKey || !rows.some((r) => r.key === this._selKey)) {
      const pre = (c.selected && rows.find((r) => Object.values(r.fuels).includes(c.selected))) || (c.favorite && rows.find((r) => isFavorite(r, c.favorite)));
      this._selKey = (pre || sum.best || rows[0]).key;
    }
    const sel = rows.find((r) => r.key === this._selKey);
    this._stage.innerHTML = `<div class="c head">${this._headHtml(now, sum)}</div>
      <div class="c list">${this._listHtml(rows)}</div>
      <div class="c det">${this._detailHtml(sel, rows, now)}</div>`;
  }

  _headHtml(now, sum) {
    const date = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    const fs = this._stations ? fuelsAvailable(this._stations) : [];
    const seg = fs.length > 1 ? `<div class="seg">${fs.map((f) => `<button data-a="fuel" data-f="${f}" class="${f === this._fuel ? 'on' : ''}">${esc(FUELS[f].replace('Super ', ''))}</button>`).join('')}</div>` : '';
    return `<div class="ico">${ic('pump')}</div>
      <div class="t"><b>${esc(this._config.title || 'Tanken')}</b><span class="${sum.tone}">${esc(sum.text)}</span></div>
      ${seg}
      <div class="clock"><b class="num">${hhmm(now)}</b><span>${esc(date)}</span></div>`;
  }

  _listHtml(rows) {
    const avail = 884 - 22 - 24 - 4;
    const rh = Math.max(30, Math.min(52, Math.floor(avail / rows.length)));
    const two = rh >= 44;
    const best = rows.find((r) => r.id === this._best);
    const row = (r) => {
      const where = [r.street, r.isOpen === false ? 'geschlossen' : ''].filter(Boolean).join(' · ');
      const isBest = r.id === this._best || (best && r.cur !== null && r.isOpen !== false && Math.abs(r.cur - best.cur) < 0.0005);
      let pill = '';
      if (r.cur === null) pill = '<span class="tag">kein Preis</span>';
      else if (r.isOpen === false) pill = '<span class="tag">zu</span>';
      else if (isBest) pill = '<span class="pill good">günstig</span>';
      else if (best) {
        const dct = (r.cur - best.cur) * 100;
        pill = `<span class="pill ${dct >= 6 ? 'bad' : dct >= 3 ? 'warn' : ''}">${esc(ctText(r.cur - best.cur))}</span>`;
      }
      const star = isFavorite(r, this._config.favorite) ? '<span class="star">★</span>' : '';
      const nm = two
        ? `${star}<b>${esc(r.name)}</b><span class="sub">${esc(where)}</span>`
        : `${star}<b>${esc(r.name)}</b> <span class="st">${esc(r.street)}</span>`;
      return `<button class="row${r.key === this._selKey ? ' sel' : ''}${r.isOpen === false ? ' shut' : ''}${isBest ? ' best' : ''}" style="height:${rh}px" data-a="sel" data-k="${esc(r.key)}">
        <span class="nm">${nm}</span>
        <span class="km num">${esc(kmText(r.km))}</span>
        <span class="v num">${priceHtml(r.cur)}</span>
        <span class="d">${pill}</span></button>`;
    };
    return `<h3>${esc(FUELS[this._fuel])} · ${rows.length} Tankstellen<span class="r">Entfernung · €/L · ggü. günstigster</span></h3><div class="rows">${rows.map(row).join('')}</div>`;
  }

  /** Stufenlinie: Preise springen, sie gleiten nicht. */
  _steps(pts, x, y, t0, t1, endV) {
    const list = (pts || []).filter((p) => p.t <= t1);
    let start = null;
    for (const p of list) if (p.t <= t0) start = p;
    const seg = list.filter((p) => p.t > t0);
    if (start) seg.unshift({ t: t0, v: start.v });
    if (!seg.length) return '';
    let d = `M${x(seg[0].t).toFixed(1)} ${y(seg[0].v).toFixed(1)}`;
    for (let i = 1; i < seg.length; i++) d += `H${x(seg[i].t).toFixed(1)}V${y(seg[i].v).toFixed(1)}`;
    const last = endV !== null && endV !== undefined ? endV : seg[seg.length - 1].v;
    d += `H${x(t1).toFixed(1)}`;
    if (Math.abs(last - seg[seg.length - 1].v) > 1e-6) d += `V${y(last).toFixed(1)}`;
    return d;
  }


  /** Öffnungszeiten über den Dienst tankerkoenig.get_opening_times holen (einmal am Tag je Tankstelle). */
  _loadOpening(id) {
    this._oh = this._oh || {};
    const c = this._oh[id];
    if (!id || !this._hass || (c && (c.busy || Date.now() - c.at < 24 * HOUR))) return c;
    this._oh[id] = { ...(c || {}), busy: true, at: Date.now() };
    this._hass.callWS({ type: 'call_service', domain: 'tankerkoenig', service: 'get_opening_times', target: { entity_id: id }, return_response: true })
      .then((res) => {
        const r = (res && res.response && (res.response[id] || res.response)) || null;
        this._oh[id] = { at: Date.now(), lines: openingLines(r), overrides: (r && r.overrides) || [] };
        this._queue();
      })
      .catch(() => { this._oh[id] = { at: Date.now(), lines: [] }; });
    return this._oh[id];
  }

  _detailHtml(r, rows, now) {
    const liters = Number(this._config.liters) || 60;
    const addr = [r.street, [r.postcode, r.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const best = rows.find((x) => x.id === this._best);
    const oh = r.open ? this._loadOpening(r.open) : null;
    const ohText = oh && oh.lines && oh.lines.length ? `Geöffnet ${oh.lines.join(' · ')}` : '';
    const ovr = oh && oh.overrides && oh.overrides.length ? ` · Abweichend: ${oh.overrides.map(String).join(', ')}` : '';
    const facts = [
      r.km !== null ? `<span class="pill">${esc(kmText(r.km))} Luftlinie</span>` : '',
      r.isOpen === true ? '<span class="pill good">geöffnet</span>' : r.isOpen === false ? '<span class="pill bad">geschlossen</span>' : '',
      r.cur !== null ? `<span class="pill">${liters} L = ${esc(euro(r.cur * liters))}</span>` : '',
      best && r.cur !== null && r.cur - best.cur >= 0.0005 ? `<span class="pill ${r.cur - best.cur >= 0.03 ? 'warn' : ''}">${esc(euro((r.cur - best.cur) * liters))} mehr als ${esc(best.name)}</span>` : '',
    ].join('');
    const d = this._data[this._fuel] || {};
    const prof = r.prof && r.prof.samples ? r.prof : null;
    const area = d.all || null;
    const nx0 = prof ? nextHours(prof, now, 12) : null;
    const nx = nx0 && nx0.best ? nx0 : null;
    let hint = '';
    if (nx && nx.best && nx.worst && nx.worst.v - nx.best.v >= 0.01) {
      hint = `Üblich am günstigsten um ${String(nx.best.hour).padStart(2, '0')} Uhr (${splitPrice(nx.best.v).main}${splitPrice(nx.best.v).sup} €), am teuersten um ${String(nx.worst.hour).padStart(2, '0')} Uhr. Für ${liters} L macht das ${euro((nx.worst.v - nx.best.v) * liters)}.`;
    } else if (nx) {
      hint = 'In den nächsten Stunden kaum Unterschied.';
    }
    const days = Math.max(1, Number(this._config.days) || 28);
    const hmProf = prof || area;
    return `<div class="top">
        <div class="nm"><b>${isFavorite(r, this._config.favorite) ? '<span class="star">★</span>' : ''}${esc(r.name)}</b>${addr ? `<span>${esc(addr)}</span>` : ''}${ohText ? `<span class="oh">${esc(ohText + ovr)}</span>` : ''}<div class="facts">${facts}</div></div>
        <button class="big" data-a="more" data-id="${esc(r.id)}"><b class="num ${r.id === this._best ? 'good' : ''}">${priceHtml(r.cur)}<small>€</small></b><span>${esc(FUELS[this._fuel])} je Liter${r.since && r.cur !== null ? ` · seit ${hhmm(r.since)}` : ''}</span></button>
      </div>
      <div class="box"><h3>${ic('chart')}Verlauf · letzte ${SPAN} Std.</h3>${this._chart(r, rows, now)}
        <div class="legend"><span><i></i>${esc(r.name)}</span><span><i class="o"></i>andere Tankstellen</span><span><i class="l"></i>jeweils günstigste</span></div></div>
      <div class="box"><h3>${ic('clock')}Wann tanken<span class="r mu">${prof ? 'Cent über der günstigsten Stunde' : 'alle Tankstellen, Cent über der günstigsten Stunde'} · ${days} Tage</span></h3>
        ${hmProf ? this._heatmap(hmProf, now) : '<div class="empty"><div>Noch keine Statistik. Home Assistant bildet sie stündlich, nach einem Tag steht hier das erste Bild, nach einer Woche jeder Wochentag.</div></div>'}</div>
      <div class="box"><h3>${ic('flag')}Die nächsten Stunden<span class="r mu">üblicher Preis hier</span></h3>
        ${nx ? `${this._next(nx)}<div class="hint">${esc(hint)}</div>` : '<div class="hint">Sobald Statistik da ist, steht hier, wann sich das Tanken lohnt.</div>'}</div>`;
  }

  _chart(r, rows, now) {
    const W = 740;
    const H = 236;
    const L = 40;
    const B = 20;
    const T = 6;
    const t1 = now.getTime();
    const t0 = t1 - SPAN * HOUR;
    const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - 8);
    const series = rows.filter((o) => o.hist && o.hist.length).map((o) => ({ o, pts: o.hist }));
    const all = [];
    for (const s of series) for (const p of s.pts) if (p.t >= t0 - 6 * HOUR) all.push(p.v);
    for (const o of rows) if (o.cur !== null) all.push(o.cur);
    if (!all.length) return `<div class="empty" style="height:${H}px">Noch kein Verlauf.</div>`;
    let lo = Math.floor(Math.min(...all) * 50) / 50;
    let hi = Math.ceil(Math.max(...all) * 50) / 50;
    if (hi - lo < 0.06) { lo -= 0.02; hi += 0.02; }
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const step = hi - lo > 0.3 ? 0.1 : hi - lo > 0.12 ? 0.05 : 0.02;
    let grid = '';
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) {
      grid += `<line x1="${L}" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v.toFixed(2).replace('.', ',')}</text>`;
    }
    let labels = '';
    const first = new Date(t0);
    first.setMinutes(0, 0, 0);
    for (let t = first.getTime() + HOUR; t < t1; t += HOUR) {
      const d = new Date(t);
      if (d.getHours() % 6) continue;
      labels += `<text x="${x(t).toFixed(1)}" y="${H - 4}" text-anchor="middle">${d.getHours() === 0 ? WEEKDAYS[weekday(d)] : `${d.getHours()}:00`}</text>`;
    }
    // jeweils günstigster Preis aller Tankstellen über die Zeit
    const times = new Set([t0]);
    for (const s of series) for (const p of s.pts) if (p.t > t0 && p.t <= t1) times.add(p.t);
    const ts = [...times].sort((a, b) => a - b);
    const at = (pts, t) => {
      let v = null;
      for (const p of pts) { if (p.t <= t) v = p.v; else break; }
      return v;
    };
    const low = ts.map((t) => {
      const vs = series.map((s) => at(s.pts, t)).filter((v) => v !== null);
      return vs.length ? { t, v: Math.min(...vs) } : null;
    }).filter(Boolean);
    const curLow = Math.min(...rows.filter((o) => o.cur !== null && o.isOpen !== false).map((o) => o.cur));
    const others = series.filter((s) => s.o.key !== r.key).map((s) => `<path class="oth" d="${this._steps(s.pts, x, y, t0, t1, s.o.cur)}"/>`).join('');
    const mine = r.hist && r.hist.length ? `<path class="act" d="${this._steps(r.hist, x, y, t0, t1, r.cur)}"/>` : '';
    const cy = r.cur !== null ? `<circle class="dot" cx="${x(t1).toFixed(1)}" cy="${y(r.cur).toFixed(1)}" r="5"/>` : '';
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><g class="grid">${grid}</g>${labels}
      ${others}${low.length ? `<path class="low" d="${this._steps(low, x, y, t0, t1, Number.isFinite(curLow) ? curLow : null)}"/>` : ''}${mine}
      <line class="now" x1="${x(t1).toFixed(1)}" x2="${x(t1).toFixed(1)}" y1="${T}" y2="${H - B}"/>${cy}</svg>`;
  }

  _heatmap(prof, now) {
    const wd = weekday(now);
    const hr = now.getHours();
    let html = '<span></span>';
    for (let h = 0; h < 24; h++) html += `<span class="h">${h % 3 ? '' : h}</span>`;
    for (let w = 0; w < 7; w++) {
      html += `<span class="w${w === wd ? ' today' : ''}">${WEEKDAYS[w]}</span>`;
      for (let h = 0; h < 24; h++) {
        const v = prof.cell[w][h];
        const c = v === null ? '' : Math.round((v - prof.min) * 100);
        html += `<span class="x ${heat(v, prof.min)}${w === wd && h === hr ? ' cur' : ''}">${c === '' ? '' : c}</span>`;
      }
    }
    return `<div class="hm num">${html}</div>`;
  }

  _next(nx) {
    const diff = nx.best && nx.worst && nx.worst.v - nx.best.v >= 0.01;
    return `<div class="next num">${nx.hours.map((x) => {
      const cls = diff && x === nx.best ? 'best' : diff && x === nx.worst ? 'worst' : '';
      return `<div class="${cls}"><b>${x.v === null ? '–' : priceHtml(x.v)}</b><span>${String(x.hour).padStart(2, '0')}:00</span></div>`;
    }).join('')}</div>`;
  }

  _onClick(ev) {
    const el = ev.composedPath().find((n) => n.dataset && n.dataset.a);
    if (!el) return;
    if (el.dataset.a === 'sel') {
      this._selKey = el.dataset.k;
      this._queue();
    } else if (el.dataset.a === 'fuel') {
      this._fuel = el.dataset.f;
      if (!this._data[this._fuel]) this._load();
      this._queue();
    } else if (el.dataset.a === 'more') {
      this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: el.dataset.id }, bubbles: true, composed: true }));
    }
  }

  static getStubConfig() {
    return { theme: 'auto' };
  }
}

if (!customElements.get('ha-gasstation-card')) {
  customElements.define('ha-gasstation-card', HaGasstationCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'ha-gasstation-card',
    name: 'ha-gasstation-card',
    description: 'Spritpreise aller Tankerkönig-Tankstellen: günstigste jetzt, Verlauf und wann sich das Tanken lohnt.',
  });
  console.info(`%c ha-gasstation-card ${VERSION} `, 'background:#1E9E7A;color:#fff;border-radius:3px');
}

})();
