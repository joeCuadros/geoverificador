/**
 * anillos.ts — Servicios y peligros alrededor de un punto, en una sola consulta, para los anillos de servicio (ADR 0009).
 *
 * PostGIS (`ST_DWithin` sobre la geografía) solo ELIGE candidatos, con el mismo margen que consultas.ts. La distancia que se entrega la mide el núcleo
 * de dominio: haversine para un punto y distancia al borde para un polígono (un parque grande queda a 0 m si el punto está dentro). Así la cifra es
 * la misma que muestra la ficha.
 *
 * Qué se cuenta una sola vez:
 *   - Las categorías de respaldo de OpenStreetMap (`salud_osm`, `educacion_osm`) valen solo donde no hay un punto oficial de su categoría a menos de
 *     200 m (regla de PRODUCT.md).
 *   - Un paradero de la tabla `paradero` a menos de 25 m de una parada de `transporte` es el mismo objeto de OpenStreetMap.
 *   - Lo que `COMERCIO_EXCLUIDOS` deja fuera (Santa Natura) no entra en ningún grupo.
 */
import Calculos from '@geoverificador/dominio/nucleo/calculos';
import type { PeligroCercano, ServicioCercano } from '@geoverificador/dominio/anillos';
import { CATEGORIAS_DE_SERVICIO, CATEGORIAS_RESPALDO, CATEGORIA_PARADERO, DISTANCIA_PARADERO_REPETIDO_M, DISTANCIA_RESPALDO_M, grupoDeCategoria } from '@geoverificador/dominio/categorias-servicio';
import type { Base, Fila } from './cliente.ts';
import { peligrosDe, validarPunto, type Punto } from './consultas.ts';

const PT = 'ST_SetSRID(ST_MakePoint($1, $2), 4326)';
/** Misma holgura que consultas.ts: cubre la diferencia entre el elipsoide de PostGIS y la esfera del núcleo. */
const MARGEN = 1.01;
/** El radio más grande que se acepta: el límite de los anillos de dominio. */
export const RADIO_MAXIMO_M = 5000;

/** Categorías de `lugar` cuya regla de exclusión se pregunta al núcleo (la capa se llama como la categoría). */
const CAPAS_CON_EXCLUSION = new Set(['mercados', 'supermercados', 'malls']);

function validarRadio(radioM: number): void {
  if (!Number.isFinite(radioM) || radioM <= 0 || radioM > RADIO_MAXIMO_M) throw new RangeError(`Radio no válido: se esperaba un número de metros entre 1 y ${RADIO_MAXIMO_M}.`);
}

/** Distancia del punto al servicio: al borde si trae un polígono, en línea recta si es un punto. */
function distanciaA(p: Punto, f: Fila): number {
  if (f.forma) {
    const d = Calculos.distanciaAGeometriaM(p.lat, p.lon, f.forma);
    if (Number.isFinite(d)) return d;
  }
  return Calculos.haversine(p.lat, p.lon, f.lat, f.lon);
}

const cerca = (a: { lat: number; lon: number }, b: { lat: number; lon: number }, m: number): boolean => Calculos.haversine(a.lat, a.lon, b.lat, b.lon) <= m;

/**
 * Todos los servicios a `radioM` metros o menos del punto (equipamiento y paraderos), del más cercano al más lejano, con su grupo y la distancia del núcleo.
 * Una sola consulta sobre `lugar` y `paradero`. Para decidir los respaldos se piden candidatos hasta 200 m más allá del radio; esos no se devuelven.
 */
export async function serviciosEnRadio(base: Base, punto: Punto, radioM: number): Promise<ServicioCercano[]> {
  validarPunto(punto);
  validarRadio(radioM);
  const alcance = (radioM + DISTANCIA_RESPALDO_M) * MARGEN;
  const filas = await base.consulta(
    `SELECT 'lugar:' || l.id AS id, l.categoria, l.nombre, ST_Y(l.punto) AS lat, ST_X(l.punto) AS lon,
            CASE WHEN l.forma IS NULL THEN NULL ELSE ST_AsGeoJSON(l.forma, 15)::jsonb END AS forma, a.fuente_id
     FROM lugar l JOIN archivo_dato a ON a.ruta = l.archivo
     WHERE l.categoria = ANY ($4::text[]) AND ST_DWithin(COALESCE(l.forma, l.punto)::geography, ${PT}::geography, $3)
     UNION ALL
     SELECT 'paradero:' || p.id, '${CATEGORIA_PARADERO}', p.nombre, ST_Y(p.punto), ST_X(p.punto), NULL, a.fuente_id
     FROM paradero p JOIN archivo_dato a ON a.ruta = p.archivo
     WHERE ST_DWithin(p.punto::geography, ${PT}::geography, $3)`,
    [punto.lon, punto.lat, alcance, CATEGORIAS_DE_SERVICIO.filter((c) => c !== CATEGORIA_PARADERO)],
  );

  const candidatos: ServicioCercano[] = [];
  for (const f of filas) {
    if (CAPAS_CON_EXCLUSION.has(f.categoria) && Calculos.esComercioExcluido(f.categoria, { nombre: f.nombre })) continue;
    const grupo = grupoDeCategoria(f.categoria);
    if (!grupo) continue;
    candidatos.push({ id: f.id, categoria: f.categoria, grupo, nombre: f.nombre, lat: f.lat, lon: f.lon, distanciaM: distanciaA(punto, f), fuenteId: f.fuente_id });
  }

  const oficiales = (categoria: string) => candidatos.filter((c) => c.categoria === categoria);
  const paradas = oficiales('transporte');
  const sinRepetir = candidatos.filter((c) => {
    const oficial = CATEGORIAS_RESPALDO[c.categoria];
    if (oficial) return !oficiales(oficial).some((o) => cerca(c, o, DISTANCIA_RESPALDO_M));
    if (c.categoria === CATEGORIA_PARADERO) return !paradas.some((t) => cerca(c, t, DISTANCIA_PARADERO_REPETIDO_M));
    return true;
  });
  return sinRepetir.filter((c) => c.distanciaM <= radioM).sort((a, b) => a.distanciaM - b.distanciaM);
}

/**
 * Peligros del punto (volcánico que lo contiene; cauces y peligros geológicos a `radioM` o menos), reducidos a lo que necesita el indicador y a un punto donde dibujarlos.
 * Es `peligrosDe` con el radio del anillo exterior: no se repite su lógica ni se miden distancias de otra manera.
 */
export async function peligrosEnRadio(base: Base, punto: Punto, radioM: number): Promise<PeligroCercano[]> {
  validarPunto(punto);
  validarRadio(radioM);
  const peligros = await peligrosDe(base, punto, { radioM });
  return peligros.map((x) => ({
    clase: x.clase,
    tipo: x.tipo,
    nivel: x.nivel,
    nombre: x.nombre,
    distanciaM: x.distanciaM,
    fuenteId: x.fuenteId,
    // Dónde dibujarlo: el punto más cercano de su geometría, que calcula PostGIS (ST_ClosestPoint). Solo se agrega cuando existe.
    ...(x.puntoCercano ? { lat: x.puntoCercano.lat, lon: x.puntoCercano.lon } : {}),
  }));
}
