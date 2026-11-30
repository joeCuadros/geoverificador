/**
 * Respaldo de avisos: lo que sale de una base entra idéntico en otra (ids, historial de precios, ficha de entorno y punto), no se mezcla con avisos
 * que ya estaban y las secuencias siguen después del mayor id importado.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AvisoRecolectado } from '@geoverificador/dominio/avisos';
import { abrirBase, type Base } from '../src/cliente.ts';
import { guardarTipoCambio, ingerirCorrida } from '../src/avisos.ts';
import { migrar } from '../src/migrar.ts';
import { exportarAvisos, importarAvisos, leerRespaldo, TABLAS } from '../src/respaldo-avisos.ts';
import { baseDePrueba } from './apoyo.ts';

const TC = { fecha: '2026-11-12', venta: 3.75, fuente: 'doble de prueba' };
const DIA1 = new Date('2026-11-12T10:00:00.000Z');
const DIA5 = new Date('2026-11-16T10:00:00.000Z');

let n = 0;
const aviso = (extra: Partial<AvisoRecolectado>): AvisoRecolectado => ({
  fuente: 'urbania', id_fuente: `respaldo-${++n}`, url: `https://urbania.pe/inmueble/respaldo-${n}`, titulo: 'Departamento en venta en Yanahuara', tipo_inmueble: 'departamento', tipo_portal: 'Departamento',
  es_proyecto: false, precio: 420000, precio_max: null, moneda: 'PEN', area_total_m2: 95, area_construida_m2: 95, dormitorios: 3, dormitorios_max: null, banos: 2, estacionamientos: 1,
  distrito: 'YANAHUARA', zona: 'Yanahuara', direccion: null, lat: -16.3905, lon: -71.5435, fecha_publicacion: '2026-11-01', fecha_captura: DIA1.toISOString(), ...extra,
});

const lineasDe = async (base: Base): Promise<string[]> => {
  const out: string[] = [];
  for await (const l of exportarAvisos(base, DIA1)) out.push(l);
  return out;
};

const copia = (base: Base) =>
  base.consulta(
    `SELECT a.id, a.fuente_id, a.id_fuente, a.precio, a.moneda, a.precio_pen, a.estado, a.operacion, ST_X(a.punto) AS lon, ST_Y(a.punto) AS lat, a.grupo_id, a.corrida_id,
            a.primera_vez_visto, a.ultima_vez_visto, (SELECT count(*) FROM aviso_precio p WHERE p.aviso_id = a.id)::int AS precios, e.criterios
     FROM aviso a LEFT JOIN aviso_entorno e ON e.aviso_id = a.id ORDER BY a.id`,
  );

let origen: Base;
let destino: Base;
beforeAll(async () => {
  origen = await baseDePrueba();
  await origen.consulta('DELETE FROM aviso');
  await origen.consulta('DELETE FROM corrida_avisos');
  await guardarTipoCambio(origen, TC);
  const a = aviso({ precio: 400000 });
  const b = aviso({ precio: 120000, moneda: 'USD', lat: null, lon: null, direccion: null });
  await ingerirCorrida(origen, [a, b], { ahora: DIA1, fuentes: ['urbania'], tipoCambio: TC });
  await ingerirCorrida(origen, [{ ...a, precio: 385000 }, b], { ahora: DIA5, fuentes: ['urbania'], tipoCambio: TC });
  destino = await abrirBase('pglite://memoria');
  await migrar(destino);
});
afterAll(async () => {
  await origen?.consulta('DELETE FROM aviso'); // la base de pruebas es compartida: no deja avisos a las demás pruebas
  await origen?.consulta('DELETE FROM corrida_avisos');
  await origen?.cerrar();
  await destino?.cerrar();
});

describe('respaldo de avisos', () => {
  it('el encabezado va primero y cada fila nombra su tabla', async () => {
    const lineas = await lineasDe(origen);
    expect(JSON.parse(lineas[0])).toMatchObject({ formato: 'geoverificador-avisos', version: 1 });
    const filas = leerRespaldo(lineas);
    expect(filas.aviso).toHaveLength(2);
    expect(filas.corrida_avisos).toHaveLength(2);
    expect(filas.aviso_precio.length).toBeGreaterThanOrEqual(3); // dos primeros precios y el cambio de uno
    expect(filas.aviso_entorno.length).toBeGreaterThanOrEqual(1);
    expect(lineas.every((l) => !l.includes('\n'))).toBe(true);
  });

  it('importar en una base vacía deja los mismos avisos, con el mismo id, punto, historial y ficha de entorno', async () => {
    const lineas = await lineasDe(origen);
    const r = await importarAvisos(destino, lineas);
    expect(r.filas.aviso).toBe(2);
    const antes = await copia(origen);
    const despues = await copia(destino);
    expect(despues).toEqual(antes);
    expect(despues.some((f) => f.lon !== null && f.precios >= 2)).toBe(true);
    expect(despues.some((f) => f.lon === null)).toBe(true);
    for (const t of TABLAS) {
      const c = (b: Base) => b.consulta(`SELECT count(*)::int AS n FROM ${t}`);
      expect(await c(destino)).toEqual(await c(origen));
    }
  });

  it('volver a importar sin --reemplazar se niega y no duplica nada', async () => {
    const lineas = await lineasDe(origen);
    await expect(importarAvisos(destino, lineas)).rejects.toThrow(/--reemplazar/);
    expect((await destino.consulta('SELECT count(*)::int AS n FROM aviso'))[0].n).toBe(2);
  });

  it('con --reemplazar queda el mismo contenido, sin duplicados', async () => {
    const lineas = await lineasDe(origen);
    await importarAvisos(destino, lineas, { reemplazar: true });
    await importarAvisos(destino, lineas, { reemplazar: true });
    expect(await copia(destino)).toEqual(await copia(origen));
  });

  it('el aviso nuevo que se guarde después recibe un id mayor que los importados', async () => {
    const mayor = Number((await destino.consulta('SELECT max(id) AS m FROM aviso'))[0].m);
    await ingerirCorrida(destino, [aviso({})], { ahora: DIA5, fuentes: ['urbania'], tipoCambio: TC });
    const ids = (await destino.consulta('SELECT id FROM aviso ORDER BY id')).map((f) => Number(f.id));
    expect(ids.at(-1)).toBeGreaterThan(mayor);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('rechaza un archivo que no es un respaldo, o de otra versión, o con filas desconocidas', () => {
    expect(() => leerRespaldo([])).toThrow(/vacío/);
    expect(() => leerRespaldo(['{"avisos":[]}'])).toThrow(/no es un respaldo/);
    expect(() => leerRespaldo(['{"formato":"geoverificador-avisos","version":2}'])).toThrow(/Versión/);
    expect(() => leerRespaldo(['{"formato":"geoverificador-avisos","version":1}', '{"t":"usuario","r":{}}'])).toThrow(/desconocida/);
    expect(() => leerRespaldo(['no json'])).toThrow(/no es JSON/);
  });

  it('completa la operación «venta» en avisos de un respaldo anterior a la migración 0005', () => {
    const filas = leerRespaldo([
      '{"formato":"geoverificador-avisos","version":1}',
      '{"t":"aviso","r":{"id":1}}',
      '{"t":"aviso","r":{"id":2,"operacion":"alquiler"}}',
    ]);
    expect(filas.aviso.map((a) => a.operacion)).toEqual(['venta', 'alquiler']);
  });
});
