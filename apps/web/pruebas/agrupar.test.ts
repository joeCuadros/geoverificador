import { describe, expect, it } from 'vitest';
import { CELDA_PX, MINIMO_PARA_AGRUPAR, ZOOM_SIN_AGRUPAR, agrupar, proyectar, resumenDeCumulo, zoomParaSeparar, type Agrupable } from '../lib/agrupar.ts';

const PLAZA = { lat: -16.39883, lon: -71.53697 };
/** Un grado de latitud son unos 111 320 m: con esto se corre un punto N metros al norte o al este. */
const norte = (m: number) => m / 111_320;
const este = (m: number) => m / (111_320 * Math.cos((PLAZA.lat * Math.PI) / 180));
const punto = (id: string, dNorteM: number, dEsteM: number): Agrupable => ({ id, lat: PLAZA.lat + norte(dNorteM), lon: PLAZA.lon + este(dEsteM) });

/** Una cuadrícula de n x n puntos separados `pasoM` metros alrededor de la plaza. */
function cuadricula(n: number, pasoM: number): Agrupable[] {
  const r: Agrupable[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) r.push(punto(`p${i}-${j}`, i * pasoM, j * pasoM));
  return r;
}

describe('proyectar', () => {
  it('dobla la escala con cada nivel de zoom', () => {
    const a = proyectar(PLAZA.lat, PLAZA.lon, 15);
    const b = proyectar(PLAZA.lat, PLAZA.lon, 16);
    expect(b.x).toBeCloseTo(a.x * 2, 4);
    expect(b.y).toBeCloseTo(a.y * 2, 4);
  });
  it('un grado al este son más píxeles; al norte, menos (el eje y crece hacia el sur)', () => {
    const o = proyectar(PLAZA.lat, PLAZA.lon, 14);
    expect(proyectar(PLAZA.lat, PLAZA.lon + 0.01, 14).x).toBeGreaterThan(o.x);
    expect(proyectar(PLAZA.lat + 0.01, PLAZA.lon, 14).y).toBeLessThan(o.y);
  });
});

describe('agrupar', () => {
  it('con pocos puntos no agrupa nada (cada uno queda suelto)', () => {
    const pocos = cuadricula(4, 3); // 16 puntos casi encimados
    expect(pocos.length).toBeLessThan(MINIMO_PARA_AGRUPAR);
    const r = agrupar(pocos, 14);
    expect(r.cumulos).toEqual([]);
    expect(r.sueltos).toHaveLength(pocos.length);
  });

  it('desde el zoom máximo de agrupación todo queda suelto, aunque sean cientos', () => {
    const muchos = cuadricula(20, 2);
    const r = agrupar(muchos, ZOOM_SIN_AGRUPAR);
    expect(r.cumulos).toEqual([]);
    expect(r.sueltos).toHaveLength(muchos.length);
  });

  it('cada punto cae en un solo lugar: lo que se agrupa y lo suelto suman el total, sin repetir', () => {
    const muchos = cuadricula(20, 15);
    const r = agrupar(muchos, 15);
    const ids = [...r.sueltos.map((p) => p.id), ...r.cumulos.flatMap((c) => c.miembros.map((p) => p.id))];
    expect(ids).toHaveLength(muchos.length);
    expect(new Set(ids).size).toBe(muchos.length);
  });

  it('los puntos de la misma celda forman un cúmulo de dos o más; uno solo en su celda queda suelto', () => {
    const grupo = Array.from({ length: 30 }, (_, i) => punto(`g${i}`, i % 5, Math.floor(i / 5))); // 30 puntos en unos metros
    const lejano = punto('lejano', 3000, 3000);
    const r = agrupar([...grupo, lejano], 15);
    expect(r.cumulos).toHaveLength(1);
    expect(r.cumulos[0].miembros).toHaveLength(30);
    expect(r.sueltos.map((p) => p.id)).toEqual(['lejano']);
    expect(r.cumulos.every((c) => c.miembros.length >= 2)).toBe(true);
  });

  it('el cúmulo se coloca en el centro de sus miembros', () => {
    const grupo = Array.from({ length: 30 }, (_, i) => punto(`g${i}`, i % 5, Math.floor(i / 5)));
    const [c] = agrupar(grupo, 15).cumulos;
    const lat = grupo.reduce((s, p) => s + p.lat, 0) / grupo.length;
    const lon = grupo.reduce((s, p) => s + p.lon, 0) / grupo.length;
    expect(c.lat).toBeCloseTo(lat, 9);
    expect(c.lon).toBeCloseTo(lon, 9);
  });

  it('al acercar el mapa los cúmulos se parten: hay menos agrupados y más sueltos', () => {
    const muchos = cuadricula(18, 25);
    const lejos = agrupar(muchos, 14);
    const cerca = agrupar(muchos, 17);
    expect(lejos.cumulos.length).toBeGreaterThan(0);
    expect(cerca.sueltos.length).toBeGreaterThan(lejos.sueltos.length);
    expect(cerca.cumulos.reduce((n, c) => n + c.miembros.length, 0)).toBeLessThan(lejos.cumulos.reduce((n, c) => n + c.miembros.length, 0));
  });

  it('dibuja muchos menos elementos que puntos en una zona densa (cientos de servicios → decenas de marcas)', () => {
    const densa = cuadricula(20, 10); // 400 puntos en 200 m x 200 m
    const r = agrupar(densa, 15);
    expect(r.cumulos.length + r.sueltos.length).toBeLessThan(densa.length / 10);
  });

  it('dos puntos separados más que la celda no se agrupan solo por estar en la misma zona', () => {
    const base = cuadricula(6, 4); // 36 puntos agrupados cerca del origen
    const dosLejos = [punto('a', 2000, 0), punto('b', 0, 2000)];
    const r = agrupar([...base, ...dosLejos], 15);
    expect(r.sueltos.map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it('es determinista: el mismo conjunto en otro orden da los mismos cúmulos', () => {
    const muchos = cuadricula(12, 20);
    const a = agrupar(muchos, 15);
    const b = agrupar([...muchos].reverse(), 15);
    const firma = (r: typeof a) => r.cumulos.map((c) => `${c.clave}:${c.miembros.map((m) => m.id).sort().join(',')}`).sort();
    expect(firma(b)).toEqual(firma(a));
    expect(b.sueltos.map((p) => p.id).sort()).toEqual(a.sueltos.map((p) => p.id).sort());
  });

  it('respeta el tamaño de celda que se le pide', () => {
    const muchos = cuadricula(12, 20);
    const chica = agrupar(muchos, 15, { celdaPx: CELDA_PX / 2 });
    const grande = agrupar(muchos, 15, { celdaPx: CELDA_PX * 2 });
    expect(grande.cumulos.length + grande.sueltos.length).toBeLessThan(chica.cumulos.length + chica.sueltos.length);
  });

  it('con `minimo` en 0 agrupa también los conjuntos chicos', () => {
    const r = agrupar(cuadricula(3, 2), 14, { minimo: 0 });
    expect(r.cumulos.length).toBe(1);
  });
});

describe('zoomParaSeparar', () => {
  const muchos = cuadricula(20, 12);

  it('si el punto ya está suelto al zoom actual, no hace falta acercar más', () => {
    const solo = [...muchos, punto('aislado', 5000, 5000)];
    expect(zoomParaSeparar(solo, 'aislado', 13)).toBe(13);
  });

  it('devuelve el primer zoom en que el punto deja de estar dentro de un cúmulo', () => {
    const id = 'p10-10';
    const z = zoomParaSeparar(muchos, id, 13);
    expect(z).toBeGreaterThan(13);
    expect(z).toBeLessThanOrEqual(ZOOM_SIN_AGRUPAR);
    expect(agrupar(muchos, z).sueltos.some((p) => p.id === id)).toBe(true);
    if (z > 13) expect(agrupar(muchos, z - 1).sueltos.some((p) => p.id === id)).toBe(false);
  });

  it('nunca pasa del zoom en que se deja de agrupar, ni siquiera con puntos encimados', () => {
    const encimados = Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, lat: PLAZA.lat, lon: PLAZA.lon }));
    expect(zoomParaSeparar(encimados, 'e3', 12)).toBe(ZOOM_SIN_AGRUPAR);
  });

  it('un identificador que no existe deja el zoom como está', () => {
    expect(zoomParaSeparar(muchos, 'no-existe', 14)).toBe(14);
  });

  it('si ya se está más cerca que el zoom en que se deja de agrupar, no lo cambia', () => {
    expect(zoomParaSeparar(muchos, 'p3-3', 19)).toBe(19);
  });
});

describe('resumenDeCumulo', () => {
  it('cuenta los servicios y los reparte por grupo, del más numeroso al menos, con el singular donde toca', () => {
    const miembros = [{ g: 'Comida' }, { g: 'Comida' }, { g: 'Comida' }, { g: 'Salud' }, { g: 'Salud' }, { g: 'Transporte' }];
    expect(resumenDeCumulo(miembros, (m) => m.g)).toBe('6 servicios: 3 Comida, 2 Salud, 1 Transporte');
    expect(resumenDeCumulo(miembros.slice(0, 1), (m) => m.g)).toBe('1 servicio: 1 Comida');
  });
  it('a igual cantidad, por nombre (no por orden de llegada) y recorta lo que sobra', () => {
    const miembros = ['D', 'C', 'B', 'A', 'E', 'F'].map((g) => ({ g }));
    expect(resumenDeCumulo(miembros, (m) => m.g, 3)).toBe('6 servicios: 1 A, 1 B, 1 C y 3 grupos más');
  });
});
