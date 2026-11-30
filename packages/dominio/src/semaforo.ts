/**
 * semaforo.ts — Indicador por anillos «tipo semáforo» (ADR 0009). Reglas puras: sin red ni base de datos.
 *
 *   validarPesos       valida a mano unos pesos (de un archivo, de una variable de entorno) y devuelve una copia; lanza un error que dice qué campo está mal
 *   combinarPesos      pesos de base + un cambio parcial -> pesos válidos (los que lee SEMAFORO_PESOS)
 *   pesosDesdeTexto    lo mismo, desde el texto JSON de una variable de entorno
 *   puntuarGrupo       porcentaje, nivel y explicación de un grupo de servicio
 *   semaforo           todos los grupos, el global y las penalizaciones por peligros; siempre con los pesos usados
 *
 * Cómo se calcula (todo configurable en semaforo-pesos.json; nada de esto está fijo en el código):
 *   equivalentes de un grupo = Σ (peso del anillo × servicios de ESA franja)   ← lo cercano pesa más
 *   porcentaje del grupo     = mín(100, 100 × equivalentes / meta)             ← la meta satura: 600 restaurantes no tapan a un hospital
 *   nivel                    = verde si pct >= umbral verde; ámbar si pct >= umbral ámbar; si no, rojo
 *   global                   = promedio de los porcentajes de grupo ponderado por el peso de cada grupo (solo peso > 0) − penalizaciones, mínimo 0
 *   penalización por clase   = puntos del anillo donde cae el peor peligro de la clase (× multiplicador de su nivel); la suma tiene un tope
 *
 * Es una CONVENCIÓN del proyecto, no una norma, y nunca una recomendación. Cero servicios es siempre rojo. Los porcentajes se redondean a un decimal y el
 * nivel sale del porcentaje ya redondeado, el mismo número que ve la persona.
 */
import { asignarAnillo, type MetricasAnillos, type PeligroCercano } from './anillos.ts';
import { GRUPOS_SERVICIO, etiquetaDeGrupo, type GrupoServicio } from './categorias-servicio.ts';
import pesosJson from './semaforo-pesos.json' with { type: 'json' };

export type NivelSemaforo = 'verde' | 'ambar' | 'rojo';

export interface PesosGrupo {
  /** Cuánto pesa el grupo en el global. 0: se muestra, pero no cuenta. */
  peso: number;
  /** Cantidad de servicios cercanos (equivalentes) que llena el grupo al 100 %. */
  meta: number;
}

export interface PenalizacionClase {
  /** Puntos que resta un peligro de la clase según el anillo donde cae (índice 0 = el más cercano). Si hay más anillos que valores, vale el último. */
  porAnillo: number[];
  /** Multiplicador según el nivel del peligro (`alto`, `moderado`, `bajo`). Un nivel que no está, o sin nivel, multiplica por 1. */
  porNivel?: Record<string, number>;
}

export interface PesosSemaforo {
  /** Dice que son una convención del proyecto. Obligatoria: el semáforo nunca se muestra como oficial. */
  nota: string;
  /** Peso de cada anillo, del interior al exterior; no crece hacia afuera. Si hay más anillos que valores, vale el último. */
  pesoPorAnillo: number[];
  grupos: Partial<Record<GrupoServicio, PesosGrupo>>;
  penalizaciones: { maxima: number; porClase: Record<string, PenalizacionClase> };
  /** Porcentaje desde el cual un nivel sube: 0 < ambar < verde <= 100. */
  umbrales: { verde: number; ambar: number };
}

// ------------------------------------------------------------------ Validación

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const esNumero = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const IDS_GRUPO = new Set<string>(GRUPOS_SERVICIO.map((g) => g.id));
const CLAVES_PROHIBIDAS = new Set(['__proto__', 'constructor', 'prototype']);

function falla(ruta: string, problema: string): never {
  throw new Error(`Pesos del semáforo no válidos: ${ruta}: ${problema}.`);
}

function soloClaves(ruta: string, o: Record<string, unknown>, permitidas: readonly string[]): void {
  for (const k of Object.keys(o)) if (!permitidas.includes(k)) falla(ruta ? `${ruta}.${k}` : k, `clave desconocida (se esperaba una de: ${permitidas.join(', ')})`);
}

function numeroEn(ruta: string, v: unknown, condicion: (n: number) => boolean, esperado: string): number {
  if (!esNumero(v) || !condicion(v)) return falla(ruta, `se esperaba ${esperado}, llegó ${JSON.stringify(v) ?? 'nada'}`);
  return v;
}

/** Valida a mano unos pesos y devuelve una copia profunda ya normalizada. Lanza un Error que nombra el campo y lo que falla. */
export function validarPesos(x: unknown): PesosSemaforo {
  if (!esObjeto(x)) return falla('(raíz)', 'se esperaba un objeto');
  soloClaves('', x, ['nota', 'pesoPorAnillo', 'grupos', 'penalizaciones', 'umbrales']);

  if (typeof x.nota !== 'string' || x.nota.trim() === '') falla('nota', 'se esperaba un texto que diga que son una convención del proyecto');

  const anillos = x.pesoPorAnillo;
  if (!Array.isArray(anillos) || anillos.length === 0) falla('pesoPorAnillo', 'se esperaba una lista no vacía de números mayores que 0');
  const pesoPorAnillo = (anillos as unknown[]).map((v, i) => numeroEn(`pesoPorAnillo[${i}]`, v, (n) => n > 0, 'un número mayor que 0'));
  pesoPorAnillo.forEach((v, i) => {
    if (i > 0 && v > pesoPorAnillo[i - 1]) falla(`pesoPorAnillo[${i}]`, 'un anillo exterior no puede pesar más que el interior (lo cercano pesa más)');
  });

  if (!esObjeto(x.grupos)) return falla('grupos', 'se esperaba un objeto con un grupo por clave');
  const grupos: Partial<Record<GrupoServicio, PesosGrupo>> = {};
  for (const [id, g] of Object.entries(x.grupos)) {
    if (!IDS_GRUPO.has(id)) falla(`grupos.${id}`, `grupo desconocido (los conocidos son: ${[...IDS_GRUPO].join(', ')})`);
    if (!esObjeto(g)) falla(`grupos.${id}`, 'se esperaba un objeto { peso, meta }');
    const og = g as Record<string, unknown>;
    soloClaves(`grupos.${id}`, og, ['peso', 'meta']);
    grupos[id as GrupoServicio] = { peso: numeroEn(`grupos.${id}.peso`, og.peso, (n) => n >= 0, 'un número mayor o igual que 0'), meta: numeroEn(`grupos.${id}.meta`, og.meta, (n) => n > 0, 'un número mayor que 0') };
  }
  if (!Object.values(grupos).some((g) => g!.peso > 0)) falla('grupos', 'al menos un grupo debe tener peso mayor que 0');

  if (!esObjeto(x.penalizaciones)) return falla('penalizaciones', 'se esperaba un objeto { maxima, porClase }');
  const pen = x.penalizaciones;
  soloClaves('penalizaciones', pen, ['maxima', 'porClase']);
  const maxima = numeroEn('penalizaciones.maxima', pen.maxima, (n) => n >= 0, 'un número mayor o igual que 0');
  if (!esObjeto(pen.porClase)) return falla('penalizaciones.porClase', 'se esperaba un objeto con una clase de peligro por clave');
  const porClase: Record<string, PenalizacionClase> = {};
  for (const [clase, c] of Object.entries(pen.porClase)) {
    const ruta = `penalizaciones.porClase.${clase}`;
    if (!esObjeto(c)) falla(ruta, 'se esperaba un objeto { porAnillo, porNivel? }');
    const oc = c as Record<string, unknown>;
    soloClaves(ruta, oc, ['porAnillo', 'porNivel']);
    if (!Array.isArray(oc.porAnillo) || oc.porAnillo.length === 0) falla(`${ruta}.porAnillo`, 'se esperaba una lista no vacía de números mayores o iguales que 0');
    const entrada: PenalizacionClase = { porAnillo: (oc.porAnillo as unknown[]).map((v, i) => numeroEn(`${ruta}.porAnillo[${i}]`, v, (n) => n >= 0, 'un número mayor o igual que 0')) };
    if (oc.porNivel !== undefined) {
      if (!esObjeto(oc.porNivel)) falla(`${ruta}.porNivel`, 'se esperaba un objeto { nivel: multiplicador }');
      entrada.porNivel = {};
      for (const [nivel, mult] of Object.entries(oc.porNivel as Record<string, unknown>)) entrada.porNivel[nivel] = numeroEn(`${ruta}.porNivel.${nivel}`, mult, (n) => n >= 0, 'un número mayor o igual que 0');
    }
    porClase[clase] = entrada;
  }

  if (!esObjeto(x.umbrales)) return falla('umbrales', 'se esperaba un objeto { verde, ambar }');
  soloClaves('umbrales', x.umbrales, ['verde', 'ambar']);
  const verde = numeroEn('umbrales.verde', x.umbrales.verde, (n) => n <= 100, 'un número que no pase de 100');
  const ambar = numeroEn('umbrales.ambar', x.umbrales.ambar, (n) => n > 0 && n < verde, `un número mayor que 0 y menor que el verde (${verde})`);

  return { nota: x.nota.trim(), pesoPorAnillo, grupos, penalizaciones: { maxima, porClase }, umbrales: { verde, ambar } };
}

/** Los pesos de convención del proyecto (semaforo-pesos.json), validados. */
export const pesosPorOmision: PesosSemaforo = validarPesos(pesosJson);

// ------------------------------------------------------------------ Combinar

const clonar = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function sinClavesProhibidas(ruta: string, o: Record<string, unknown>): void {
  for (const k of Object.keys(o)) if (CLAVES_PROHIBIDAS.has(k)) falla(ruta ? `${ruta}.${k}` : k, 'clave no permitida');
}

/** Combina los campos de `cambio` sobre `destino`; si `cambio` no es un objeto lo deja tal cual para que la validación lo rechace. */
function mezclar(ruta: string, destino: unknown, cambio: unknown): unknown {
  if (!esObjeto(cambio)) return cambio;
  sinClavesProhibidas(ruta, cambio);
  return { ...(esObjeto(destino) ? destino : {}), ...cambio };
}

/**
 * Pesos de base + un cambio parcial = pesos válidos. Lo escalar reemplaza; `pesoPorAnillo` se reemplaza completo; `grupos`, `umbrales` y las
 * clases de peligro se combinan campo a campo (cambiar solo el `peso` de un grupo conserva su `meta`). No modifica la base. Lanza si el resultado no es válido.
 */
export function combinarPesos(base: PesosSemaforo, parcial: unknown): PesosSemaforo {
  if (parcial === undefined || parcial === null) return validarPesos(clonar(base));
  if (!esObjeto(parcial)) return falla('(raíz)', 'se esperaba un objeto con los pesos que cambian');
  sinClavesProhibidas('', parcial);
  const r = clonar(base) as unknown as Record<string, unknown>;
  for (const [clave, valor] of Object.entries(parcial)) {
    if (clave === 'grupos' && esObjeto(valor)) {
      sinClavesProhibidas('grupos', valor);
      const grupos = { ...(r.grupos as Record<string, unknown>) };
      for (const [id, g] of Object.entries(valor)) grupos[id] = mezclar(`grupos.${id}`, grupos[id], g);
      r.grupos = grupos;
    } else if (clave === 'umbrales') {
      r.umbrales = mezclar('umbrales', r.umbrales, valor);
    } else if (clave === 'penalizaciones' && esObjeto(valor)) {
      sinClavesProhibidas('penalizaciones', valor);
      const actual = r.penalizaciones as { maxima: number; porClase: Record<string, unknown> };
      const porClase = { ...actual.porClase };
      if (esObjeto(valor.porClase)) {
        sinClavesProhibidas('penalizaciones.porClase', valor.porClase);
        for (const [clase, c] of Object.entries(valor.porClase)) {
          const ruta = `penalizaciones.porClase.${clase}`;
          const previa = porClase[clase];
          const mezcla = mezclar(ruta, previa, c);
          if (esObjeto(mezcla) && esObjeto(c) && esObjeto(c.porNivel)) mezcla.porNivel = mezclar(`${ruta}.porNivel`, esObjeto(previa) ? previa.porNivel : undefined, c.porNivel);
          porClase[clase] = mezcla;
        }
      }
      r.penalizaciones = { ...actual, ...(valor.maxima !== undefined ? { maxima: valor.maxima } : {}), porClase };
    } else {
      r[clave] = valor;
    }
  }
  return validarPesos(r);
}

/**
 * Pesos desde el texto de una variable de entorno (`SEMAFORO_PESOS`): vacío o ausente = los de por omisión; si no, un JSON parcial que se combina
 * sobre `base`. Un JSON roto o unos pesos inválidos lanzan un error que nombra la variable y el campo.
 */
export function pesosDesdeTexto(texto: string | undefined | null, base: PesosSemaforo = pesosPorOmision): PesosSemaforo {
  if (texto === undefined || texto === null || texto.trim() === '') return combinarPesos(base, undefined);
  let parcial: unknown;
  try {
    parcial = JSON.parse(texto);
  } catch (e) {
    throw new Error(`SEMAFORO_PESOS no es un JSON válido: ${(e as Error).message}`);
  }
  try {
    return combinarPesos(base, parcial);
  } catch (e) {
    throw new Error(`SEMAFORO_PESOS: ${(e as Error).message}`);
  }
}

// ------------------------------------------------------------------ Puntuación

export interface GrupoPuntuado {
  grupo: GrupoServicio;
  etiqueta: string;
  peso: number;
  meta: number;
  /** Σ (peso del anillo × servicios de la franja), con dos decimales. */
  equivalentes: number;
  /** 0 a 100, un decimal. */
  pct: number;
  nivel: NivelSemaforo;
  /** ¿Cuenta en el global? (peso > 0) */
  contabiliza: boolean;
  /** Servicios de cada franja y el peso del anillo que se les aplicó. */
  porAnillo: { radioM: number; n: number; pesoAnillo: number }[];
  explicacion: string[];
}

export interface Penalizacion {
  clase: string;
  /** Nivel del peligro que más resta de esa clase. */
  nivel: string | null;
  nombre: string | null;
  /** Índice del anillo donde cae ese peligro. */
  anillo: number;
  radioM: number;
  /** Cuántos peligros de la clase caen dentro de los anillos (solo el peor resta). */
  cantidad: number;
  puntos: number;
  explicacion: string;
}

export interface ResultadoSemaforo {
  grupos: GrupoPuntuado[];
  global: {
    pct: number;
    nivel: NivelSemaforo;
    /** Promedio ponderado de los grupos, antes de restar peligros. */
    bruto: number;
    /** Puntos que restaron los peligros, con el tope aplicado. */
    penalizacionPts: number;
    explicacion: string[];
  };
  penalizaciones: Penalizacion[];
  radios: number[];
  /** Los pesos con los que se calculó, para mostrarlos junto al resultado. */
  pesos: PesosSemaforo;
}

const redondear = (x: number, decimales: number): number => {
  const f = 10 ** decimales;
  return Math.round(x * f) / f;
};
const texto = (x: number): string => String(redondear(x, 2)).replace('.', ',');
const pesoDeAnillo = (i: number, pesos: PesosSemaforo): number => pesos.pesoPorAnillo[Math.min(i, pesos.pesoPorAnillo.length - 1)];
const nivelDe = (pct: number, u: PesosSemaforo['umbrales']): NivelSemaforo => (pct >= u.verde ? 'verde' : pct >= u.ambar ? 'ambar' : 'rojo');

/** Porcentaje, nivel y explicación de un grupo de servicio. Lanza si los pesos no tienen ese grupo. */
export function puntuarGrupo(metricas: MetricasAnillos, grupo: GrupoServicio, pesos: PesosSemaforo): GrupoPuntuado {
  const cfg = pesos.grupos[grupo];
  if (!cfg) throw new Error(`Los pesos del semáforo no tienen el grupo «${grupo}».`);
  const etiqueta = etiquetaDeGrupo(grupo);
  const porAnillo = metricas.anillos.map((a, i) => ({ radioM: a.radioM, n: a.banda.porGrupo[grupo], pesoAnillo: pesoDeAnillo(i, pesos) }));
  const equivalentes = porAnillo.reduce((t, a) => t + a.n * a.pesoAnillo, 0);
  const pct = redondear(Math.min(100, (100 * equivalentes) / cfg.meta), 1);
  const nivel = nivelDe(pct, pesos.umbrales);

  const explicacion: string[] = [];
  const exterior = metricas.radios[metricas.radios.length - 1];
  if (porAnillo.every((a) => a.n === 0)) {
    explicacion.push(`No hay ningún servicio de ${etiqueta.toLowerCase()} dentro de ${exterior} m.`);
  } else {
    porAnillo.forEach((a, i) => {
      if (a.n === 0) return;
      const donde = i === 0 ? `el anillo de ${a.radioM} m` : `la franja de ${metricas.radios[i - 1]} a ${a.radioM} m`;
      explicacion.push(`${a.n} en ${donde}, con peso ${texto(a.pesoAnillo)}: ${texto(a.n * a.pesoAnillo)} equivalentes.`);
    });
  }
  explicacion.push(`La meta es ${texto(cfg.meta)} equivalentes; con ${texto(equivalentes)} el grupo llega a ${texto(pct)} % (${nivel}).`);
  return { grupo, etiqueta, peso: cfg.peso, meta: cfg.meta, equivalentes: redondear(equivalentes, 2), pct, nivel, contabiliza: cfg.peso > 0, porAnillo, explicacion };
}

function penalizar(peligros: readonly PeligroCercano[], radios: readonly number[], pesos: PesosSemaforo): Penalizacion[] {
  const peores = new Map<string, Penalizacion>();
  const cuentas = new Map<string, number>();
  for (const p of peligros) {
    const regla = pesos.penalizaciones.porClase[p.clase];
    if (!regla) continue;
    const anillo = asignarAnillo(p.distanciaM, radios);
    if (anillo < 0) continue;
    cuentas.set(p.clase, (cuentas.get(p.clase) ?? 0) + 1);
    const base = regla.porAnillo[Math.min(anillo, regla.porAnillo.length - 1)];
    const multiplicador = regla.porNivel && p.nivel !== null ? (regla.porNivel[p.nivel.toLowerCase()] ?? 1) : 1;
    const puntos = redondear(base * multiplicador, 2);
    const previo = peores.get(p.clase);
    if (!previo || puntos > previo.puntos || (puntos === previo.puntos && anillo < previo.anillo)) {
      const nivel = p.nivel ? ` de nivel ${p.nivel}` : '';
      peores.set(p.clase, { clase: p.clase, nivel: p.nivel, nombre: p.nombre, anillo, radioM: radios[anillo], cantidad: 0, puntos, explicacion: `Peligro ${p.clase}${nivel} dentro de ${radios[anillo]} m: resta ${texto(puntos)} puntos.` });
    }
  }
  return [...peores.values()].map((x) => ({ ...x, cantidad: cuentas.get(x.clase) ?? 0 }));
}

/**
 * El indicador completo: un puntaje por cada grupo con pesos, el global (promedio ponderado menos peligros) y las penalizaciones. El resultado
 * siempre trae los `pesos` usados y los radios, para mostrarlos al lado. Con cero servicios todo es rojo.
 */
export function semaforo(metricas: MetricasAnillos, peligros: readonly PeligroCercano[], pesos: PesosSemaforo = pesosPorOmision): ResultadoSemaforo {
  const grupos = GRUPOS_SERVICIO.filter((g) => pesos.grupos[g.id]).map((g) => puntuarGrupo(metricas, g.id, pesos));
  const contabilizados = grupos.filter((g) => g.contabiliza);
  const sumaPesos = contabilizados.reduce((t, g) => t + g.peso, 0);
  const bruto = sumaPesos > 0 ? contabilizados.reduce((t, g) => t + g.peso * g.pct, 0) / sumaPesos : 0;

  const penalizaciones = penalizar(peligros, metricas.radios, pesos);
  const sinTope = penalizaciones.reduce((t, p) => t + p.puntos, 0);
  const penalizacionPts = redondear(Math.min(pesos.penalizaciones.maxima, sinTope), 2);
  const pct = redondear(Math.max(0, bruto - penalizacionPts), 1);
  const nivel = nivelDe(pct, pesos.umbrales);

  const explicacion = [
    pesos.nota,
    `Promedio ponderado de ${contabilizados.length} grupos: ${texto(bruto)} %.`,
    penalizaciones.length ? `Peligros: restan ${texto(penalizacionPts)} puntos${penalizacionPts < sinTope ? ` (tope de ${texto(pesos.penalizaciones.maxima)})` : ''}.` : 'Ningún peligro registrado dentro de los anillos resta puntos.',
    `Resultado: ${texto(pct)} % (${nivel}).`,
  ];
  return { grupos, global: { pct, nivel, bruto: redondear(bruto, 1), penalizacionPts, explicacion }, penalizaciones, radios: [...metricas.radios], pesos: clonar(pesos) };
}
