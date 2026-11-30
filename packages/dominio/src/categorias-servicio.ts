/**
 * categorias-servicio.ts — Qué categorías crudas de la base forman cada grupo de servicio que ve la persona (ADR 0009).
 *
 * Son datos, no lógica: la tabla `lugar` guarda 14 categorías según el archivo de origen (`salud`, `salud_osm`, `educacion_superior`…) y los paraderos
 * de las rutas están en la tabla `paradero`. Una persona piensa en «salud», «educación», «transporte»; este módulo hace esa traducción en un solo lugar.
 *
 *   GRUPOS_SERVICIO       los grupos, su etiqueta en español y las categorías crudas de cada uno
 *   grupoDeCategoria      el grupo de una categoría cruda, o null si no es un servicio
 *   CATEGORIAS_RESPALDO   categorías de OpenStreetMap que solo valen donde no hay un punto oficial (regla de PRODUCT.md)
 *
 * Decisiones que conviene saber:
 *   - Los consultorios NO son «salud»: PRODUCT.md dice que son una categoría aparte, informativa, y que nunca cuentan como «salud cerca».
 *   - Abastecimiento (mercados y supermercados) y compras (malls) son grupos separados, como en la taxonomía por necesidad de PRODUCT.md.
 *   - Los puntos de acopio de agua se cuentan como grupo propio pero el indicador por omisión no los pondera (peso 0).
 */

export type GrupoServicio = 'salud' | 'consultorios' | 'educacion' | 'transporte' | 'areasVerdes' | 'abastecimiento' | 'compras' | 'finanzas' | 'comida' | 'recreacion' | 'acopio';

export interface DefGrupoServicio {
  id: GrupoServicio;
  /** Nombre que lee la persona. */
  etiqueta: string;
  /** Categorías crudas (tabla `lugar`, o `paradero`) que forman el grupo. */
  categorias: readonly string[];
}

/** Categoría con la que la consulta marca las paradas de la tabla `paradero` (no es una categoría de `lugar`). */
export const CATEGORIA_PARADERO = 'paradero';

export const GRUPOS_SERVICIO: readonly DefGrupoServicio[] = [
  { id: 'salud', etiqueta: 'Salud', categorias: ['salud', 'salud_osm'] },
  { id: 'consultorios', etiqueta: 'Consultorios médicos', categorias: ['consultorios'] },
  { id: 'educacion', etiqueta: 'Educación', categorias: ['educacion', 'educacion_osm', 'educacion_superior'] },
  { id: 'transporte', etiqueta: 'Transporte', categorias: ['transporte', CATEGORIA_PARADERO] },
  { id: 'areasVerdes', etiqueta: 'Áreas verdes', categorias: ['areasVerdes'] },
  { id: 'abastecimiento', etiqueta: 'Abastecimiento', categorias: ['mercados', 'supermercados'] },
  { id: 'compras', etiqueta: 'Compras y ocio', categorias: ['malls'] },
  { id: 'finanzas', etiqueta: 'Bancos y cajeros', categorias: ['finanzas'] },
  { id: 'comida', etiqueta: 'Comida fuera de casa', categorias: ['comida_fuera'] },
  { id: 'recreacion', etiqueta: 'Recreación', categorias: ['recreacion'] },
  { id: 'acopio', etiqueta: 'Puntos de acopio de agua', categorias: ['acopio'] },
];

/** Todas las categorías crudas que forman algún grupo (las que la consulta de servicios debe pedir a la base). */
export const CATEGORIAS_DE_SERVICIO: readonly string[] = GRUPOS_SERVICIO.flatMap((g) => g.categorias);

const GRUPO_POR_CATEGORIA: ReadonlyMap<string, GrupoServicio> = new Map(GRUPOS_SERVICIO.flatMap((g) => g.categorias.map((c) => [c, g.id] as const)));

/** El grupo de servicio de una categoría cruda, o null si la categoría no es un servicio. */
export function grupoDeCategoria(categoria: string): GrupoServicio | null {
  return GRUPO_POR_CATEGORIA.get(categoria) ?? null;
}

/** Etiqueta en español de un grupo. */
export function etiquetaDeGrupo(grupo: GrupoServicio): string {
  return GRUPOS_SERVICIO.find((g) => g.id === grupo)?.etiqueta ?? grupo;
}

/**
 * Categorías de OpenStreetMap que solo valen como respaldo: se cuentan únicamente donde no hay un punto de la categoría oficial a menos de
 * `DISTANCIA_RESPALDO_M` (PRODUCT.md: «OpenStreetMap solo como respaldo donde ningún punto oficial queda a menos de 200 m»). La clave es la categoría
 * de respaldo y el valor, la oficial que la sustituye.
 */
export const CATEGORIAS_RESPALDO: Readonly<Record<string, string>> = { salud_osm: 'salud', educacion_osm: 'educacion' };
export const DISTANCIA_RESPALDO_M = 200;

/** Un paradero de la tabla `paradero` a menos de esta distancia de una parada de `transporte` es el mismo objeto de OpenStreetMap contado dos veces. */
export const DISTANCIA_PARADERO_REPETIDO_M = 25;
