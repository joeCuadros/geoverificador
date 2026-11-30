/**
 * anillos.ts — Cómo se dicen los anillos de servicio y su semáforo en la conversación (ADR 0009). Sin red ni base de datos.
 *
 * El texto solo repite lo que devolvió la herramienta `entorno_por_anillos`: los conteos por anillo, el nivel del semáforo y su porcentaje, los peligros que restaron
 * y la salvedad de siempre: es una convención del proyecto, un indicador y no una recomendación.
 */
import { LIMITES_ANILLOS } from '@geoverificador/dominio/anillos';
import { GRUPOS_SERVICIO, etiquetaDeGrupo, type GrupoServicio } from '@geoverificador/dominio/categorias-servicio';
import type { NivelSemaforo } from '@geoverificador/dominio/semaforo';
import { lista } from '@geoverificador/dominio/texto';
import type { Salida } from './herramientas.ts';

const NIVEL: Record<NivelSemaforo, string> = { verde: 'verde', ambar: 'ámbar', rojo: 'rojo' };
const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);
const decimal = (n: number) => String(n).replace('.', ',');

/** «500 m», «1 km», «1,5 km»: el radio de un anillo como lo dice la persona. */
export function decirRadio(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${decimal(Math.round(m / 100) / 10)} km`;
}

/** «1 km», «1 km y 1,5 km», «500 m, 1 km y 2 km». */
export const decirRadios = (radios: readonly number[]): string => lista(radios.map(decirRadio));

/** Frase que avisa si lo que se pidió se acotó a los límites de los anillos (de 100 m a 5 km y hasta tres); null si entró tal cual. */
export function avisoDeLimites(pedidos: readonly number[], aplicados: readonly number[]): string | null {
  const { minM, maxM, maxAnillos } = LIMITES_ANILLOS;
  const fuera = pedidos.some((r) => r < minM || r > maxM);
  const demasiados = new Set(pedidos.map((r) => Math.round(r))).size > maxAnillos;
  if (!fuera && !demasiados) return null;
  return `Ajusté lo que pediste a los límites de los anillos (de ${decirRadio(minM)} a ${decirRadio(maxM)} y hasta ${maxAnillos}): quedan ${decirRadios(aplicados)}.`;
}

const servicios = (n: number) => `${n} ${plural(n, 'servicio', 'servicios')}`;

function detalleDeAnillo(porGrupo: Record<string, { n: number }>): string {
  const partes = GRUPOS_SERVICIO.map((g) => ({ g: g.id as GrupoServicio, n: porGrupo[g.id]?.n ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((x) => `${etiquetaDeGrupo(x.g)} ${x.n}`);
  return partes.length ? ` (${partes.join(', ')})` : '';
}

/**
 * La respuesta a «¿qué hay alrededor de este punto?» con los anillos: el titular (los conteos por anillo y el nivel del semáforo, dos frases) y el texto completo
 * (detalle por anillo y por grupo, peligros, pesos y límites). `etiqueta` es el nombre del punto si la persona lo dio.
 */
export function textoDeAnillos(r: Salida<'entorno_por_anillos'>, etiqueta: string | null = null): { titular: string; texto: string } {
  const anillos = r.metricas.anillos;
  const g = r.semaforo.global;
  const total = anillos[anillos.length - 1]?.total ?? 0;
  const donde = etiqueta ? `punto «${etiqueta}»` : 'punto elegido';

  const conteos = lista(anillos.map((a) => `${servicios(a.total)} dentro de ${decirRadio(a.radioM)}`));
  const nivel = `El semáforo, que es una convención del proyecto, sale en ${NIVEL[g.nivel]} (${decimal(g.pct)} %).`;
  const titular =
    total === 0
      ? `En el ${donde} no encontré servicios en los datos dentro de ${decirRadio(r.radios[r.radios.length - 1])}. ${nivel}`
      : `Alrededor del ${donde} hay ${conteos}. ${nivel}`;

  const lineas: string[] = [titular, ''];
  if (total === 0) lineas.push('Cero servicios siempre sale en rojo; puede deberse a datos no cargados de la zona y no a un problema del lugar.', '');
  lineas.push('Servicios por anillo (cada anillo incluye los de adentro):');
  for (const a of anillos) lineas.push(`• Hasta ${decirRadio(a.radioM)}: ${servicios(a.total)}${detalleDeAnillo(a.porGrupo)}`);

  lineas.push('', 'Por grupo (porcentaje de la meta, con más peso lo más cercano):');
  for (const x of r.semaforo.grupos) lineas.push(`• ${x.etiqueta}: ${NIVEL[x.nivel]}, ${decimal(x.pct)} %${x.contabiliza ? '' : ' (se cuenta, pero no suma ni resta)'}`);

  if (r.semaforo.penalizaciones.length) lineas.push('', 'Peligros de contexto que restaron puntos:', ...r.semaforo.penalizaciones.map((p) => `• ${p.explicacion}`));

  lineas.push(
    '',
    `Global: ${decimal(g.pct)} % (${NIVEL[g.nivel]}).`,
    g.explicacion[0] ?? r.semaforo.pesos.nota,
    'El semáforo es un indicador descriptivo de cuántos servicios hay cerca y con qué peso se combinaron: no es una recomendación de comprar ni de vivir en un lugar, y no cambia los criterios de ninguna búsqueda.',
    ...r.limites,
  );
  return { titular, texto: lineas.join('\n') };
}
