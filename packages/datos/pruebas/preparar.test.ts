/**
 * Preparación de la base en un despliegue: migra y carga los datos sin repetirse, y un archivo roto se registra sin tumbar a los demás.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { abrirBase, type Base } from '../src/cliente.ts';
import { abrirConEspera, prepararBase } from '../src/preparar.ts';
import { DATOS } from './apoyo.ts';

let carpeta: string;
let base: Base;
beforeAll(async () => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'geoverificador-preparar-'));
  for (const f of ['zonas_sismicas_e030.json', 'reglas_zonas.json', 'distritos_aqp.geojson']) fs.copyFileSync(path.join(DATOS, f), path.join(carpeta, f));
  base = await abrirBase('pglite://memoria');
});
afterAll(async () => {
  await base?.cerrar();
  fs.rmSync(carpeta, { recursive: true, force: true });
});

describe('prepararBase', () => {
  it('la primera vez migra y carga; la segunda no repite nada', async () => {
    const mensajes: string[] = [];
    const uno = await prepararBase(base, carpeta, (m) => mensajes.push(m));
    expect(uno.migraciones.length).toBeGreaterThan(0);
    expect(uno).toMatchObject({ cargados: 3, sinCambios: 0, fallos: [] });
    expect(mensajes.some((m) => m.includes('distritos_aqp.geojson'))).toBe(true);
    const filas = async () => (await base.consulta('SELECT (SELECT count(*) FROM distrito)::int AS d, (SELECT count(*) FROM archivo_dato)::int AS a'))[0];
    const antes = await filas();
    expect(antes.d).toBeGreaterThan(0);

    const dos = await prepararBase(base, carpeta);
    expect(dos).toMatchObject({ migraciones: [], cargados: 0, sinCambios: 3, fallos: [] });
    expect(await filas()).toEqual(antes);
  });

  it('un archivo roto queda en `fallos` y los demás se cargan; uno que ya no existe se quita solo si todo cargó', async () => {
    fs.writeFileSync(path.join(carpeta, 'peligros_aqp.geojson'), '{ no es json');
    const r = await prepararBase(base, carpeta);
    expect(r.fallos.map((f) => f.ruta)).toEqual(['peligros_aqp.geojson']);
    expect((await base.consulta("SELECT count(*)::int AS n FROM archivo_dato WHERE ruta = 'peligros_aqp.geojson'"))[0].n).toBe(0);

    fs.rmSync(path.join(carpeta, 'peligros_aqp.geojson'));
    fs.rmSync(path.join(carpeta, 'reglas_zonas.json'));
    const limpio = await prepararBase(base, carpeta);
    expect(limpio.fallos).toEqual([]);
    expect((await base.consulta('SELECT count(*)::int AS n FROM archivo_dato'))[0].n).toBe(2);
  });
});

describe('abrirConEspera', () => {
  it('una DATABASE_URL mal escrita falla enseguida, sin esperar', async () => {
    const inicio = Date.now();
    await expect(abrirConEspera('mysql://x', { segundos: 30, pausaMs: 10 })).rejects.toThrow(/debe empezar/);
    expect(Date.now() - inicio).toBeLessThan(5000);
  });
  it('una base que no responde se reintenta hasta el límite y entonces falla', async () => {
    const mensajes: string[] = [];
    // Puerto cerrado en localhost: rechazo inmediato, así que el límite lo da la espera.
    await expect(abrirConEspera('postgres://u:p@127.0.0.1:1/x', { segundos: 1, pausaMs: 200, registro: (m) => mensajes.push(m) })).rejects.toThrow();
    expect(mensajes.length).toBeGreaterThanOrEqual(1);
  });
});
