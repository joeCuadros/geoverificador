/**
 * Agrupar puntos cercanos del mapa en cúmulos (ADR 0009): en una zona densa, como la Plaza de Armas, cientos de servicios se montan unos sobre otros y no se lee ninguno.
 * Aquí se decide qué se junta; lo que se dibuja vive en los componentes. Solo funciones puras (sin Leaflet ni DOM), así que las usan el navegador y las pruebas.
 *
 * El método es una cuadrícula en píxeles de pantalla (proyección de Web Mercator, la del mapa): los puntos que caen en la misma celda forman un cúmulo, que se coloca en el
 * centro de sus miembros. Es lo bastante simple para no sumar una dependencia, estable (el mismo conjunto da los mismos cúmulos sin importar el orden) y rápido (una sola
 * pasada). Al acercar el mapa la celda abarca menos metros y los cúmulos se parten solos.
 */

/** Lado de la celda de la cuadrícula, en píxeles de pantalla: un cúmulo mide hasta 48 px, así que con 64 px los cúmulos vecinos casi no se pisan. */
export const CELDA_PX = 64;
/** Desde este zoom no se agrupa nada: cada punto se dibuja suelto (el mapa llega a 19). */
export const ZOOM_SIN_AGRUPAR = 18;
/** Con este número de puntos o menos no se agrupa: cabe todo y los cúmulos solo estorbarían (p. ej. al filtrar por un grupo con pocos servicios). */
export const MINIMO_PARA_AGRUPAR = 25;

export interface Agrupable {
  id: string;
  lat: number;
  lon: number;
}

export interface Cumulo<T extends Agrupable> {
  /** Identifica la celda (zoom, columna y fila): estable mientras no cambien el zoom ni los puntos. */
  clave: string;
  /** El centro de los miembros. */
  lat: number;
  lon: number;
  /** Al menos dos, ordenados por identificador. */
  miembros: T[];
}

export interface Agrupacion<T extends Agrupable> {
  cumulos: Cumulo<T>[];
  /** Los que quedaron solos en su celda (o todos, si no se agrupa), en el orden en que llegaron. */
  sueltos: T[];
}

export interface OpcionesDeAgrupar {
  celdaPx?: number;
  minimo?: number;
}

const MAX_LAT = 85.0511287798;

/** La posición del punto en píxeles del mundo a ese zoom (Web Mercator con teselas de 256 px): x crece al este y y crece al sur. */
export function proyectar(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const tamano = 256 * 2 ** zoom;
  const l = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const seno = Math.sin((l * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * tamano, y: (0.5 - Math.log((1 + seno) / (1 - seno)) / (4 * Math.PI)) * tamano };
}

const porId = (a: Agrupable, b: Agrupable): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Junta en cúmulos los puntos que comparten celda a ese zoom. Con `minimo` puntos o menos, o desde `ZOOM_SIN_AGRUPAR`, no agrupa: todos quedan sueltos.
 * El resultado no depende del orden de entrada (los miembros de un cúmulo se ordenan por identificador).
 */
export function agrupar<T extends Agrupable>(puntos: readonly T[], zoom: number, { celdaPx = CELDA_PX, minimo = MINIMO_PARA_AGRUPAR }: OpcionesDeAgrupar = {}): Agrupacion<T> {
  if (zoom >= ZOOM_SIN_AGRUPAR || puntos.length <= minimo) return { cumulos: [], sueltos: [...puntos] };
  const celdas = new Map<string, { cx: number; cy: number; miembros: T[] }>();
  for (const p of puntos) {
    const { x, y } = proyectar(p.lat, p.lon, zoom);
    const cx = Math.floor(x / celdaPx);
    const cy = Math.floor(y / celdaPx);
    const k = `${cx}:${cy}`;
    const celda = celdas.get(k);
    if (celda) celda.miembros.push(p);
    else celdas.set(k, { cx, cy, miembros: [p] });
  }
  const cumulos: Cumulo<T>[] = [];
  const sueltos: T[] = [];
  for (const { cx, cy, miembros } of celdas.values()) {
    if (miembros.length === 1) {
      sueltos.push(miembros[0]);
      continue;
    }
    miembros.sort(porId);
    const lat = miembros.reduce((s, m) => s + m.lat, 0) / miembros.length;
    const lon = miembros.reduce((s, m) => s + m.lon, 0) / miembros.length;
    cumulos.push({ clave: `${zoom}:${cx}:${cy}`, lat, lon, miembros });
  }
  // Los sueltos conservan el orden de entrada (el de la lista, del más cercano al más lejano); los cúmulos van por clave para que el orden sea estable.
  const posicion = new Map(puntos.map((p, i) => [p.id, i]));
  sueltos.sort((a, b) => posicion.get(a.id)! - posicion.get(b.id)!);
  cumulos.sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
  return { cumulos, sueltos };
}

/**
 * El zoom más bajo, desde `zoomActual`, en que el punto deja de estar dentro de un cúmulo; así se acerca el mapa solo lo necesario para verlo. Nunca pasa de
 * `ZOOM_SIN_AGRUPAR` (ahí todo está suelto, aunque haya puntos encimados) y deja el zoom como está si el punto ya está suelto o no existe.
 */
export function zoomParaSeparar<T extends Agrupable>(puntos: readonly T[], id: string, zoomActual: number, opciones: OpcionesDeAgrupar = {}): number {
  if (zoomActual >= ZOOM_SIN_AGRUPAR || !puntos.some((p) => p.id === id)) return zoomActual;
  for (let z = zoomActual; z < ZOOM_SIN_AGRUPAR; z++) if (agrupar(puntos, z, opciones).sueltos.some((p) => p.id === id)) return z;
  return ZOOM_SIN_AGRUPAR;
}

/**
 * Lo que se dice de un cúmulo: cuántos servicios son y cómo se reparten por grupo, del grupo más numeroso al menos (a igual cantidad, por nombre). Con más de `maximo`
 * grupos distintos, el resto se resume («y 2 grupos más»). Sirve de título del marcador, de modo que el cúmulo se entiende sin verlo.
 */
export function resumenDeCumulo<T>(miembros: readonly T[], etiquetaDe: (m: T) => string, maximo = 4): string {
  const cuentas = new Map<string, number>();
  for (const m of miembros) cuentas.set(etiquetaDe(m), (cuentas.get(etiquetaDe(m)) ?? 0) + 1);
  const orden = [...cuentas].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
  const visibles = orden.slice(0, maximo).map(([g, n]) => `${n} ${g}`);
  const resto = orden.length - visibles.length;
  const lista = resto > 0 ? `${visibles.join(', ')} y ${resto} ${resto === 1 ? 'grupo' : 'grupos'} más` : visibles.join(', ');
  return `${miembros.length} ${miembros.length === 1 ? 'servicio' : 'servicios'}: ${lista}`;
}
