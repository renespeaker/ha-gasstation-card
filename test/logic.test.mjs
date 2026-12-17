import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuelOf, brandName, niceStreet, findStations, fuelsAvailable, splitPrice, euro, ctText, kmText, buildProfile, typicalAt, mergeProfiles, heat, historyPoints, sortRows, summary, isFavorite, openingLines } from '../src/logic.js';
import { makeHass, NOW } from './fixture.mjs';

test('Sorte erkennen', () => {
  assert.equal(fuelOf('sensor.benzinpreis_q1_scherer_super_e10'), 'e10');
  assert.equal(fuelOf('sensor.benzinpreis_q1_scherer_super'), 'e5');
  assert.equal(fuelOf('sensor.aral_x_super_e5_2'), 'e5');
  assert.equal(fuelOf('sensor.aral_x_diesel'), 'diesel');
  assert.equal(fuelOf('sensor.irgendwas', { fuel_type: 'diesel' }), 'diesel');
  assert.equal(fuelOf('sensor.irgendwas'), null);
});

test('Namen lesbar', () => {
  assert.equal(brandName('ARAL'), 'Aral');
  assert.equal(brandName('bft'), 'bft');
  assert.equal(brandName('Q1'), 'Q1');
  assert.equal(niceStreet('KÖNIGSWINTERER STR.'), 'Königswinterer Str.');
  assert.equal(niceStreet('St. Augustiner Str.'), 'St. Augustiner Str.');
});

test('Tankstellen finden und je Station bündeln', () => {
  const h = makeHass();
  const s = findStations(h);
  assert.equal(s.length, 21);
  const q1 = s.find((x) => x.brand === 'Q1');
  assert.deepEqual(Object.keys(q1.fuels), ['e10', 'e5', 'diesel']);
  assert.equal(q1.fuels.e10, 'sensor.benzinpreis_q1_scherer_super_e10');
  assert.equal(q1.open, 'binary_sensor.benzinpreis_q1_scherer_status');
  assert.ok(q1.km > 1 && q1.km < 1.5);
  assert.deepEqual(fuelsAvailable(s), ['e10', 'e5', 'diesel']);
  // ohne Register (ältere Oberfläche): über Attribute
  const h2 = { ...h, entities: undefined };
  assert.equal(findStations(h2).length, 21);
  // feste Liste mit eigenem Namen
  const only = findStations(h, { entities: [{ entity: 'sensor.benzinpreis_q1_scherer_super_e10', name: 'Q1 Scherer' }, 'sensor.jet_bornheimer_str_145_super_e10'] });
  assert.deepEqual(only.map((x) => x.name), ['Q1 Scherer', 'JET']);
  assert.equal(findStations(h, { exclude: ['sensor.jet_bornheimer_str_145_super_e10'] }).find((x) => x.brand === 'JET').fuels.e10, undefined);
});

test('Preise anzeigen', () => {
  assert.deepEqual(splitPrice(1.689), { main: '1,68', sup: '9' });
  assert.deepEqual(splitPrice(1.7), { main: '1,70', sup: '0' });
  assert.equal(euro(1.689 * 60), '101,34 €');
  assert.equal(ctText(0.04), '+4 ct');
  assert.equal(ctText(-0.011), '−1 ct');
  assert.equal(ctText(0.002), '±0 ct');
  assert.equal(kmText(1.26), '1,3 km');
});

test('Wochenprofil, übliche Preise, Stufen', () => {
  const p = buildProfile([
    { start: new Date('2026-12-10T20:00:00+01:00').getTime(), mean: 1.65 },
    { start: new Date('2026-12-03T20:00:00+01:00').getTime() / 1000, mean: 1.67 },
    { start: '2026-12-12T07:00:00+01:00', mean: 1.78 },
  ]);
  assert.equal(p.samples, 3);
  assert.equal(typicalAt(p, new Date('2026-12-17T20:10:00+01:00')), 1.66);
  assert.equal(typicalAt(p, new Date('2026-12-14T07:30:00+01:00')), 1.78);
  const m = mergeProfiles([p, buildProfile([{ start: '2026-12-10T20:00:00+01:00', mean: 1.69 }])]);
  assert.equal(Math.round(m.cell[3][20] * 1000), 1675);
  assert.equal(heat(1.66, 1.65), 'good');
  assert.equal(heat(1.69, 1.65), 'warn');
  assert.equal(heat(1.75, 1.65), 'bad');
});

test('Sortierung und Zusammenfassung', () => {
  const rows = [
    { name: 'A', street: 'X 1', cur: 1.72, isOpen: true, km: 2 },
    { name: 'B', street: 'Y 2', cur: 1.69, isOpen: false, km: 1 },
    { name: 'C', street: 'Z 3', cur: 1.70, isOpen: true, km: 3 },
    { name: 'D', street: '', cur: null, isOpen: null, km: 0.5 },
  ];
  assert.deepEqual(sortRows(rows).map((r) => r.name), ['C', 'A', 'B', 'D']);
  assert.deepEqual(sortRows(rows, 'distance').map((r) => r.name), ['A', 'C', 'B', 'D']);
  const s = summary(rows, 60);
  assert.equal(s.best.name, 'C');
  assert.equal(s.text, 'Am günstigsten: C Z 3 · 1,700 € · 1,20 € weniger als bei A');
});

test('Verlauf lesen', () => {
  const p = historyPoints([{ s: '1.729', lu: 1765951200 }, { state: 'unavailable', last_updated: '2026-12-17T06:00:00Z' }, { s: '1.699', lu: 1765950000 }]);
  assert.equal(p.length, 2);
  assert.equal(p[0].v, 1.699);
  assert.ok(NOW instanceof Date);
});

test('Lieblingstankstelle', () => {
  const st = findStations(makeHass());
  const q1 = st.find((x) => x.brand === 'Q1');
  assert.ok(isFavorite(q1, 'sensor.benzinpreis_q1_scherer_super_e10'));
  assert.ok(isFavorite(q1, 'sensor.benzinpreis_q1_scherer_diesel'));
  assert.ok(isFavorite(q1, 'Q1 Fränkische'));
  assert.ok(!isFavorite(q1, 'Aral'));
  const rows = [
    { name: 'JET', street: 'Bornheimer Str. 145', cur: 1.689, isOpen: true, km: 4.6, fuels: {} },
    { name: 'Q1', street: 'Fränkische Str. 15', cur: 1.719, isOpen: true, km: 1.2, fuels: { e10: 'sensor.q1_e10' } },
  ];
  assert.equal(summary(rows, 60, 'sensor.q1_e10').text, 'Q1 Fränkische Str. 15 1,719 € · +3 ct ggü. JET Bornheimer Str. 145 (1,80 € bei 60 L)');
  assert.equal(summary(rows, 60, 'sensor.q1_e10').tone, 'warn');
  rows[1].cur = 1.689;
  assert.equal(summary(rows, 60, 'sensor.q1_e10').text, 'Q1 Fränkische Str. 15 1,689 € · gerade am günstigsten');
});

test('Sensoren ohne Tankerkönig-Plattform (nur Name und €)', () => {
  const states = {
    'sensor.benzinpreis_esso_tankstelle_st_augustiner_str_super_e10': { state: '1.729', attributes: { friendly_name: 'Benzinpreis ESSO Tankstelle St. Augustiner Str. Super E10', unit_of_measurement: '€' } },
    'sensor.benzinpreis_q1_scherer_super_e10': { state: '1.719', attributes: { friendly_name: 'Benzinpreis Q1 Scherer Super E10', unit_of_measurement: '€' } },
    'sensor.benzinpreis_rewe_tankstelle_super_e10': { state: '1.709', attributes: { unit_of_measurement: 'EUR' } },
    'sensor.bmw_528i_tankinhalt': { state: '40', attributes: { unit_of_measurement: 'L' } },
    'sensor.strompreis': { state: '0.31', attributes: { unit_of_measurement: '€/kWh' } },
  };
  const entities = { 'sensor.benzinpreis_q1_scherer_super_e10': { entity_id: 'sensor.benzinpreis_q1_scherer_super_e10', platform: 'template' } };
  const st = findStations({ states, entities });
  assert.deepEqual(st.map((s) => [s.brand, s.street]), [['Esso', 'St. Augustiner Str.'], ['Q1', 'Scherer'], ['REWE', '']]);
  assert.equal(st[1].fuels.e10, 'sensor.benzinpreis_q1_scherer_super_e10');
  assert.equal(st[0].km, null);
  assert.ok(isFavorite(st[1], 'sensor.benzinpreis_q1_scherer_super_e10'));
});

test('Gleichstand: Favorit gilt als günstigste', () => {
  const rows = [
    { name: 'Classic', street: '', cur: 1.699, isOpen: true, km: null, fuels: { e10: 'sensor.c' } },
    { name: 'Q1', street: '', cur: 1.699, isOpen: true, km: null, fuels: { e10: 'sensor.q' } },
  ];
  assert.equal(summary(rows, 60, 'sensor.q').best.name, 'Q1');
  assert.equal(summary(rows, 60).best.name, 'Classic');
});

test('Mit Tankerkönig keine doppelten eigenen Sensoren', () => {
  const h = makeHass();
  h.states['sensor.benzinpreis_q1_selbstgebaut_super_e10'] = { state: '1.7', attributes: { friendly_name: 'Benzinpreis Q1 Selbstgebaut Super E10', unit_of_measurement: '€' } };
  assert.equal(findStations(h).length, 21);
});

test('Öffnungszeiten', () => {
  assert.deepEqual(openingLines({ opening_times: [{ days: 'Mo-Sa', start_time: '06:00:00', end_time: '22:00:00' }, { days: 'So, Feiertag', start_time: '08:00:00', end_time: '20:00:00' }] }), ['Mo-Sa 6:00–22:00', 'So, Feiertag 8:00–20:00']);
  assert.deepEqual(openingLines({ opening_times: [{ days: 'Mo-So', start_time: '00:00:00', end_time: '23:59:59' }] }), ['rund um die Uhr']);
  assert.deepEqual(openingLines(null), []);
});
