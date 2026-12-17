// Reine Logik ohne DOM: Tankerkönig-Sensoren finden, zu Tankstellen bündeln, Preise und Wochenprofil auswerten.

export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const FUELS = { e10: 'Super E10', e5: 'Super E5', diesel: 'Diesel' };
const FUEL_ORDER = ['e10', 'e5', 'diesel'];

/** Sorte aus Attribut oder Entitäts-ID: …_super_e10 → e10, …_super / …_e5 → e5, …_diesel → diesel. */
export function fuelOf(entityId, attrs = {}) {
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
export function brandName(brand) {
  const b = String(brand || '').trim();
  if (!b) return '';
  return BRANDS[b.toUpperCase()] || b;
}

/** Straßen in Großbuchstaben lesbar machen: „KÖNIGSWINTERER STR.“ → „Königswinterer Str.“ */
export function niceStreet(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  if (!t || t !== t.toUpperCase() || !/[A-ZÄÖÜ]{3}/.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s\-(/])([a-zäöüß])/g, (m, a, c) => a + c.toUpperCase());
}

/** Sieht ein Sensor nach Spritpreis aus? Für Sensoren, die nicht von der Integration Tankerkönig kommen. */
export function looksLikeFuelPrice(id, state) {
  if (!String(id).startsWith('sensor.') || !state) return false;
  const a = state.attributes || {};
  if (/tankerkoenig|tankerkönig/i.test(a.attribution || '') || (a.fuel_type && a.station_name !== undefined)) return true;
  if (!fuelOf(id, a)) return false;
  const unit = String(a.unit_of_measurement || '');
  const named = /benzin|sprit|tankstelle|fuel|kraftstoff/i.test(`${id} ${a.friendly_name || ''}`);
  return named && (!unit || /€|eur/i.test(unit));
}

/** „Benzinpreis ESSO Tankstelle St. Augustiner Str. Super E10“ → { brand: 'Esso', street: 'St. Augustiner Str.' } */
export function parseName(name) {
  const t = String(name || '').replace(/_/g, ' ').replace(/^(benzinpreis|spritpreis|tankstelle)\s+/i, '').replace(/\s+(super\s*e10|super\s*e5|super\s*plus|super|e10|e5|diesel)$/i, '').trim();
  const w = t.split(/\s+/);
  const brand = brandName(w.shift() || '');
  const street = niceStreet(w.join(' ').replace(/^tankstelle\b\s*/i, ''));
  return { brand, street };
}

const toEntry = (x) => (typeof x === 'string' ? { entity: x } : x && typeof x === 'object' ? { ...x, entity: x.entity || x.entity_id } : null);

/** Entfernung in km (Luftlinie). */
export function distanceKm(a, b) {
  if (!a || !b || ![a.lat, a.lon, b.lat, b.lon].every(Number.isFinite)) return null;
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Standort von Home: zone.home, sonst hass.config. */
export function homeOf(hass) {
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
export function findStations(hass, config = {}) {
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
export function fuelsAvailable(stations) {
  return FUEL_ORDER.filter((f) => stations.some((s) => s.fuels[f]));
}

/** Preis in Euro oder null. */
export function price(state) {
  if (!state) return null;
  const v = parseFloat(state.state);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** 1.689 → { main: '1,68', sup: '9' } – so wie an der Tankstelle. */
export function splitPrice(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return { main: '–', sup: '' };
  const s = (Math.round(v * 1000) / 1000).toFixed(3);
  return { main: s.slice(0, -1).replace('.', ','), sup: s.slice(-1) };
}

/** „101,34 €“ */
export const euro = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : `${v.toFixed(2).replace('.', ',')} €`);

/** Unterschied in Cent: „+4 ct“, „−1 ct“, „±0 ct“ (auf ganze Cent, unter 0,5 ct = ±0). */
export function ctText(d) {
  if (d === null || d === undefined || !Number.isFinite(d)) return '';
  const c = Math.round(d * 100);
  if (c === 0) return '±0 ct';
  return c > 0 ? `+${c} ct` : `−${-c} ct`;
}

/** „1,3 km“ */
export const kmText = (k) => (k === null || k === undefined ? '' : k < 10 ? `${k.toFixed(1).replace('.', ',')} km` : `${Math.round(k)} km`);

const toMs = (t) => (typeof t === 'number' ? (t < 1e11 ? t * 1000 : t) : Date.parse(t));

/** Verlauf aus history/history_during_period in [{t, v}] umwandeln. */
export function historyPoints(list) {
  const out = [];
  for (const p of list || []) {
    const v = parseFloat(p.s !== undefined ? p.s : p.state);
    const t = toMs(p.lu !== undefined ? p.lu : p.lc !== undefined ? p.lc : p.last_updated || p.last_changed);
    if (Number.isFinite(v) && v > 0 && Number.isFinite(t)) out.push({ t, v });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Wochentag 0 = Montag. */
export const weekday = (d) => (d.getDay() + 6) % 7;

/** Stundenwerte (recorder/statistics_during_period, period hour) zu Wochenprofil [7][24] mitteln. */
export function buildProfile(stats) {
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
export function typicalAt(profile, date) {
  if (!profile) return null;
  const v = profile.cell[weekday(date)][date.getHours()];
  return v !== null ? v : profile.hour[date.getHours()];
}

/** Mehrere Profile (alle Tankstellen) zu einem mitteln: wann ist es hier allgemein günstig? */
export function mergeProfiles(list) {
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
export function heat(v, min) {
  if (v === null || v === undefined || min === null) return 'none';
  const c = (v - min) * 100;
  if (c < 2.5) return 'good';
  if (c < 6) return 'warn';
  return 'bad';
}

/** Die nächsten Stunden mit üblichem Preis, dazu die günstigste und teuerste. */
export function nextHours(profile, from, count = 12) {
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

export const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Reihen sortieren: geöffnete nach Preis, dann geschlossene, dann ohne Preis. */
export function sortRows(rows, by = 'price') {
  const rank = (r) => (r.cur === null ? 2 : r.isOpen === false ? 1 : 0);
  return rows.slice().sort((a, b) => rank(a) - rank(b) || (by === 'distance' ? (a.km ?? 99) - (b.km ?? 99) : (a.cur ?? 9) - (b.cur ?? 9)) || (a.km ?? 99) - (b.km ?? 99) || a.name.localeCompare(b.name, 'de'));
}

/** Ist das die Lieblingstankstelle? `fav` ist ein Preissensor der Tankstelle oder ein Text wie „Q1 Fränkische“. */
export function isFavorite(st, fav) {
  if (!fav || !st) return false;
  const f = String(fav).trim();
  if (/^sensor\./.test(f)) return Object.values(st.fuels || {}).includes(f);
  const hay = `${st.name} ${st.brand} ${st.street}`.toLowerCase();
  return f.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

/** Zusammenfassung für den Kopf: Lieblingstankstelle gegen die günstigste, sonst günstigste und Spanne. */
export function summary(rows, liters = 60, fav = null) {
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
export function openingLines(resp) {
  const list = (resp && resp.opening_times) || [];
  const out = list.map((o) => {
    const t = `${hm(o.start_time)}–${hm(o.end_time)}`;
    return t === '0:00–24:00' ? `${o.days === 'Mo-So' ? '' : `${o.days} `}rund um die Uhr`.trim() : `${o.days} ${t}`.trim();
  });
  return out;
}
