/**
 * Los radios del mapa: el de «cerca de» (el círculo de referencia) y los anillos de servicio (ADR 0009): cómo se validan y cómo se escriben.
 * Solo depende de reglas puras del dominio: lo usan el servidor y el navegador.
 */
import { normalizarAnillos } from '@geoverificador/dominio/anillos';

/** Un radio es un número finito y positivo, en metros. */
export const radioValido = (m: unknown): m is number => typeof m === 'number' && Number.isFinite(m) && m > 0;

/** «150 m», «1,5 km»: igual que el chat dice la distancia que la persona pidió. */
export function etiquetaDeRadio(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(Math.round(m / 100) / 10).toFixed(1).replace('.', ',')} km`;
}

export type LecturaDeRadios = { ok: true; radios: number[] } | { ok: false; error: string };

const NUMERO = /^\d+(\.\d+)?$/;

/**
 * Lee los anillos de la consulta (`radios=1000,1500`, en metros; se separan con coma, punto y coma o espacio). Sin el parámetro, los de por omisión.
 * Lo que no es un número positivo se rechaza con un mensaje; lo que sí lo es se normaliza como en todo el sistema: se acota a los límites de los
 * anillos, se ordena, se quitan repetidos y quedan los tres más cercanos.
 */
export function leerRadios(params: URLSearchParams, nombre = 'radios'): LecturaDeRadios {
  const trozos = params.getAll(nombre).flatMap((v) => v.split(/[\s,;]+/)).filter(Boolean);
  const numeros: number[] = [];
  for (const t of trozos) {
    const n = NUMERO.test(t) ? Number(t) : Number.NaN;
    if (!Number.isFinite(n) || n <= 0) return { ok: false, error: `Indica ${nombre} como metros separados por coma, por ejemplo ${nombre}=1000,1500 (llegó «${t.slice(0, 20)}»).` };
    numeros.push(n);
  }
  return { ok: true, radios: normalizarAnillos(numeros) };
}
