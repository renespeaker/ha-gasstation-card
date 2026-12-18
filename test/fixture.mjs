// Beispieldaten: 21 ausgedachte Tankstellen rund um einen ausgedachten Standort (Adressen und Preise erfunden).
export const NOW = new Date('2026-12-17T17:40:00+01:00');
export const HOME = { lat: 51.0, lon: 10.0 };
const HOUR = 3600000;

// [Basis der Entitäts-ID, Marke, Straße, Nr., PLZ, Ort, lat, lon, Aufschlag in Cent, Diesel?, geschlossen?]
export const STATIONS = [
  ['benzinpreis_esso_tankstelle_gartenstr', 'ESSO', 'Gartenstr.', '145', '12345', 'Musterstadt', 50.992806, 9.985726, 2],
  ['benzinpreis_shell_tankstelle_gartenstr', 'Shell', 'Gartenstr.', '118', '12345', 'Musterstadt', 50.991906, 9.985726, 5],
  ['benzinpreis_aral_berliner_str', 'ARAL', 'Berliner Str.', '409', '12347', 'Musterstadt', 50.970324, 10.014274, 6],
  ['benzinpreis_shell_tankstelle_berliner_str', 'Shell', 'Berliner Str.', '90', '12347', 'Musterstadt', 50.981115, 9.992863, 4],
  ['benzinpreis_rewe_tankstelle', 'REWE', 'Am Weidenbach', '31', '12349', 'Musterstadt', 50.989209, 10.019984, 1, false, true],
  ['benzinpreis_q1_lindenallee', 'Q1', 'Lindenallee', '15', '12349', 'Musterstadt', 50.997302, 10.016415, 0],
  ['benzinpreis_classic_ringstr', 'CLASSIC', 'Ringstr.', '11', '12349', 'Musterstadt', 50.988309, 10.011419, 0],
  ['aral_bahnhofplatz_2', 'ARAL', 'Bahnhofplatz', '2', '12341', 'Musterstadt', 50.993705, 9.960032, 7],
  ['bft_wiesenweg_10', 'bft', 'Wiesenweg', '10-16', '12341', 'Musterstadt', 50.985612, 9.961459, 1],
  ['bft_hauptstr_143', 'bft', 'Hauptstr.', '143', '12355', 'Neudorf', 51.029676, 10.029976, 2],
  ['ed_lindenweg_10', 'ED', 'Lindenweg', '10', '12343', 'Musterstadt', 50.991007, 9.945758, -1],
  ['bft_feldstr_19a', 'bft', 'Feldstr.', '19A', '12355', 'Neudorf', 51.018885, 10.051388, 1],
  ['esso_schulstr_108', 'ESSO', 'Schulstr.', '108', '12351', 'Musterstadt', 50.966727, 9.970024, 4],
  ['aral_marktplatz_2', 'ARAL', 'Marktplatz', '2', '12343', 'Musterstadt', 50.989209, 9.940048, 6],
  ['svg_marktplatz_7', 'SVG', 'Marktplatz', '7', '12343', 'Musterstadt', 50.988309, 9.938620, 0],
  ['shell_parkstr_92', 'Shell', 'Parkstr.', '92', '12345', 'Musterstadt', 50.979317, 9.944330, 5],
  ['aral_bergstr_134', 'ARAL', 'Bergstr.', '134', '12355', 'Neudorf', 51.025180, 10.052815, 6],
  ['jet_bahnhofstr_45', 'JET', 'Bahnhofstr.', '45', '12343', 'Musterstadt', 50.986511, 9.937193, -2],
  ['bft_parkstr_157', 'bft', 'Parkstr.', '157', '12345', 'Musterstadt', 50.977518, 9.942903, 1],
  ['star_hauptstr_2b', 'star', 'Hauptstr.', '2 B', '12355', 'Neudorf', 51.040468, 10.027121, -1],
  ['mundorf_industriestr_4', 'Mundorf', 'Industriestr.', '4', '12360', 'Altstadt', 51.026978, 9.944330, 0],
];

/** Typischer Tagesgang in Deutschland: morgens teuer, abends am günstigsten (Cent über dem Tagestief). */
const DAY = [10, 10, 10, 10, 10, 10, 11, 12, 9, 7, 8, 5, 6, 4, 3, 4, 2, 3, 1, 0, 1, 0, 9, 10];
const base = (d) => 1.669 + DAY[d.getHours()] / 100 + ((d.getDay() + 6) % 7 === 0 ? 0.01 : 0) - ((d.getDay() + 6) % 7 >= 5 ? 0.005 : 0);
const fuelAdd = { e10: 0, e5: 0.06, diesel: -0.02 };
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const tick = (v) => Math.round(v * 100) / 100 + 0.009;

export function makeHass({ dark = false, empty = false } = {}) {
  const states = {};
  const entities = {};
  const hist = {};
  const stats = {};
  states['zone.home'] = { entity_id: 'zone.home', state: '0', attributes: { latitude: HOME.lat, longitude: HOME.lon, friendly_name: 'Home' } };
  STATIONS.forEach(([b, brand, street, nr, pc, city, lat, lon, add, , closed], i) => {
    const old = b.startsWith('benzinpreis_');
    const dev = `dev${i}`;
    const fuels = old ? [['e10', '_super_e10'], ['e5', '_super'], ['diesel', '_diesel']] : [['e10', '_super_e10'], ['e5', '_super_e5'], ['diesel', '_diesel']];
    for (const [fuel, suf] of fuels) {
      const id = `sensor.${b}${suf}`;
      entities[id] = { entity_id: id, platform: 'tankerkoenig', device_id: dev };
      const p = (d) => tick(base(d) + add / 100 + fuelAdd[fuel]);
      hist[id] = [];
      let last = null;
      for (let t = NOW.getTime() - 50 * HOUR; t <= NOW.getTime(); t += 30 * 60000) {
        const d = new Date(t);
        const v = p(d) + (rnd() < 0.15 ? 0.01 : 0);
        if (v !== last) hist[id].push({ s: v.toFixed(3), lu: (t + Math.floor(rnd() * 20) * 60000) / 1000 });
        last = v;
      }
      const cur = Number(hist[id][hist[id].length - 1].s);
      states[id] = {
        entity_id: id,
        state: String(cur),
        last_changed: new Date(hist[id][hist[id].length - 1].lu * 1000).toISOString(),
        attributes: { brand, fuel_type: fuel, station_name: `${brand} ${street}`, street, house_number: nr, postcode: pc, city, latitude: lat, longitude: lon, unit_of_measurement: '€', attribution: 'Data provided by https://www.tankerkoenig.de', friendly_name: `${brand} ${street} ${nr} ${fuel}` },
      };
      stats[id] = [];
      if (!empty) {
        for (let t = NOW.getTime() - 28 * 24 * HOUR; t < NOW.getTime() - HOUR; t += HOUR) {
          const d = new Date(t);
          d.setMinutes(0, 0, 0);
          stats[id].push({ start: d.getTime(), end: d.getTime() + HOUR, mean: base(d) + add / 100 + fuelAdd[fuel] + (rnd() - 0.5) * 0.01 });
        }
      }
    }
    const bid = `binary_sensor.${b}_status`;
    entities[bid] = { entity_id: bid, platform: 'tankerkoenig', device_id: dev };
    states[bid] = { entity_id: bid, state: closed ? 'off' : 'on', attributes: { device_class: 'opening' } };
  });
  return {
    states,
    entities,
    config: { latitude: HOME.lat, longitude: HOME.lon },
    themes: { darkMode: dark },
    callWS: async (msg) => (msg.type === 'history/history_during_period' ? hist : msg.type === 'recorder/statistics_during_period' ? stats : msg.type === 'call_service' ? { response: { [msg.target.entity_id]: { opening_times: [{ days: 'Mo-Sa', start_time: '06:00:00', end_time: '22:00:00' }, { days: 'So, Feiertag', start_time: '08:00:00', end_time: '20:00:00' }], overrides: [] } } } : null),
  };
}
