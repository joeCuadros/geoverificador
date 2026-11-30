/**
 * El tablero del entorno (ADR 0009): lo que la ficha y el mapa muestran de los anillos de servicio y del semáforo. Solo funciones puras (formato, agrupación, filtros,
 * escala de las barras, cuadro de comparación); lo que se dibuja vive en los componentes. Lo usan el navegador y las pruebas.
 *
 * El semáforo es una convención del proyecto, nunca una recomendación: ninguna de estas funciones ordena zonas ni avisos por su nivel ni nombra un «mejor».
 */
import { ANILLOS_POR_OMISION, LIMITES_ANILLOS, asignarAnillo, normalizarAnillos, type PeligroCercano, type ServicioCercano } from '@geoverificador/dominio/anillos';
import { GRUPOS_SERVICIO, etiquetaDeGrupo, type GrupoServicio } from '@geoverificador/dominio/categorias-servicio';
import type { NivelSemaforo, PesosSemaforo } from '@geoverificador/dominio/semaforo';
import type { EntornoDePunto, FuenteDeEntorno } from './entorno.ts';
import { radioValido } from './radio.ts';

// ------------------------------------------------------------------ Textos

const coma = (n: number): string => String(n).replace('.', ',');

/** «500 m», «1 km», «1,5 km», «1,25 km»: un radio como se dice en voz alta (sin «,0» de sobra). */
export function textoDeRadio(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${coma(Math.round(m / 10) / 100)} km`;
}

/** Una distancia medida: metros enteros y, desde 1 km, un decimal. */
export function textoDeDistancia(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${coma(Math.round(m / 100) / 10)} km`;
}

/** «72 %», «72,5 %»: el porcentaje del indicador tal como lo dice el asistente. */
export const textoDePorcentaje = (pct: number): string => `${coma(Math.round(pct * 10) / 10)} %`;

const NIVELES: Record<NivelSemaforo, string> = { verde: 'Verde', ambar: 'Ámbar', rojo: 'Rojo' };
export const textoDeNivel = (n: NivelSemaforo): string => NIVELES[n];

/** La franja de un anillo: «Hasta 1 km» para el primero y «De 1 km a 1,5 km» para los demás; -1 es lo que cae fuera de todos. */
export function textoDeAnillo(indice: number, radios: readonly number[]): string {
  if (indice < 0 || indice >= radios.length) return 'Fuera de los anillos';
  return indice === 0 ? `Hasta ${textoDeRadio(radios[0])}` : `De ${textoDeRadio(radios[indice - 1])} a ${textoDeRadio(radios[indice])}`;
}

/** De dónde sale un dato: la fuente, la fecha de sus datos y su licencia. Una fuente que no está registrada se dice tal cual. */
export function textoDeFuente(fuentes: Record<string, FuenteDeEntorno>, fuenteId: string | undefined): string {
  const f = fuenteId ? fuentes[fuenteId] : undefined;
  if (!f) return 'Fuente no registrada';
  const licencia = f.licencia ? ` · licencia ${f.licencia}${f.licenciaVerificada ? '' : ' (sin verificar)'}` : '';
  return `Fuente: ${f.nombre} · ${f.fecha ? `datos del ${f.fecha}` : 'sin fecha registrada'}${licencia}`;
}

// ------------------------------------------------------------------ Estilo de los grupos

export const FORMAS_DE_ICONO = ['circulo', 'cuadrado', 'rombo', 'triangulo', 'hexagono', 'pentagono'] as const;
export type FormaDeIcono = (typeof FORMAS_DE_ICONO)[number];

/**
 * Cómo se reconoce cada grupo en el mapa y en el tablero: una forma, una letra y un color. El color nunca es lo único que distingue a un grupo (la forma y la letra
 * lo dicen también) y todos son lo bastante oscuros para llevar encima una letra blanca y verse sobre el fondo claro del mapa.
 */
export const ESTILO_DE_GRUPO: Record<GrupoServicio, { color: string; forma: FormaDeIcono; letra: string }> = {
  salud: { color: '#b42318', forma: 'cuadrado', letra: 'S' },
  consultorios: { color: '#9a3412', forma: 'rombo', letra: 'M' },
  educacion: { color: '#1d4ed8', forma: 'circulo', letra: 'E' },
  transporte: { color: '#0e7490', forma: 'hexagono', letra: 'T' },
  areasVerdes: { color: '#15803d', forma: 'triangulo', letra: 'V' },
  abastecimiento: { color: '#854d0e', forma: 'pentagono', letra: 'A' },
  compras: { color: '#a21caf', forma: 'circulo', letra: 'C' },
  finanzas: { color: '#3f3f9f', forma: 'rombo', letra: 'B' },
  comida: { color: '#be185d', forma: 'hexagono', letra: 'R' },
  recreacion: { color: '#6d28d9', forma: 'triangulo', letra: 'O' },
  acopio: { color: '#0f766e', forma: 'pentagono', letra: 'H' },
};

/** El contorno de cada forma en una cuadrícula de 24: el mismo dibujo en el mapa y en el tablero. */
const TRAZO_DE_FORMA: Record<FormaDeIcono, string> = {
  circulo: 'M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 1 0 0-19z',
  cuadrado: 'M3.5 3.5h17v17h-17z',
  rombo: 'M12 1.8l10.2 10.2L12 22.2L1.8 12z',
  triangulo: 'M12 2.2l10 18H2z',
  hexagono: 'M7.2 3h9.6l5 9l-5 9H7.2l-5-9z',
  pentagono: 'M12 2l9.8 7.2l-3.8 11.6H6L2.2 9.2z',
};
export const trazoDeForma = (forma: FormaDeIcono): string => TRAZO_DE_FORMA[forma];

// ------------------------------------------------------------------ Barras y filas de grupo

/** El ancho de una barra (de 0 a 1) para `n` frente al mayor valor: lo que existe nunca desaparece (mínimo visible) y 0 es 0. */
export function anchoDeBarra(n: number, maximo: number): number {
  if (!(n > 0) || !(maximo > 0)) return 0;
  return Math.min(1, Math.max(0.04, n / maximo));
}

export interface ConteoDeAnillo {
  radioM: number;
  /** Servicios del grupo dentro del radio (acumulado: incluye los anillos de adentro). */
  n: number;
  /** Cuánto de la barra se llena, de 0 a 1, con la misma escala para todos los grupos y anillos. */
  ancho: number;
}

export interface FilaDeGrupo {
  grupo: GrupoServicio;
  etiqueta: string;
  nivel: NivelSemaforo;
  pct: number;
  peso: number;
  meta: number;
  /** ¿Cuenta en el global? Los de peso 0 se muestran, pero no suben ni bajan el semáforo. */
  contabiliza: boolean;
  porAnillo: ConteoDeAnillo[];
  /** Servicios dentro del anillo exterior. */
  total: number;
  /** No hay ninguno en los datos dentro de los anillos: es «sin datos de la zona», no un problema del lugar. */
  ausente: boolean;
  explicacion: string[];
}

/** Una fila por grupo, en el orden del indicador, con el semáforo del grupo y sus conteos por anillo. Las barras comparten una sola escala. */
export function filasDeGrupos(e: Pick<EntornoDePunto, 'semaforo' | 'metricas'>): FilaDeGrupo[] {
  const maximo = Math.max(0, ...e.metricas.anillos.flatMap((a) => Object.values(a.porGrupo).map((c) => c.n)));
  return e.semaforo.grupos.map((g) => {
    const porAnillo = e.metricas.anillos.map((a) => ({ radioM: a.radioM, n: a.porGrupo[g.grupo]?.n ?? 0, ancho: anchoDeBarra(a.porGrupo[g.grupo]?.n ?? 0, maximo) }));
    const total = porAnillo[porAnillo.length - 1]?.n ?? 0;
    return { grupo: g.grupo, etiqueta: g.etiqueta, nivel: g.nivel, pct: g.pct, peso: g.peso, meta: g.meta, contabiliza: g.contabiliza, porAnillo, total, ausente: total === 0, explicacion: g.explicacion };
  });
}

// ------------------------------------------------------------------ Servicios

export interface ServicioConAnillo extends ServicioCercano {
  /** Índice del anillo (de 0) en cuya franja cae; -1 si queda fuera de todos. */
  anillo: number;
}

export interface FiltroDeServicios {
  /** Solo este grupo; null: todos. */
  grupo: GrupoServicio | null;
  /** Solo lo que está dentro de este anillo (acumulado: «hasta 1 km» incluye lo de adentro); null: todos. */
  hastaAnillo: number | null;
}

const porDistancia = (a: ServicioConAnillo, b: ServicioConAnillo): number => a.distanciaM - b.distanciaM || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function conAnillo(servicios: readonly ServicioCercano[], radios: readonly number[]): ServicioConAnillo[] {
  return servicios.map((s) => ({ ...s, anillo: asignarAnillo(s.distanciaM, radios) })).filter((s) => s.anillo >= 0);
}

/** Los servicios dentro de los anillos, del más cercano al más lejano (a igual distancia, por identificador: no por grupo ni por nombre), con el filtro aplicado. */
export function filtrarServicios(servicios: readonly ServicioCercano[], radios: readonly number[], filtro: FiltroDeServicios): ServicioConAnillo[] {
  return conAnillo(servicios, radios)
    .filter((s) => (filtro.grupo === null || s.grupo === filtro.grupo) && (filtro.hastaAnillo === null || s.anillo <= filtro.hastaAnillo))
    .sort(porDistancia);
}

/**
 * Cuántos servicios entran como máximo en el mapa (repartidos entre los grupos, los más cercanos de cada uno): el total sigue a la vista en el tablero. Se dibujan
 * agrupados en cúmulos (`agrupar.ts`), así que el tope ya no es lo que mantiene el mapa legible, sino lo que mantiene acotado el trabajo del navegador.
 */
export const TOPE_DE_SERVICIOS_EN_MAPA = 1500;

/**
 * Los servicios que se dibujan en el mapa: los de los anillos que no están ocultos (un anillo oculto esconde su círculo y los servicios de su franja), del grupo
 * elegido y hasta el tope (repartido entre los grupos si no caben todos), del más cercano al más lejano.
 */
export function serviciosParaMapa(servicios: readonly ServicioCercano[], radios: readonly number[], opciones: { grupo: GrupoServicio | null; ocultos: readonly number[]; tope?: number }): ServicioConAnillo[] {
  const { grupo, ocultos, tope = TOPE_DE_SERVICIOS_EN_MAPA } = opciones;
  const candidatos = conAnillo(servicios, radios)
    .filter((s) => (grupo === null || s.grupo === grupo) && !ocultos.includes(radios[s.anillo]))
    .sort(porDistancia);
  if (candidatos.length <= tope) return candidatos;
  // Más de los que caben: se reparte el cupo entre los grupos (el más cercano de cada uno primero, luego el segundo…), así los cientos de restaurantes del centro
  // no tapan a los demás grupos ni todo queda apilado alrededor del punto.
  const posicion = new Map<string, number>();
  const vistos = new Map<string, number>();
  for (const s of candidatos) {
    const n = vistos.get(s.grupo) ?? 0;
    posicion.set(s.id, n);
    vistos.set(s.grupo, n + 1);
  }
  return [...candidatos].sort((a, b) => posicion.get(a.id)! - posicion.get(b.id)! || porDistancia(a, b)).slice(0, tope).sort(porDistancia);
}

// ------------------------------------------------------------------ Peligros y pesos

const ETIQUETA_DE_PELIGRO: Record<string, string> = {
  volcanico: 'Peligro volcánico',
  cauce: 'Cauce o quebrada',
  geologico: 'Peligro geológico',
  sismo: 'Sismo registrado',
  denuncia: 'Denuncia ciudadana',
};

/** El rótulo corto que acompaña al marcador de un peligro en el mapa (el nombre completo va en su cuadro y en la lista). */
const ETIQUETA_CORTA_DE_PELIGRO: Record<string, string> = {
  volcanico: 'Volcánico',
  cauce: 'Cauce',
  geologico: 'Geológico',
  sismo: 'Sismo',
  denuncia: 'Denuncia',
};

/** Los peligros comparten con los servicios el estado de «resaltado» y «elegido» (un solo identificador de texto): los suyos empiezan con `peligro:`. */
export const esIdDePeligro = (id: string): boolean => id.startsWith('peligro:');

export interface FilaDePeligro {
  clave: string;
  /** `peligro:N`, con N el lugar en la lista (del más cercano al más lejano): es el identificador del marcador del mapa. */
  id: string;
  clase: string;
  etiqueta: string;
  etiquetaCorta: string;
  /** Nivel del peligro volcánico (alto, moderado, bajo); null en las demás clases. */
  nivel: string | null;
  nombre: string | null;
  distancia: string;
  anillo: string;
  /** Índice del anillo en cuya franja cae; -1 si queda fuera de todos. */
  anilloIndice: number;
  fuente: string;
  /** Dónde dibujarlo (el punto de su geometría más cercano al punto elegido); null si no tiene (el punto está dentro del área). */
  lat: number | null;
  lon: number | null;
  /** ¿Tiene marcador en el mapa? */
  enMapa: boolean;
}

const coordenadaValida = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Los peligros cercanos, del más cercano al más lejano, con su distancia, su anillo y su fuente. Es contexto de riesgo, no una evaluación. */
export function filasDePeligros(peligros: readonly PeligroCercano[], radios: readonly number[], fuentes: Record<string, FuenteDeEntorno>): FilaDePeligro[] {
  return [...peligros]
    .sort((a, b) => a.distanciaM - b.distanciaM || a.clase.localeCompare(b.clase))
    .map((p, i) => {
      const enMapa = coordenadaValida(p.lat) && coordenadaValida(p.lon);
      const anilloIndice = asignarAnillo(p.distanciaM, radios);
      return {
        clave: `${p.clase}-${i}`,
        id: `peligro:${i}`,
        clase: p.clase,
        etiqueta: ETIQUETA_DE_PELIGRO[p.clase] ?? p.clase,
        etiquetaCorta: ETIQUETA_CORTA_DE_PELIGRO[p.clase] ?? p.clase,
        nivel: p.nivel,
        nombre: p.nombre,
        distancia: p.distanciaM === 0 ? 'El punto está dentro del área' : textoDeDistancia(p.distanciaM),
        anillo: textoDeAnillo(anilloIndice, radios),
        anilloIndice,
        fuente: textoDeFuente(fuentes, p.fuenteId),
        lat: enMapa ? (p.lat as number) : null,
        lon: enMapa ? (p.lon as number) : null,
        enMapa,
      };
    });
}

/** Un peligro que se dibuja en el mapa: lo de su fila más sus coordenadas, ya comprobadas. */
export type PeligroParaMapa = FilaDePeligro & { lat: number; lon: number };

/**
 * Los peligros que se dibujan en el mapa: los que tienen un punto que señalar y cuyo anillo no está oculto (igual que los servicios de su franja). Llevan el mismo
 * identificador y el mismo orden que la lista, así la fila y el marcador se corresponden.
 */
export function peligrosParaMapa(peligros: readonly PeligroCercano[], radios: readonly number[], fuentes: Record<string, FuenteDeEntorno>, ocultos: readonly number[]): PeligroParaMapa[] {
  return filasDePeligros(peligros, radios, fuentes).filter((f): f is PeligroParaMapa => f.enMapa && !(f.anilloIndice >= 0 && ocultos.includes(radios[f.anilloIndice])));
}

export interface FilaDePeso {
  grupo: GrupoServicio;
  etiqueta: string;
  peso: number;
  meta: number;
}

/** Los pesos con los que se calculó, por grupo y en el orden del indicador. */
export function filasDePesos(pesos: PesosSemaforo): FilaDePeso[] {
  return GRUPOS_SERVICIO.filter((g) => pesos.grupos[g.id]).map((g) => ({ grupo: g.id, etiqueta: etiquetaDeGrupo(g.id), peso: pesos.grupos[g.id]!.peso, meta: pesos.grupos[g.id]!.meta }));
}

/** El peso de cada anillo: con más anillos que valores vale el último, igual que en el cálculo. */
export function textoDePesoPorAnillo(pesos: PesosSemaforo, radios: readonly number[]): string[] {
  return radios.map((_, i) => `${textoDeAnillo(i, radios)}: peso ${coma(pesos.pesoPorAnillo[Math.min(i, pesos.pesoPorAnillo.length - 1)])}`);
}

// ------------------------------------------------------------------ Anillos editables

export interface AnillosAjustados {
  radios: number[];
  /** Lo que se cambió respecto de lo escrito (se acotó, se quitó, se ignoró), para decírselo a la persona. */
  avisos: string[];
}

/** Lo escrito en los campos de los radios -> anillos válidos, con un aviso por cada cosa que se cambió. Sin ningún radio válido quedan los de por omisión. */
export function ajustarRadios(entrada: readonly (string | number)[]): AnillosAjustados {
  const { minM, maxM, maxAnillos } = LIMITES_ANILLOS;
  const avisos: string[] = [];
  const numeros: number[] = [];
  for (const e of entrada) {
    const t = typeof e === 'string' ? e.trim().replace(',', '.') : e;
    const n = typeof t === 'number' ? t : t === '' ? Number.NaN : Number(t);
    if (radioValido(n)) numeros.push(Math.round(n));
    else avisos.push(`«${String(e).trim().slice(0, 12) || 'vacío'}» no es una distancia en metros y se ignoró.`);
  }
  for (const n of numeros) {
    if (n < minM) avisos.push(`${textoDeRadio(n)} es menos que el mínimo: se ajustó a ${textoDeRadio(minM)}.`);
    else if (n > maxM) avisos.push(`${textoDeRadio(n)} es más que el máximo: se ajustó a ${textoDeRadio(maxM)}.`);
  }
  const acotados = numeros.map((n) => Math.min(maxM, Math.max(minM, n)));
  if (new Set(acotados).size < acotados.length) avisos.push('Se quitaron radios repetidos.');
  if (new Set(acotados).size > maxAnillos) avisos.push(`Solo caben ${maxAnillos} anillos: quedaron los ${maxAnillos} más cercanos.`);
  const radios = normalizarAnillos(numeros);
  if (!numeros.length) avisos.push(`Quedaron los anillos de siempre: ${radios.map(textoDeRadio).join(' y ')}.`);
  return { radios, avisos };
}

/** Metros por grado de latitud (el mismo de dibujo.ts: el que usa el mapa para colocar los rótulos de los anillos). */
const METROS_POR_GRADO_DE_LATITUD = 111_320;

/** La caja `[[sur, oeste], [norte, este]]` que contiene el círculo de ese radio alrededor del punto: lo que el mapa encuadra para que el anillo exterior entre entero. */
export function cajaDeAnillo(centro: { lat: number; lon: number }, radioM: number): [[number, number], [number, number]] {
  const dLat = radioM / METROS_POR_GRADO_DE_LATITUD;
  const dLon = radioM / (METROS_POR_GRADO_DE_LATITUD * Math.cos((centro.lat * Math.PI) / 180));
  return [
    [centro.lat - dLat, centro.lon - dLon],
    [centro.lat + dLat, centro.lon + dLon],
  ];
}

export const mismosRadios = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((r, i) => r === b[i]);

/** Los anillos ocultos que siguen existiendo tras cambiar los radios (se identifican por su radio). */
export const ocultosVigentes = (ocultos: readonly number[], radios: readonly number[]): number[] => ocultos.filter((r) => radios.includes(r));

export const alternarOculto = (ocultos: readonly number[], radio: number): number[] => (ocultos.includes(radio) ? ocultos.filter((r) => r !== radio) : [...ocultos, radio]);

// ------------------------------------------------------------------ Pedidos y sincronía con el asistente

export type FuenteDeEntornoPedida = { tipo: 'punto'; lat: number; lon: number } | { tipo: 'aviso'; id: number };

/** GET /api/entorno para un punto o un aviso, con los radios dados. */
export function urlDeEntorno(fuente: FuenteDeEntornoPedida, radios: readonly number[]): string {
  const donde = fuente.tipo === 'punto' ? `lat=${fuente.lat.toFixed(6)}&lon=${fuente.lon.toFixed(6)}` : `aviso=${fuente.id}`;
  return `/api/entorno?${donde}&radios=${radios.join(',')}`;
}

/** Cambia cuando cambia lo que se pide: sirve para saber si hay que volver a pedir. */
export const clavePedido = (fuente: FuenteDeEntornoPedida, radios: readonly number[]): string => urlDeEntorno(fuente, radios);

/**
 * Los anillos de la respuesta del asistente (`mapa.anillos`). Si la respuesta no los trae o no son válidos (una respuesta anterior a los anillos), quedan los actuales;
 * si son los mismos, se devuelve la misma lista para no volver a pedir ni a dibujar.
 */
export function anillosDeRespuesta(mapa: { anillos?: unknown } | null | undefined, actuales: readonly number[]): number[] {
  const crudos = mapa?.anillos;
  if (!Array.isArray(crudos) || crudos.length === 0 || !crudos.every(radioValido)) return actuales as number[];
  const nuevos = normalizarAnillos(crudos);
  return mismosRadios(nuevos, actuales) ? (actuales as number[]) : nuevos;
}

/**
 * El estado de la conversación que se manda al asistente con los anillos que la persona tiene en pantalla: así lo que cambió con los controles también vale al hablar.
 * Los anillos de siempre no se mandan (el estado sin anillos significa eso).
 */
export function estadoConAnillos(estado: unknown, radios: readonly number[]): unknown {
  const base = typeof estado === 'object' && estado !== null && !Array.isArray(estado) ? { ...(estado as Record<string, unknown>) } : null;
  if (mismosRadios(radios, ANILLOS_POR_OMISION)) {
    if (!base) return undefined;
    delete base.anillos;
    return base;
  }
  return { ...(base ?? {}), anillos: [...radios] };
}

/** Lo que anuncia el lector de pantalla cuando el entorno se actualiza: cuántos servicios hay, el nivel y que es una convención. */
export function anuncioDeEntorno(e: Pick<EntornoDePunto, 'radios' | 'metricas' | 'semaforo'>): string {
  const exterior = e.radios[e.radios.length - 1];
  const total = e.metricas.anillos[e.metricas.anillos.length - 1]?.total ?? 0;
  const g = e.semaforo.global;
  if (total === 0) return `Sin servicios en los datos hasta ${textoDeRadio(exterior)}; el semáforo sale en rojo, que puede deberse a datos no cargados de la zona. Es una convención, no una recomendación.`;
  return `Entorno actualizado: ${total} ${total === 1 ? 'servicio' : 'servicios'} hasta ${textoDeRadio(exterior)}; semáforo ${NIVELES[g.nivel].toLowerCase()}, ${textoDePorcentaje(g.pct)}. Es una convención, no una recomendación.`;
}

// ------------------------------------------------------------------ Comparar avisos

export const MAX_COMPARAR = 3;

export interface AvisoAComparar {
  id: number;
  titulo: string;
}

/** Agrega un aviso a la comparación (hasta tres, en el orden en que se agregan) o lo quita si ya estaba. `lleno` dice que no cupo. */
export function alternarAvisoAComparar(lista: readonly AvisoAComparar[], aviso: AvisoAComparar): { lista: AvisoAComparar[]; lleno: boolean } {
  if (lista.some((a) => a.id === aviso.id)) return { lista: lista.filter((a) => a.id !== aviso.id), lleno: false };
  if (lista.length >= MAX_COMPARAR) return { lista: [...lista], lleno: true };
  return { lista: [...lista, aviso], lleno: false };
}

export interface ColumnaDeComparacion {
  aviso: AvisoAComparar;
  estado: 'cargando' | 'error' | 'listo';
  entorno?: EntornoDePunto;
  error?: string;
}

export interface CeldaDeGrupo {
  nivel: NivelSemaforo;
  pct: number;
  contabiliza: boolean;
  porAnillo: { radioM: number; n: number }[];
}

export interface CuadroDeComparacion {
  radios: number[];
  columnas: { aviso: AvisoAComparar; estado: ColumnaDeComparacion['estado']; error: string | null }[];
  /** El semáforo global de cada aviso (null si su entorno no está). */
  global: ({ nivel: NivelSemaforo; pct: number } | null)[];
  /** Servicios por anillo de cada aviso. */
  totales: ({ porAnillo: { radioM: number; n: number }[] } | null)[];
  /** Puntos que restaron los peligros a cada aviso. */
  penalizaciones: ({ puntos: number; cantidad: number } | null)[];
  filas: { grupo: GrupoServicio; etiqueta: string; celdas: (CeldaDeGrupo | null)[] }[];
}

/**
 * Los entornos de varios avisos lado a lado. Las columnas siguen el orden en que se agregaron y las filas el de los grupos: no se ordena por nivel ni se señala
 * un aviso como «mejor». Una columna que carga o falló deja sus celdas vacías.
 */
export function construirComparacion(columnas: readonly ColumnaDeComparacion[], radios: readonly number[]): CuadroDeComparacion {
  const listos = columnas.map((c) => (c.estado === 'listo' && c.entorno ? c.entorno : null));
  return {
    radios: [...radios],
    columnas: columnas.map((c) => ({ aviso: c.aviso, estado: c.estado, error: c.error ?? null })),
    global: listos.map((e) => (e ? { nivel: e.semaforo.global.nivel, pct: e.semaforo.global.pct } : null)),
    totales: listos.map((e) => (e ? { porAnillo: e.metricas.anillos.map((a) => ({ radioM: a.radioM, n: a.total })) } : null)),
    penalizaciones: listos.map((e) => (e ? { puntos: e.semaforo.global.penalizacionPts, cantidad: e.semaforo.penalizaciones.length } : null)),
    filas: GRUPOS_SERVICIO.map((g) => ({
      grupo: g.id,
      etiqueta: g.etiqueta,
      celdas: listos.map((e) => {
        const p = e?.semaforo.grupos.find((x) => x.grupo === g.id);
        if (!e || !p) return null;
        return { nivel: p.nivel, pct: p.pct, contabiliza: p.contabiliza, porAnillo: e.metricas.anillos.map((a) => ({ radioM: a.radioM, n: a.porGrupo[g.id]?.n ?? 0 })) };
      }),
    })),
  };
}

// ------------------------------------------------------------------ Secciones plegables

export type SeccionDelTablero = 'anillos' | 'grupos' | 'servicios' | 'peligros';

/** La consulta de pantalla estrecha: por debajo de 900 px la ficha ocupa toda la pantalla (desde 900 px vive en el panel de la izquierda). */
export const MEDIA_ESTRECHA = '(max-width: 899px)';

/**
 * Qué secciones del tablero empiezan abiertas. El semáforo (que no se pliega) y los controles de los anillos siempre; en pantalla estrecha, donde el tablero llegaba a medir
 * miles de píxeles, las filas por grupo, los servicios y los peligros empiezan cerrados y dicen cuántos traen en su encabezado.
 */
export function seccionesAbiertasPorOmision(estrecho: boolean): Record<SeccionDelTablero, boolean> {
  return { anillos: true, grupos: !estrecho, servicios: !estrecho, peligros: !estrecho };
}

/** «ninguno», «1 peligro», «463 servicios»: la cantidad que lleva el encabezado de una sección. */
export const textoDeConteo = (n: number, singular: string, plural: string, cero = 'ninguno'): string => (n === 0 ? cero : `${n} ${n === 1 ? singular : plural}`);

/** Los radios de los anillos como se dicen en voz alta («1 km y 1,5 km») y, si hay, cuántos están ocultos en el mapa. */
export function resumenDeAnillos(radios: readonly number[], ocultos: readonly number[]): string {
  const textos = radios.map(textoDeRadio);
  const lista = textos.length > 1 ? `${textos.slice(0, -1).join(', ')} y ${textos[textos.length - 1]}` : (textos[0] ?? '');
  const n = radios.filter((r) => ocultos.includes(r)).length;
  return n > 0 ? `${lista}, ${n} ${n === 1 ? 'oculto' : 'ocultos'}` : lista;
}
