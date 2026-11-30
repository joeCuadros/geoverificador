/**
 * anillos.ts — Anillos de servicio alrededor de un punto y sus métricas (ADR 0009). Reglas puras: sin red ni base de datos.
 *
 *   ANILLOS_POR_OMISION     1 000 m y 1 500 m
 *   normalizarAnillos       radios de la persona -> lista ordenada, sin repetidos y dentro de los límites; si no queda ninguno, los de por omisión
 *   asignarAnillo           en qué anillo cae una distancia
 *   metricasPorAnillo       por anillo: cuántos servicios hay y qué parte del total es cada grupo (acumulado), más lo que hay solo en la franja
 *   coberturaPorGrupo       por grupo: ¿hay alguno dentro de los anillos y desde cuál?
 *
 * Los anillos son ACUMULADOS: el de 1 500 m incluye lo que cae en el de 1 000 m. La «franja» (`banda`) es lo que hay entre un anillo y el anterior;
 * el indicador por anillos (semaforo.ts) pondera por franja para que lo cercano pese más.
 *
 * Los conteos son crudos: si hay 600 restaurantes, la métrica dice 600. Quien los use para puntuar debe saturar con una meta por grupo
 * (semaforo-pesos.json) para que una categoría enorme no tape a las demás.
 *
 * Las distancias las mide quien llama con el núcleo de dominio (haversine, o distancia al borde para polígonos): aquí solo se reparten.
 */
import { GRUPOS_SERVICIO, type GrupoServicio } from './categorias-servicio.ts';

export const ANILLOS_POR_OMISION: readonly number[] = [1000, 1500];

export interface LimitesAnillos {
  /** Radio mínimo, en metros. */
  minM: number;
  /** Radio máximo, en metros. */
  maxM: number;
  /** Cuántos anillos como máximo. */
  maxAnillos: number;
}
export const LIMITES_ANILLOS: Readonly<LimitesAnillos> = { minM: 100, maxM: 5000, maxAnillos: 3 };

/** Un servicio a una distancia ya medida del punto. `id` es único entre tablas (`lugar:12`, `paradero:7`). */
export interface ServicioCercano {
  id: string;
  /** Categoría cruda de la base (`salud_osm`, `paradero`…). */
  categoria: string;
  grupo: GrupoServicio;
  nombre: string | null;
  lat: number;
  lon: number;
  /** Metros en línea recta; al borde si el servicio es un polígono (un parque). */
  distanciaM: number;
  fuenteId?: string;
}

/** Un peligro del punto con su distancia ya medida (0 si el punto está dentro). Lo que `peligrosEnRadio` entrega y el indicador penaliza. */
export interface PeligroCercano {
  /** `geologico` | `cauce` | `volcanico` | `sismo` | `denuncia`. */
  clase: string;
  tipo: string | null;
  /** Nivel del peligro volcánico (`alto`, `moderado`, `bajo`); null en las demás clases. */
  nivel: string | null;
  nombre: string | null;
  distanciaM: number;
  fuenteId?: string;
  /**
   * Un lugar representativo del peligro para dibujarlo en el mapa: el punto de su geometría más cercano al punto consultado. Ausente cuando el punto está dentro del
   * área (distancia 0) o cuando el dato no trae geometría. Es solo para ubicarlo; no entra en ningún cálculo.
   */
  lat?: number;
  lon?: number;
}

const aNumero = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN);

/**
 * Radios que pide la persona -> anillos válidos. Descarta lo que no es un número finito positivo, redondea a metros, acota cada radio a
 * [minM, maxM], ordena, quita repetidos (tras acotar) y conserva los `maxAnillos` más cercanos. Si no queda ninguno, devuelve los de por omisión.
 */
export function normalizarAnillos(radios: unknown, limites: LimitesAnillos = LIMITES_ANILLOS): number[] {
  const lista = Array.isArray(radios) ? radios : [];
  const validos = lista
    .map(aNumero)
    .filter((r) => Number.isFinite(r) && r > 0)
    .map((r) => Math.min(limites.maxM, Math.max(limites.minM, Math.round(r))));
  const unicos = [...new Set(validos)].sort((a, b) => a - b).slice(0, limites.maxAnillos);
  return unicos.length ? unicos : [...ANILLOS_POR_OMISION];
}

/** Índice del primer anillo (de menor a mayor) que contiene la distancia; el borde pertenece al anillo interior. -1 si cae fuera o no es válida. */
export function asignarAnillo(distanciaM: number, radios: readonly number[]): number {
  if (!Number.isFinite(distanciaM) || distanciaM < 0) return -1;
  return radios.findIndex((r) => distanciaM <= r);
}

export interface ConteoGrupo {
  n: number;
  /** Parte del total del anillo, 0 a 100, con un decimal (los de un anillo pueden sumar 99,9 o 100,1 por el redondeo). 0 si el anillo está vacío. */
  pct: number;
}

export interface MetricaAnillo {
  /** Radio exterior del anillo, en metros. */
  radioM: number;
  /** Servicios dentro del radio (acumulado: incluye los anillos interiores). */
  total: number;
  porGrupo: Record<GrupoServicio, ConteoGrupo>;
  /** Solo lo que hay entre el anillo anterior (`desdeM`) y este. */
  banda: { desdeM: number; total: number; porGrupo: Record<GrupoServicio, number> };
}

export interface MetricasAnillos {
  /** Radios normalizados, de menor a mayor. */
  radios: number[];
  anillos: MetricaAnillo[];
}

const GRUPOS: readonly GrupoServicio[] = GRUPOS_SERVICIO.map((g) => g.id);
const ceros = (): Record<GrupoServicio, number> => Object.fromEntries(GRUPOS.map((g) => [g, 0])) as Record<GrupoServicio, number>;
const redondear1 = (x: number): number => Math.round(x * 10) / 10;

/**
 * Reparte los servicios en los anillos. Normaliza los radios; ignora lo que cae fuera del último anillo o tiene una distancia no válida.
 * Con total 0 el porcentaje de cada grupo es 0 (nunca NaN).
 */
export function metricasPorAnillo(servicios: readonly ServicioCercano[], radios: unknown = ANILLOS_POR_OMISION): MetricasAnillos {
  const rs = normalizarAnillos(radios);
  const franjas = rs.map(() => ceros());
  for (const s of servicios) {
    const i = asignarAnillo(s.distanciaM, rs);
    if (i >= 0 && s.grupo in franjas[i]) franjas[i][s.grupo] += 1;
  }
  const acumulado = ceros();
  const anillos = rs.map((radioM, i): MetricaAnillo => {
    for (const g of GRUPOS) acumulado[g] += franjas[i][g];
    const total = GRUPOS.reduce((t, g) => t + acumulado[g], 0);
    const porGrupo = Object.fromEntries(GRUPOS.map((g) => [g, { n: acumulado[g], pct: total > 0 ? redondear1((acumulado[g] / total) * 100) : 0 }])) as Record<GrupoServicio, ConteoGrupo>;
    return { radioM, total, porGrupo, banda: { desdeM: i === 0 ? 0 : rs[i - 1], total: GRUPOS.reduce((t, g) => t + franjas[i][g], 0), porGrupo: { ...franjas[i] } } };
  });
  return { radios: rs, anillos };
}

export interface CoberturaGrupo {
  /** ¿Hay al menos un servicio del grupo dentro del anillo exterior? */
  presente: boolean;
  /** Índice del anillo más interior donde aparece, o null. */
  primerAnillo: number | null;
  radioM: number | null;
}

/** Por grupo: si hay alguno dentro de los anillos y en cuál aparece primero. Es lo que el indicador usa para decir «presente» o «ausente». */
export function coberturaPorGrupo(metricas: MetricasAnillos): Record<GrupoServicio, CoberturaGrupo> {
  return Object.fromEntries(
    GRUPOS.map((g) => {
      const i = metricas.anillos.findIndex((a) => a.porGrupo[g].n > 0);
      return [g, i < 0 ? { presente: false, primerAnillo: null, radioM: null } : { presente: true, primerAnillo: i, radioM: metricas.anillos[i].radioM }];
    }),
  ) as Record<GrupoServicio, CoberturaGrupo>;
}
