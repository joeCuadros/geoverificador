import { centrosDeDistritos, type CentroDeDistrito } from '@geoverificador/datos/consultas';
import { normalizar } from '@geoverificador/dominio/texto';
import { laBase } from './base.ts';
import type { AvisoApi } from './marcadores.ts';

/** Los distritos no cambian mientras corre el proceso: se leen una vez (si falla la lectura, la próxima petición vuelve a intentarlo). */
let centros: Promise<Map<string, CentroDeDistrito>> | null = null;
export function losCentrosDeDistrito(): Promise<Map<string, CentroDeDistrito>> {
  centros ??= laBase()
    .then(centrosDeDistritos)
    .catch((e) => {
      centros = null;
      throw e;
    });
  return centros;
}

/** Para cada aviso sin coordenadas con un distrito conocido, el punto representativo de ese distrito; para los demás, null. */
export async function conUbicacionAproximada<T extends { lat: number | null; lon: number | null; distrito?: string | null }>(avisos: readonly T[]): Promise<(T & Pick<AvisoApi, 'ubicacionAproximada'>)[]> {
  const faltan = avisos.some((a) => (a.lat === null || a.lon === null) && a.distrito);
  const mapa = faltan ? await losCentrosDeDistrito() : null;
  return avisos.map((a) => {
    const c = mapa && (a.lat === null || a.lon === null) && a.distrito ? mapa.get(normalizar(a.distrito)) : undefined;
    return { ...a, ubicacionAproximada: c ? { distrito: c.nombre, lat: c.lat, lon: c.lon } : null };
  });
}
