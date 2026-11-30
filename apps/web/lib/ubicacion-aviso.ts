/**
 * Dónde se puede medir el entorno de un aviso (funciones puras; las usan el chat, el mapa y la ficha, y las pruebas).
 *
 *  · exacta: el aviso trae coordenadas válidas dentro de Arequipa.
 *  · aproximada: no las trae, pero se conoce su distrito: se usa el punto representativo del distrito (`centrosDeDistritos` de datos), nunca un punto inventado, y todo lo que
 *    se muestre de él lo dice con `textoUbicacionAproximada`.
 *  · ninguna: ni coordenadas ni distrito reconocible. No hay de dónde medir; se dice por qué.
 */
import { enArequipa } from '@geoverificador/dominio/avisos';
import type { AvisoApi } from './marcadores.ts';

/** «JOSE LUIS BUSTAMANTE Y RIVERO» → «Jose Luis Bustamante y Rivero». */
export const nombreDeDistrito = (s: string): string =>
  s
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase())
    .replace(/\s(Y|De|Del|La|El)\b/g, (m) => m.toLowerCase());

export type UbicacionDeAviso = { tipo: 'exacta'; lat: number; lon: number } | { tipo: 'aproximada'; distrito: string; lat: number; lon: number } | { tipo: 'ninguna'; motivo: string };

const coordenadasValidas = (lat: unknown, lon: unknown): lat is number => typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon) && enArequipa(lat, lon);

export function ubicacionDeAviso(a: Pick<AvisoApi, 'lat' | 'lon' | 'distrito' | 'ubicacionAproximada'>): UbicacionDeAviso {
  if (coordenadasValidas(a.lat, a.lon)) return { tipo: 'exacta', lat: a.lat as number, lon: a.lon as number };
  const centro = a.ubicacionAproximada;
  if (centro && coordenadasValidas(centro.lat, centro.lon)) return { tipo: 'aproximada', distrito: nombreDeDistrito(centro.distrito), lat: centro.lat, lon: centro.lon };
  const distrito = a.distrito?.trim();
  return {
    tipo: 'ninguna',
    motivo: distrito
      ? `El aviso no trae coordenadas y su distrito (${nombreDeDistrito(distrito)}) no está en los datos: no hay un lugar del que medir el entorno.`
      : 'El aviso no trae coordenadas ni distrito: no hay un lugar del que medir el entorno.',
  };
}

/** La frase que acompaña, en la ficha, el tablero, el mapa y el chat, a todo lo que se muestra de un punto aproximado. */
export const textoUbicacionAproximada = (distrito: string): string => `Ubicación aproximada: centro del distrito ${nombreDeDistrito(distrito)} — el aviso no trae coordenadas`;

export const textoDePosicion = (posicion: number, total: number): string => `Aviso ${posicion} de ${total}`;

/** Un aviso de la búsqueda al que se puede ir desde la ficha: su número en la lista completa, cuántos hay y dónde se mide. */
export interface AvisoNavegable {
  id: number;
  titulo: string;
  posicion: number;
  total: number;
  ubicacion: Exclude<UbicacionDeAviso, { tipo: 'ninguna' }>;
}

/** Los avisos de la búsqueda con un lugar (exacto o aproximado), en el orden de la lista; los demás no tienen entorno que ver y se saltan. */
export function avisosNavegables(avisos: readonly AvisoApi[]): AvisoNavegable[] {
  const navegables: AvisoNavegable[] = [];
  avisos.forEach((a, i) => {
    const ubicacion = ubicacionDeAviso(a);
    if (ubicacion.tipo !== 'ninguna') navegables.push({ id: a.id, titulo: a.titulo?.trim() || 'Aviso sin título', posicion: i + 1, total: avisos.length, ubicacion });
  });
  return navegables;
}

/** El aviso anterior (-1) o siguiente (1) de la lista; null en los extremos (no da la vuelta) o si el aviso ya no está en la lista. */
export function vecinoDeAviso(lista: readonly AvisoNavegable[], id: number, sentido: -1 | 1): AvisoNavegable | null {
  const i = lista.findIndex((a) => a.id === id);
  return i < 0 ? null : (lista[i + sentido] ?? null);
}
