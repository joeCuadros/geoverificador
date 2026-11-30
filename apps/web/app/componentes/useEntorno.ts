'use client';
import { useEffect, useRef, useState } from 'react';
import type { EntornoDePunto } from '../../lib/entorno.ts';
import { urlDeEntorno, type FuenteDeEntornoPedida } from '../../lib/tablero.ts';

/** Lo que devuelve GET /api/entorno: el entorno medido y, si se pidió por aviso, cuál. */
export type EntornoServido = EntornoDePunto & { aviso: { id: number; titulo: string | null; url: string } | null };

export type LecturaDeEntorno = { ok: true; datos: EntornoServido } | { ok: false; mensaje: string };

/** Pide el entorno. Un error del servidor se devuelve con su mensaje; cancelar el pedido lanza AbortError (quien llama lo ignora). */
export async function leerEntorno(url: string, signal: AbortSignal): Promise<LecturaDeEntorno> {
  try {
    const r = await fetch(url, { signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, mensaje: typeof j.error === 'string' && j.error ? j.error : 'No se pudo medir el entorno de este punto.' };
    return { ok: true, datos: j as EntornoServido };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return { ok: false, mensaje: 'No se pudo conectar con el servidor. Revisa tu conexión.' };
  }
}

/**
 * El estado del entorno de un punto. Mientras se vuelve a medir con otros radios se conservan los datos de ese mismo punto (`datos`), para que el tablero no
 * parpadee; si cambia el punto, se descartan. `vacio`: no hay punto elegido.
 */
export interface EstadoEntorno {
  tipo: 'vacio' | 'cargando' | 'listo' | 'error';
  datos: EntornoServido | null;
  mensaje: string | null;
  reintentar: () => void;
}

interface Interno {
  tipo: EstadoEntorno['tipo'];
  datos: EntornoServido | null;
  mensaje: string | null;
  de: string | null;
}

const identidad = (f: FuenteDeEntornoPedida): string => (f.tipo === 'punto' ? `${f.lat.toFixed(6)}|${f.lon.toFixed(6)}` : `aviso:${f.id}`);

/** Mide el entorno de un punto con los radios dados (GET /api/entorno). Cancela el pedido anterior si cambia el punto o los radios; `reintentar` repite el último. */
export function useEntorno(fuente: FuenteDeEntornoPedida | null, radios: readonly number[]): EstadoEntorno {
  const [estado, setEstado] = useState<Interno>({ tipo: 'vacio', datos: null, mensaje: null, de: null });
  const [intento, setIntento] = useState(0);
  const url = fuente ? urlDeEntorno(fuente, radios) : null;
  const de = fuente ? identidad(fuente) : null;

  useEffect(() => {
    if (!url || !de) {
      setEstado({ tipo: 'vacio', datos: null, mensaje: null, de: null });
      return;
    }
    const control = new AbortController();
    setEstado((e) => ({ tipo: 'cargando', datos: e.de === de ? e.datos : null, mensaje: null, de }));
    leerEntorno(url, control.signal)
      .then((r) => setEstado((e) => (r.ok ? { tipo: 'listo', datos: r.datos, mensaje: null, de } : { tipo: 'error', datos: e.de === de ? e.datos : null, mensaje: r.mensaje, de })))
      .catch(() => undefined);
    return () => control.abort();
  }, [url, de, intento]);

  return { tipo: estado.tipo, datos: estado.datos, mensaje: estado.mensaje, reintentar: () => setIntento((n) => n + 1) };
}

export interface EntornoDeAviso {
  tipo: 'cargando' | 'listo' | 'error';
  datos: EntornoServido | null;
  mensaje: string | null;
}

/** El entorno de varios avisos (GET /api/entorno?aviso=ID) con los mismos radios, un pedido por aviso. Los que ya se midieron con esos radios no se piden de nuevo. */
export function useEntornosDeAvisos(ids: readonly number[], radios: readonly number[]): Record<number, EntornoDeAviso> {
  const [porAviso, setPorAviso] = useState<Record<string, EntornoDeAviso>>({});
  const enCurso = useRef(new Map<string, AbortController>());
  const clave = `${ids.join(',')}|${radios.join(',')}`;

  useEffect(() => {
    const vigentes = new Set(ids.map((id) => `${id}|${radios.join(',')}`));
    // Lo que ya no se necesita (otro radio, un aviso quitado) se cancela; lo que sigue vigente no se vuelve a pedir.
    for (const [k, c] of enCurso.current) if (!vigentes.has(k)) (c.abort(), enCurso.current.delete(k));
    for (const id of ids) {
      const k = `${id}|${radios.join(',')}`;
      if (enCurso.current.has(k)) continue;
      const control = new AbortController();
      enCurso.current.set(k, control);
      setPorAviso((p) => ({ ...p, [k]: { tipo: 'cargando', datos: null, mensaje: null } }));
      leerEntorno(urlDeEntorno({ tipo: 'aviso', id }, radios), control.signal)
        .then((r) => setPorAviso((p) => ({ ...p, [k]: r.ok ? { tipo: 'listo', datos: r.datos, mensaje: null } : { tipo: 'error', datos: null, mensaje: r.mensaje } })))
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  useEffect(() => {
    const pedidos = enCurso.current;
    return () => {
      for (const c of pedidos.values()) c.abort();
      pedidos.clear();
    };
  }, []);

  return Object.fromEntries(ids.map((id) => [id, porAviso[`${id}|${radios.join(',')}`] ?? { tipo: 'cargando', datos: null, mensaje: null }]));
}
