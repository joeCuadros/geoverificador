import { coberturaPorGrupo, metricasPorAnillo, type CoberturaGrupo, type MetricasAnillos, type PeligroCercano, type ServicioCercano } from '@geoverificador/dominio/anillos';
import type { GrupoServicio } from '@geoverificador/dominio/categorias-servicio';
import { pesosPorOmision, semaforo, type PesosSemaforo, type ResultadoSemaforo } from '@geoverificador/dominio/semaforo';
import { peligrosEnRadio, serviciosEnRadio } from '@geoverificador/datos/anillos';
import type { Base } from '@geoverificador/datos/cliente';
import { fuente as leerFuente, type Punto } from '@geoverificador/datos/consultas';

/** De dónde sale un dato del entorno: la fuente, su licencia y la fecha de los datos. */
export interface FuenteDeEntorno {
  nombre: string;
  licencia: string | null;
  licenciaVerificada: boolean;
  fecha: string | null;
  url: string | null;
}

/** Lo que `GET /api/entorno` devuelve: los servicios y peligros alrededor de un punto, repartidos en anillos, y el indicador tipo semáforo con sus pesos. */
export interface EntornoDePunto {
  punto: Punto;
  /** Los radios de los anillos en metros, de menor a mayor. */
  radios: number[];
  /** Conteos crudos por anillo (acumulados) y por grupo, con la parte porcentual de cada grupo y la franja propia de cada anillo. */
  metricas: MetricasAnillos;
  /** Por grupo: si hay alguno dentro de los anillos y en cuál aparece primero. */
  cobertura: Record<GrupoServicio, CoberturaGrupo>;
  /** Todos los servicios dentro del anillo exterior, del más cercano al más lejano. */
  servicios: ServicioCercano[];
  peligros: PeligroCercano[];
  /** El semáforo: grupos, global, penalizaciones, radios y los pesos usados (una convención del proyecto, no una norma ni una recomendación). */
  semaforo: ResultadoSemaforo;
  /** Los pesos con los que se calculó (los mismos que `semaforo.pesos`), para mostrarlos al lado. */
  pesos: PesosSemaforo;
  /** Cada `fuenteId` de los servicios y peligros, con su nombre, licencia y fecha. */
  fuentes: Record<string, FuenteDeEntorno>;
}

/** Mide el entorno de un punto con los anillos dados (ya normalizados). */
export async function entornoDePunto(base: Base, punto: Punto, radios: readonly number[], pesos: PesosSemaforo = pesosPorOmision): Promise<EntornoDePunto> {
  const exterior = radios[radios.length - 1];
  const [servicios, peligros] = await Promise.all([serviciosEnRadio(base, punto, exterior), peligrosEnRadio(base, punto, exterior)]);
  const metricas = metricasPorAnillo(servicios, radios);
  const resultado = semaforo(metricas, peligros, pesos);

  const ids = [...new Set([...servicios, ...peligros].map((x) => x.fuenteId).filter((id): id is string => Boolean(id)))];
  const fuentes: Record<string, FuenteDeEntorno> = {};
  for (const [id, f] of await Promise.all(ids.map(async (id) => [id, await leerFuente(base, id)] as const))) {
    if (!f) continue;
    fuentes[id] = { nombre: f.nombre, licencia: f.licencia ?? null, licenciaVerificada: Boolean(f.licencia_verificada), fecha: f.fecha ? String(f.fecha).slice(0, 10) : null, url: f.url ?? null };
  }
  return { punto, radios: metricas.radios, metricas, cobertura: coberturaPorGrupo(metricas), servicios, peligros, semaforo: resultado, pesos: resultado.pesos, fuentes };
}
