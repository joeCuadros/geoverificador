/**
 * respaldo-avisos.ts — Pasa los avisos de una base a otra (p. ej. del PGlite local a la base PostgreSQL de un despliegue).
 *
 * Formato JSONL: la primera línea es el encabezado {formato, version, exportado}; cada línea siguiente es {t: tabla, r: fila}. Las filas conservan sus
 * identificadores (los avisos, su historial de precios, su ficha de entorno y las corridas se refieren entre sí por id). El punto de cada aviso viaja
 * como lon/lat. Las tablas son las de la migración 0003: tipo_cambio, corrida_avisos, aviso, aviso_precio y aviso_entorno.
 *
 * Importar es todo o nada y no mezcla: si el destino ya tiene avisos se niega, salvo `reemplazar`, que borra antes los avisos y las corridas del destino.
 */
import type { Base } from './cliente.ts';
import { sembrarFuentes } from './cargar.ts';

export const FORMATO = 'geoverificador-avisos';
export const VERSION = 1;
const LOTE = 500;

/** Tablas en el orden en que se pueden insertar (cada una solo apunta a las anteriores). */
export const TABLAS = ['tipo_cambio', 'corrida_avisos', 'aviso', 'aviso_precio', 'aviso_entorno'] as const;
export type Tabla = (typeof TABLAS)[number];

const SELECCION: Record<Tabla, string> = {
  tipo_cambio: 'SELECT to_jsonb(t) AS r FROM tipo_cambio t ORDER BY fecha',
  corrida_avisos: 'SELECT to_jsonb(c) AS r FROM corrida_avisos c ORDER BY id',
  aviso: "SELECT (to_jsonb(a) - 'punto') || jsonb_build_object('lon', ST_X(a.punto), 'lat', ST_Y(a.punto)) AS r FROM aviso a ORDER BY id",
  aviso_precio: 'SELECT to_jsonb(p) AS r FROM aviso_precio p ORDER BY id',
  aviso_entorno: 'SELECT to_jsonb(e) AS r FROM aviso_entorno e ORDER BY aviso_id',
};

export interface ResumenRespaldo {
  filas: Record<Tabla, number>;
}

/** Las líneas JSONL del respaldo, una a una (sin saltos de línea dentro). */
export async function* exportarAvisos(base: Base, ahora: Date = new Date()): AsyncGenerator<string> {
  yield JSON.stringify({ formato: FORMATO, version: VERSION, exportado: ahora.toISOString() });
  for (const t of TABLAS) for (const f of await base.consulta<{ r: unknown }>(SELECCION[t])) yield JSON.stringify({ t, r: f.r });
}

/** Lee las líneas de un respaldo y las valida. */
export function leerRespaldo(lineas: Iterable<string>): Record<Tabla, Record<string, unknown>[]> {
  const filas: Record<Tabla, Record<string, unknown>[]> = { tipo_cambio: [], corrida_avisos: [], aviso: [], aviso_precio: [], aviso_entorno: [] };
  let n = 0;
  for (const linea of lineas) {
    if (!linea.trim()) continue;
    n++;
    let x: any;
    try {
      x = JSON.parse(n === 1 && linea.charCodeAt(0) === 0xfeff ? linea.slice(1) : linea);
    } catch {
      throw new Error(`Línea ${n}: no es JSON.`);
    }
    if (n === 1) {
      if (x?.formato !== FORMATO) throw new Error(`El archivo no es un respaldo de avisos (se esperaba el formato «${FORMATO}»).`);
      if (x.version !== VERSION) throw new Error(`Versión de respaldo ${x.version} no soportada (esta es la ${VERSION}).`);
      continue;
    }
    if (!(TABLAS as readonly string[]).includes(x?.t) || typeof x.r !== 'object' || x.r === null) throw new Error(`Línea ${n}: fila desconocida.`);
    // Respaldos anteriores a la migración 0005 no traen la operación: entonces solo se recolectaban ventas.
    if (x.t === 'aviso' && x.r.operacion == null) x.r.operacion = 'venta';
    filas[x.t as Tabla].push(x.r);
  }
  if (n === 0) throw new Error('El archivo está vacío.');
  return filas;
}

const INSERCION: Record<Tabla, string> = {
  tipo_cambio: 'INSERT INTO tipo_cambio SELECT * FROM jsonb_populate_recordset(NULL::tipo_cambio, $1::jsonb) ON CONFLICT (fecha) DO NOTHING',
  corrida_avisos: 'INSERT INTO corrida_avisos SELECT * FROM jsonb_populate_recordset(NULL::corrida_avisos, $1::jsonb)',
  aviso: 'INSERT INTO aviso SELECT * FROM jsonb_populate_recordset(NULL::aviso, $1::jsonb)',
  aviso_precio: 'INSERT INTO aviso_precio SELECT * FROM jsonb_populate_recordset(NULL::aviso_precio, $1::jsonb)',
  aviso_entorno: 'INSERT INTO aviso_entorno SELECT * FROM jsonb_populate_recordset(NULL::aviso_entorno, $1::jsonb)',
};

/** Guarda un respaldo en `base`. Devuelve cuántas filas trajo cada tabla. */
export async function importarAvisos(base: Base, lineas: Iterable<string>, { reemplazar = false }: { reemplazar?: boolean } = {}): Promise<ResumenRespaldo> {
  const filas = leerRespaldo(lineas);
  await sembrarFuentes(base);
  await base.transaccion(async (tx) => {
    const previos = Number((await tx.consulta('SELECT (SELECT count(*) FROM aviso) + (SELECT count(*) FROM corrida_avisos) AS n'))[0].n);
    if (previos > 0 && !reemplazar) throw new Error(`La base de destino ya tiene avisos o corridas (${previos} filas). Para sustituirlos use --reemplazar.`);
    if (reemplazar) {
      await tx.consulta('DELETE FROM aviso'); // arrastra el historial de precios y la ficha de entorno
      await tx.consulta('DELETE FROM corrida_avisos');
    }
    for (const t of TABLAS) {
      for (let i = 0; i < filas[t].length; i += LOTE) {
        const lote = JSON.stringify(filas[t].slice(i, i + LOTE));
        await tx.consulta(INSERCION[t], [lote]);
        if (t === 'aviso') {
          await tx.consulta(
            'UPDATE aviso a SET punto = ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326) FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, lon float8, lat float8) WHERE a.id = x.id AND x.lon IS NOT NULL AND x.lat IS NOT NULL',
            [lote],
          );
        }
      }
    }
    // Las secuencias siguen después del mayor id importado: el próximo aviso no choca con uno traído.
    for (const tabla of ['corrida_avisos', 'aviso', 'aviso_precio']) {
      await tx.consulta(`SELECT setval(pg_get_serial_sequence('${tabla}', 'id'), GREATEST((SELECT COALESCE(max(id), 0) FROM ${tabla}), 1), (SELECT count(*) > 0 FROM ${tabla}))`);
    }
  });
  const resumen = { tipo_cambio: 0, corrida_avisos: 0, aviso: 0, aviso_precio: 0, aviso_entorno: 0 };
  for (const t of TABLAS) resumen[t] = filas[t].length;
  return { filas: resumen };
}
