/**
 * Servicios y peligros alrededor de un punto, para los anillos (ADR 0009), contra PostGIS (PGlite) con los datos reales del repositorio.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Calculos from '@geoverificador/dominio/nucleo/calculos';
import { GRUPOS_SERVICIO, CATEGORIAS_RESPALDO, DISTANCIA_RESPALDO_M, grupoDeCategoria } from '@geoverificador/dominio/categorias-servicio';
import { coberturaPorGrupo, metricasPorAnillo } from '@geoverificador/dominio/anillos';
import { peligrosEnRadio, serviciosEnRadio } from '../src/anillos.ts';
import type { Base } from '../src/cliente.ts';
import { lugaresCerca, peligrosDe } from '../src/consultas.ts';
import { baseDePrueba } from './apoyo.ts';

const PLAZA = { lat: -16.39883, lon: -71.53697 };
let base: Base;
beforeAll(async () => {
  base = await baseDePrueba();
});
afterAll(() => base?.cerrar());

describe('serviciosEnRadio', () => {
  it('trae servicios de todos los grupos con la distancia del núcleo, ordenados del más cercano al más lejano', async () => {
    const s = await serviciosEnRadio(base, PLAZA, 1500);
    expect(s.length).toBeGreaterThan(50);
    expect(s.map((x) => x.distanciaM)).toEqual([...s.map((x) => x.distanciaM)].sort((a, b) => a - b));
    expect(s.every((x) => x.distanciaM <= 1500)).toBe(true);
    expect(s.every((x) => x.grupo === grupoDeCategoria(x.categoria))).toBe(true);
    expect(new Set(s.map((x) => x.id)).size).toBe(s.length);
    const grupos = new Set(s.map((x) => x.grupo));
    for (const g of ['salud', 'educacion', 'transporte', 'comida', 'finanzas']) expect(grupos.has(g as any), `falta el grupo ${g}`).toBe(true);
    for (const x of s) {
      expect(typeof x.lat).toBe('number');
      expect(typeof x.lon).toBe('number');
      expect(x.fuenteId).toBeTruthy();
    }
  });

  it('los restaurantes y los bancos coinciden con las consultas por categoría', async () => {
    const radio = 1200;
    const s = await serviciosEnRadio(base, PLAZA, radio);
    for (const categoria of ['comida_fuera', 'finanzas']) {
      const esperadas = await lugaresCerca(base, PLAZA, categoria, radio, { limite: 5000 });
      expect(s.filter((x) => x.categoria === categoria).map((x) => x.distanciaM).sort((x, y) => x - y)).toEqual(esperadas.map((l) => l.distanciaM));
    }
  });

  it('un parque grande se mide al borde: el punto dentro del parque queda a 0 m', async () => {
    const parque = (await base.consulta("SELECT ST_Y(punto) AS lat, ST_X(punto) AS lon FROM lugar WHERE categoria = 'areasVerdes' AND area_m2 > 20000 ORDER BY orden LIMIT 1"))[0];
    const s = await serviciosEnRadio(base, { lat: parque.lat, lon: parque.lon }, 300);
    const verde = s.filter((x) => x.grupo === 'areasVerdes');
    expect(verde.length).toBeGreaterThan(0);
    expect(verde[0].distanciaM).toBe(0);
  });

  it('incluye los paraderos de la tabla `paradero` sin repetir las paradas de `transporte`', async () => {
    const s = await serviciosEnRadio(base, PLAZA, 1500);
    const paraderos = s.filter((x) => x.categoria === 'paradero');
    const paradas = s.filter((x) => x.categoria === 'transporte');
    expect(paraderos.length + paradas.length).toBeGreaterThan(0);
    for (const p of paraderos) for (const t of paradas) expect(Calculos.haversine(p.lat, p.lon, t.lat, t.lon)).toBeGreaterThan(25);
  });

  it('las categorías de respaldo de OpenStreetMap solo cuentan donde no hay un punto oficial a menos de 200 m', async () => {
    const s = await serviciosEnRadio(base, PLAZA, 2500);
    for (const [respaldo, oficial] of Object.entries(CATEGORIAS_RESPALDO)) {
      const dePrueba = s.filter((x) => x.categoria === respaldo);
      const oficiales = s.filter((x) => x.categoria === oficial);
      for (const r of dePrueba) for (const o of oficiales) expect(Calculos.haversine(r.lat, r.lon, o.lat, o.lon)).toBeGreaterThan(DISTANCIA_RESPALDO_M);
    }
  });

  it('el respaldo repetido y los paraderos repetidos sí se descartan (no es una regla vacía)', async () => {
    const s = await serviciosEnRadio(base, PLAZA, 2500);
    const crudo = async (tabla: string, categoria: string) =>
      (await base.consulta(`SELECT count(*)::int AS n FROM ${tabla} WHERE ${categoria} AND ST_DWithin(COALESCE(${tabla === 'lugar' ? 'forma, ' : ''}punto)::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, 2500)`, [PLAZA.lon, PLAZA.lat]))[0].n;
    expect(s.filter((x) => x.categoria === 'educacion_osm').length).toBeLessThan(await crudo('lugar', "categoria = 'educacion_osm'"));
    expect(s.filter((x) => x.categoria === 'salud_osm').length).toBeLessThan(await crudo('lugar', "categoria = 'salud_osm'"));
    expect(s.filter((x) => x.categoria === 'paradero').length).toBeLessThan(await crudo('paradero', 'TRUE'));
  });

  it('deja fuera lo que la regla COMERCIO_EXCLUIDOS excluye (Santa Natura no es abastecimiento)', async () => {
    const s = await serviciosEnRadio(base, PLAZA, 5000);
    expect(s.some((x) => /santa natura/i.test(x.nombre ?? ''))).toBe(false);
  });

  it('un punto en el mar no tiene servicios', async () => {
    expect(await serviciosEnRadio(base, { lat: -17.2, lon: -72.5 }, 1500)).toEqual([]);
  });

  it('rechaza un punto o un radio que no son válidos', async () => {
    await expect(serviciosEnRadio(base, { lat: Number.NaN, lon: 0 }, 1000)).rejects.toThrow(RangeError);
    await expect(serviciosEnRadio(base, PLAZA, 0)).rejects.toThrow(RangeError);
    await expect(serviciosEnRadio(base, PLAZA, Number.NaN)).rejects.toThrow(RangeError);
    await expect(serviciosEnRadio(base, PLAZA, 999999)).rejects.toThrow(RangeError);
  });

  it('alimenta las métricas por anillo: los totales y la cobertura salen de los mismos servicios', async () => {
    const s = await serviciosEnRadio(base, PLAZA, 1500);
    const m = metricasPorAnillo(s, [1000, 1500]);
    expect(m.anillos[1].total).toBe(s.length);
    expect(m.anillos[0].total).toBe(s.filter((x) => x.distanciaM <= 1000).length);
    expect(m.anillos[1].total).toBeGreaterThanOrEqual(m.anillos[0].total);
    const suma = GRUPOS_SERVICIO.reduce((t, g) => t + m.anillos[1].porGrupo[g.id].n, 0);
    expect(suma).toBe(m.anillos[1].total);
    expect(coberturaPorGrupo(m).salud.presente).toBe(true);
  });
});

describe('peligrosEnRadio', () => {
  it('son los de peligrosDe con el radio del anillo exterior', async () => {
    const a = await peligrosEnRadio(base, PLAZA, 1500);
    const b = await peligrosDe(base, PLAZA, { radioM: 1500 });
    expect(a).toEqual(b.map((x) => ({ clase: x.clase, nivel: x.nivel, tipo: x.tipo, nombre: x.nombre, distanciaM: x.distanciaM, fuenteId: x.fuenteId, ...(x.puntoCercano ? { lat: x.puntoCercano.lat, lon: x.puntoCercano.lon } : {}) })));
  });
  it('cada peligro fuera del punto trae las coordenadas de su punto más cercano (para dibujarlo); el que contiene al punto, no', async () => {
    // Un punto a unos 90 m de un cauce de la base: así hay al menos un peligro fuera del punto, sin depender de dónde caiga la Plaza.
    const cauce = (await base.consulta("SELECT ST_Y(ST_PointOnSurface(geom)) AS lat, ST_X(ST_PointOnSurface(geom)) AS lon FROM peligro WHERE clase = 'cauce' ORDER BY archivo, orden LIMIT 1"))[0];
    const cerca = { lat: cauce.lat, lon: cauce.lon + 0.0009 };
    const a = await peligrosEnRadio(base, cerca, 500);
    expect(a.some((x) => x.clase === 'cauce' && x.distanciaM > 0)).toBe(true);
    for (const x of a) {
      if (x.distanciaM > 0) {
        expect(typeof x.lat, `${x.clase} ${x.nombre}`).toBe('number');
        expect(typeof x.lon).toBe('number');
        // El punto cercano está donde se dijo: a esa distancia del punto elegido.
        expect(Math.abs(Calculos.haversine(cerca.lat, cerca.lon, x.lat!, x.lon!) - x.distanciaM)).toBeLessThanOrEqual(Math.max(5, x.distanciaM * 0.1));
      } else {
        expect(x.lat).toBeUndefined();
        expect(x.lon).toBeUndefined();
      }
    }
  });
  it('rechaza un radio que no es válido', async () => {
    await expect(peligrosEnRadio(base, PLAZA, -5)).rejects.toThrow(RangeError);
  });
});
