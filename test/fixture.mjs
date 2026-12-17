// Beispieldaten: Renés sieben Tankerkönig-Sensoren (Entitäts-IDs echt) und weitere Tankstellen im Umkreis
// von rund 5 km um Bonn-Vilich (Adressen echt, Preise ausgedacht).
export const NOW = new Date('2026-12-17T17:40:00+01:00');
export const HOME = { lat: 50.7535, lon: 7.1385 };
const HOUR = 3600000;

// [Basis der Entitäts-ID, Marke, Straße, Nr., PLZ, Ort, lat, lon, Aufschlag in Cent, Diesel?, geschlossen?]
export const STATIONS = [
  ['benzinpreis_esso_tankstelle_st_augustiner_str', 'ESSO', 'St. Augustiner Str.', '145', '53225', 'Bonn', 50.7466446, 7.1241911, 2],
  ['benzinpreis_shell_tankstelle_st_augustiner_str', 'Shell', 'St. Augustiner Str.', '118', '53225', 'Bonn', 50.745791, 7.124333, 5],
  ['benzinpreis_aral_konigswinterer_str', 'ARAL', 'Königswinterer Str.', '409', '53227', 'Bonn', 50.72434, 7.15288, 6],
  ['benzinpreis_shell_tankstelle_konigswinterer_str', 'Shell', 'Königswinterer Str.', '90', '53227', 'Bonn', 50.7348591, 7.1313854, 4],
  ['benzinpreis_rewe_tankstelle', 'REWE', 'Am Weidenbach', '31', '53229', 'Bonn', 50.7428587, 7.1580398, 1, false, true],
  ['benzinpreis_q1_scherer', 'Q1', 'Fränkische Str.', '15', '53229', 'Bonn', 50.752045, 7.155678, 0],
  ['benzinpreis_classic_scherer', 'CLASSIC', 'Holtorfer Str.', '11', '53229', 'Bonn', 50.7418401, 7.1496699, 0],
  ['aral_romerstr_102', 'ARAL', 'Römerstr.', '102-110', '53111', 'Bonn', 50.7465194, 7.0996455, 7],
  ['bft_kolnstr_10', 'bft', 'Kölnstr.', '10-16', '53111', 'Bonn', 50.7383042, 7.1012684, 1],
  ['bft_siegstr_143', 'bft', 'Siegstr.', '143', '53757', 'Sankt Augustin', 50.7833664, 7.1685097, 2],
  ['ed_lievelingsweg_10', 'ED', 'Lievelingsweg', '10', '53119', 'Bonn', 50.7449296, 7.0838152, -1],
  ['bft_hennefer_str_19a', 'bft', 'Hennefer Str.', '19A', '53757', 'Sankt Augustin', 50.7725554, 7.1893148, 1],
  ['esso_reuterstr_108', 'ESSO', 'Reuterstr.', '108', '53129', 'Bonn', 50.7205773, 7.1075931, 4],
  ['aral_potsdamer_platz_2', 'ARAL', 'Potsdamer Platz', '2', '53119', 'Bonn', 50.7431651, 7.0787921, 6],
  ['svg_potsdamer_platz_7', 'SVG', 'Potsdamer Platz', '7', '53119', 'Bonn', 50.7423484, 7.0771483, 0],
  ['shell_endenicher_str_92', 'Shell', 'Endenicher Str.', '92', '53115', 'Bonn', 50.7325519, 7.0822221, 5],
  ['aral_bonner_str_134', 'ARAL', 'Bonner Str.', '134', '53757', 'Sankt Augustin', 50.77848, 7.1909657, 6],
  ['jet_bornheimer_str_145', 'JET', 'Bornheimer Str.', '145', '53119', 'Bonn', 50.7401, 7.076, -2],
  ['bft_endenicher_str_157', 'bft', 'Endenicher Str.', '157', '53115', 'Bonn', 50.7306137, 7.0801665, 1],
  ['star_siegstr_2b', 'star', 'Siegstr.', '2 B', '53757', 'Sankt Augustin', 50.7937475, 7.1660785, -1],
  ['mundorf_hertzstr_4', 'Mundorf', 'Hertzstr.', '4', '53844', 'Troisdorf', 50.7802259, 7.0830651, 0],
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
