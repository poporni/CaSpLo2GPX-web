/**
 * geometry.js
 * Filtri geografici: provincia (confini ISTAT, punto dentro il poligono)
 * e area disegnata (ray-casting).
 *
 * Regola di assegnazione della provincia:
 *   1. la grotta appartiene alla provincia il cui poligono ISTAT contiene il suo punto;
 *   2. se il punto non e' dentro nessun poligono, va alla provincia piu' vicina
 *      (nessun limite di distanza);
 *   3. punti esattamente sul confine tra due province: vince la prima in ordine di sigla.
 */

export const PROVINCE_URL = 'data/province-lombardia.geojson';

/**
 * Ray-casting point-in-polygon.
 * @param {number[]} point - [lon, lat]
 * @param {number[][]} polygon - anello di [lon, lat]
 * @returns {boolean}
 */
export function pointInPolygon(point, polygon) {
  let inside = false;
  const [x, y] = point;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (((yi > y) !== (yj > y)) &&
        (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

/** Poligono GeoJSON ([esterno, ...buchi]) contiene il punto? */
function pointInPolygonWithHoles(point, rings) {
  if (!pointInPolygon(point, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInPolygon(point, rings[i])) return false;
  }
  return true;
}

/** Bounding box [lonMin, latMin, lonMax, latMax] di una lista di poligoni. */
function bboxOf(polygons) {
  let lonMin = Infinity, latMin = Infinity, lonMax = -Infinity, latMax = -Infinity;
  for (const rings of polygons) {
    for (const [lon, lat] of rings[0]) {
      if (lon < lonMin) lonMin = lon;
      if (lon > lonMax) lonMax = lon;
      if (lat < latMin) latMin = lat;
      if (lat > latMax) latMax = lat;
    }
  }
  return [lonMin, latMin, lonMax, latMax];
}

/**
 * Prepara l'indice delle province da un GeoJSON FeatureCollection.
 * Le province sono ordinate per sigla (ordine deterministico).
 * @param {object} geojson
 * @returns {{sigla:string, nome:string, polygons:number[][][][], bbox:number[]}[]}
 */
export function buildProvinceIndex(geojson) {
  const index = (geojson.features || []).map(f => {
    const g = f.geometry;
    const polygons = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
    return {
      sigla: f.properties.sigla,
      nome:  f.properties.nome,
      polygons,
      bbox:  bboxOf(polygons),
    };
  });
  index.sort((a, b) => a.sigla.localeCompare(b.sigla));
  return index;
}

/** Distanza (in gradi "equirettangolari") punto-segmento. */
function distToSegment(px, py, ax, ay, bx, by, k) {
  const dx = (bx - ax) * k, dy = by - ay;
  const ex = (px - ax) * k, ey = py - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? (ex * dx + ey * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ex - t * dx, ey - t * dy);
}

function distanceToProvince(prov, lon, lat) {
  const k = Math.cos(lat * Math.PI / 180);
  let best = Infinity;
  for (const rings of prov.polygons) {
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const d = distToSegment(lon, lat, ring[i - 1][0], ring[i - 1][1],
                                ring[i][0], ring[i][1], k);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

/**
 * Restituisce il nome della provincia per un punto.
 * @param {ReturnType<typeof buildProvinceIndex>} index
 * @param {number} lon
 * @param {number} lat
 * @returns {string} nome provincia, '' se l'indice e' vuoto o il punto non e' valido
 */
export function findProvince(index, lon, lat) {
  if (!index.length || !Number.isFinite(lon) || !Number.isFinite(lat)) return '';
  for (const prov of index) {
    const [x0, y0, x1, y1] = prov.bbox;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue;
    if (prov.polygons.some(rings => pointInPolygonWithHoles([lon, lat], rings))) {
      return prov.nome;
    }
  }
  // Fuori da ogni poligono: provincia piu' vicina (a parita' la prima per sigla)
  let bestName = '', bestDist = Infinity;
  for (const prov of index) {
    const d = distanceToProvince(prov, lon, lat);
    if (d < bestDist) { bestDist = d; bestName = prov.nome; }
  }
  return bestName;
}

/**
 * Assegna a ogni grotta la provincia (campo `province`).
 * @param {Cave[]} caves
 * @param {ReturnType<typeof buildProvinceIndex>} index
 * @returns {Cave[]} le stesse grotte
 */
export function assignProvinces(caves, index) {
  for (const c of caves) c.province = findProvince(index, c.lon, c.lat);
  return caves;
}

let _indexPromise = null;

/**
 * Carica (una sola volta) i confini delle province.
 * @param {string} [url]
 * @returns {Promise<ReturnType<typeof buildProvinceIndex>>}
 */
export function loadProvinceIndex(url = PROVINCE_URL) {
  if (!_indexPromise) {
    _indexPromise = fetch(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(buildProvinceIndex)
      .catch(err => { _indexPromise = null; throw err; });
  }
  return _indexPromise;
}

/**
 * Filtra le grotte per provincia (usa il campo `province` assegnato in precedenza).
 * @param {Cave[]} caves
 * @param {string} province - nome provincia o stringa vuota
 * @returns {Cave[]}
 */
export function filterByProvince(caves, province) {
  if (!province) return caves;
  return caves.filter(c => c.province === province);
}

/**
 * Filtra le grotte per area poligono Leaflet.
 * @param {Cave[]} caves
 * @param {L.Polygon|null} drawnLayer
 * @returns {Cave[]}
 */
export function filterByArea(caves, drawnLayer) {
  if (!drawnLayer) return caves;
  const coords = drawnLayer.toGeoJSON().geometry.coordinates[0];
  return caves.filter(c => pointInPolygon([c.lon, c.lat], coords));
}

/**
 * Applica tutti i filtri attivi.
 * @param {Cave[]} caves
 * @param {string} province
 * @param {L.Polygon|null} drawnLayer
 * @returns {Cave[]}
 */
export function filterCaves(caves, province, drawnLayer) {
  return filterByArea(filterByProvince(caves, province), drawnLayer);
}
