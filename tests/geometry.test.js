/**
 * tests/geometry.test.js
 * Test dell'assegnazione delle grotte alle province (confini ISTAT).
 */

import { describe, test, expect, beforeAll } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { buildProvinceIndex, findProvince, assignProvinces,
         filterByProvince, filterCaves, pointInPolygon } from '../js/geometry.js';

let index;
beforeAll(() => {
  const geojson = JSON.parse(readFileSync('data/province-lombardia.geojson', 'utf8'));
  index = buildProvinceIndex(geojson);
});

describe('confini province', () => {
  test('contiene le 12 province lombarde, ordinate per sigla', () => {
    expect(index.map(p => p.sigla)).toEqual(
      ['BG', 'BS', 'CO', 'CR', 'LC', 'LO', 'MB', 'MI', 'MN', 'PV', 'SO', 'VA']);
  });
});

describe('findProvince', () => {
  test.each([
    ['LO8116 Caverna del Pallio (790 m dal confine con Lecco)', 9.4936785, 45.858477, 'Bergamo'],
    ['LO2246 Grotta della Tacca (3 m dal confine)',             9.319216,  45.8485129, 'Como'],
    ['LO2266 Grotta in vicinanza della Guglia',                 9.3292882, 45.8616792, 'Como'],
    ['LO2511 Grotta dei Rumori (9 m dal confine)',              9.4655983, 45.6747462, 'Lecco'],
    ['LO2900 Inghiottitoio in localita Predere',                9.2869793, 45.028856,  'Pavia'],
  ])('%s', (_nome, lon, lat, atteso) => {
    expect(findProvince(index, lon, lat)).toBe(atteso);
  });

  test('grotte appena fuori dal bordo: provincia piu vicina', () => {
    expect(findProvince(index, 10.266773, 46.5765249)).toBe('Sondrio');  // LO3220
    expect(findProvince(index, 9.4629989, 46.4781356)).toBe('Sondrio');  // LO3101
    expect(findProvince(index, 9.090141,  44.8175428)).toBe('Pavia');    // LO2903
  });

  test('indice vuoto o coordinate non valide: stringa vuota', () => {
    expect(findProvince([], 9.4, 45.8)).toBe('');
    expect(findProvince(index, NaN, 45.8)).toBe('');
  });
});

describe('assegnazione e filtro', () => {
  const caves = [
    { code: 'A', lon: 9.319216,  lat: 45.8485129 },   // Como
    { code: 'B', lon: 9.4655983, lat: 45.6747462 },   // Lecco
    { code: 'C', lon: 9.4936785, lat: 45.858477 },    // Bergamo
  ];

  test('assignProvinces valorizza il campo province', () => {
    assignProvinces(caves, index);
    expect(caves.map(c => c.province)).toEqual(['Como', 'Lecco', 'Bergamo']);
  });

  test('filterByProvince tiene solo la provincia scelta', () => {
    expect(filterByProvince(caves, 'Lecco').map(c => c.code)).toEqual(['B']);
    expect(filterByProvince(caves, '')).toHaveLength(3);
  });

  test('filterCaves senza area applica solo la provincia', () => {
    expect(filterCaves(caves, 'Como', null).map(c => c.code)).toEqual(['A']);
  });
});

describe('pointInPolygon', () => {
  const quadrato = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
  test('dentro e fuori', () => {
    expect(pointInPolygon([1, 1], quadrato)).toBe(true);
    expect(pointInPolygon([3, 1], quadrato)).toBe(false);
  });
});
