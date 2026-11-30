/**
 * consulta.ts — Qué pidió la persona, como estructura (sin red ni base de datos).
 *
 * `interpretar` es el intérprete de reglas: entiende frases en español con patrones explícitos. Sirve sin modelo de lenguaje (modo «reglas»),
 * es la línea base de la evaluación (tarea 6.6) y valida lo que proponga un modelo. `loQueFalta` decide la única pregunta de aclaración (6.3).
 */
import type { Operacion } from '@geoverificador/dominio/avisos';
import { normalizarAnillos } from '@geoverificador/dominio/anillos';
import { normalizar } from '@geoverificador/dominio/texto';
import type { CriterioPedido, IdCriterio } from './criterios.ts';
import { distancia } from './difuso.ts';

export type Intencion = 'buscar_avisos' | 'buscar_zonas' | 'comparar' | 'verificar_punto' | 'fuente' | 'saludo' | 'otra';
export type Moneda = 'PEN' | 'USD';
export type { Operacion };

export interface Consulta {
  intencion: Intencion;
  tipo: 'departamento' | 'casa' | 'cuarto' | 'terreno' | 'local' | 'oficina' | null;
  /**
   * Venta o alquiler. null: la persona no lo dijo y se busca venta (un alquiler se paga por mes: su precio no se compara con el de una venta).
   * El tope de precio es de esta operación: al cambiar de operación se quita.
   */
  operacion: Operacion | null;
  precioMax: number | null;
  moneda: Moneda | null;
  distrito: string | null;
  dormitoriosMin: number | null;
  areaMinM2: number | null;
  criterios: CriterioPedido[];
  /** Lugar de trabajo o destino del viaje, tal como lo dijo la persona; null si pidió «cerca de mi trabajo» sin decir dónde. */
  trabajoLugar: string | null;
  sinTrasbordo: boolean;
  /** Otro lugar con nombre del que quiere estar cerca («cerca de la plaza de Yanahuara»). */
  lugarCerca: string | null;
  /** Lo que pidió y no está en los datos (piso, ascensor…): se dice, no se inventa. */
  noDisponible: string[];
  /** Para `fuente`: de qué dato pregunta. Para `comparar`: los avisos nombrados. */
  tema: string | null;
  avisos: number[];
  /** La persona dijo que le da igual el tipo de inmueble («cualquiera»): se busca de todos los tipos. */
  tipoCualquiera: boolean;
  /** Para `comparar`: los lugares de la lista de la última respuesta que nombró («el 1 y el 2»), empezando en 1. */
  posiciones: number[];
}

export const CONSULTA_VACIA: Consulta = {
  intencion: 'otra', tipo: null, operacion: null, precioMax: null, moneda: null, distrito: null, dormitoriosMin: null, areaMinM2: null, criterios: [], trabajoLugar: null, sinTrasbordo: false, lugarCerca: null, noDisponible: [], tema: null, avisos: [], tipoCualquiera: false, posiciones: [],
};

const NUMEROS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30 };
const numero = (t: string): number | null => (t in NUMEROS ? NUMEROS[t] : /^\d+([.,p]\d+)?$/.test(t) ? Number(t.replace(/[,p]/, '.')) : null);

/**
 * Normaliza una frase cuidando las cifras: «450,000» y «450 000» quedan «450000»; «1.5» queda «1p5» (la «p» es el punto decimal, que la
 * normalización general borraría).
 */
export function normalizarFrase(crudo: string): string {
  return normalizar(crudo.replace(/(\d{1,3})((?:[.,  ]\d{3})+)(?!\d)/g, (_, a: string, b: string) => a + b.replace(/\D/g, '')).replace(/(\d+)[.,](\d{1,2})(?!\d)/g, '$1p$2'));
}
/** Velocidad a pie de CONFIG.viaje.tiempo (MUTCD, 1,07 m/s): convierte «10 minutos a pie» en metros. */
const METROS_POR_MINUTO_A_PIE = 1.07 * 60;
const METROS_POR_CUADRA = 100;

export const TIPOS: [RegExp, Consulta['tipo'], string | null][] = [
  [/\b(departamentos?|apartamentos?|depas?|dptos?|deptos?|flat|duplex|minidepartamento|mini departamento|monoambiente)\b/, 'departamento', null],
  [/\b(casas?|chalet)\b/, 'casa', null],
  [/\b(terrenos?|lotes?)\b/, 'terreno', null],
  [/\b(local(es)? comercial(es)?|locales?|tienda)\b/, 'local', null],
  [/\b(oficinas?)\b/, 'oficina', null],
  // El cuarto va al final: «una casa con un cuarto de servicio» es una casa. «3 habitaciones» o «2 cuartos» son dormitorios (los quita interpretar antes de buscar el tipo).
  [/\b(cuartos?|habitacion(es)?)\b(?! (dormitorios|de bano|de servicio|de lavanderia))/, 'cuarto', null],
];

/** Cantidad + dormitorios («3 habitaciones», «2 cuartos», «un dormitorio»): cuenta de dormitorios, no el tipo cuarto. En singular, «un cuarto» sí es el tipo. */
const CANTIDAD_DE_DORMITORIOS = /\b(\d+|un|una|dos|tres|cuatro|cinco|seis) (dormitorios?|habitaciones|cuartos|dorm)\b/g;

const PATRON_ALQUILER = /\b(alquil\w*|arriend\w*|arrend\w*|rentar|renta|rent)\b/;
const PATRON_VENTA = /\b(venta|vender|vendo|vende|comprar|compra|adquirir)\b/;

/** Venta o alquiler dicho en una frase ya normalizada; null si no lo dice o si dice las dos cosas. */
export function leerOperacion(t: string): Operacion | null {
  const alquiler = PATRON_ALQUILER.test(t);
  const venta = PATRON_VENTA.test(t);
  return alquiler === venta ? null : alquiler ? 'alquiler' : 'venta';
}

/** El monto más chico que se toma por un tope de precio: 5 000 en una venta (para no tomar «200 m2»); 100 en un alquiler, que se paga por mes. */
export const precioMinimo = (operacion: Operacion | null): number => (operacion === 'alquiler' ? 100 : 5000);

export const CRITERIOS_TEXTO: [RegExp, IdCriterio][] = [
  [/\b(mall|malls|centros? comercial(es)?|shopping)\b/, 'mall'],
  [/\b(universidad(es)?|la u\b|facultad)/, 'universidad'],
  [/\b(colegios?|escuelas?|inicial|primaria|secundaria|jardin|nido)\b/, 'colegio'],
  [/\b(hospital(es)?|clinicas?|centros? de salud|postas?|salud|medico)\b/, 'salud'],
  [/\b(paraderos?|transporte publico)\b/, 'paradero'],
  [/\b(mercados?|supermercados?|abastos)\b/, 'mercado'],
  [/\b(agua|saneamiento)\b/, 'agua'],
  [/\b(luz|electricidad|alumbrado|energia electrica)\b(?! verde)/, 'luz'],
  [/\b(desague|alcantarillado)\b/, 'desague'],
  [/\b(concesion electrica|concesion de distribucion)\b/, 'concesion_electrica'],
  [/\b(quebradas?|torrenteras?|rios?|cauces?|huaicos?)\b/, 'lejos_de_cauce'],
  [/\b(volcan(ico|ica)?|misti|lahares?)\b/, 'sin_peligro_volcanico_alto'],
  [/\b(zonificacion|zona).{0,25}\bcomerci(o|al)\b|\bpermita comercio\b|\buso comercial\b/, 'zona_comercio'],
];

/** Monto en una frase ya normalizada con normalizarFrase: «medio millon», «450 mil», «1.5 millones», «s 450 000», «120000». */
export function leerMonto(t: string): number | null {
  if (/\bmedio millon\b/.test(t)) return 500_000;
  if (/\bun millon y medio\b/.test(t)) return 1_500_000;
  let m = /\b(\d+(?:p\d+)?|un|dos|tres|cuatro|cinco) millon(es)?\b/.exec(t);
  if (m) return Math.round((numero(m[1]) ?? 0) * 1_000_000);
  m = /\b(\d+(?:p\d+)?) ?(mil|k)\b/.exec(t);
  if (m) return Math.round((numero(m[1]) ?? 0) * 1000);
  m = /\b(\d{4,})\b/.exec(t);
  return m ? Number(m[1]) : null;
}

export function leerMoneda(crudo: string): Moneda | null {
  const t = crudo.toLowerCase();
  if (/us\$|u\$s|\busd\b|d[oó]lar(es)?|\$\s?\d/.test(t) && !/s\/\s?\d/.test(t)) return 'USD';
  if (/s\/|\bsoles?\b|\bpen\b/.test(t)) return 'PEN';
  return null;
}

/** Distancia en metros dicha en un fragmento: «a menos de 800 m», «a 2 km», «a 5 cuadras», «a 10 minutos a pie». */
export function leerDistancia(t: string): number | null {
  let m = /\b(\d+(?:p\d+)?|un|una|dos|tres|cuatro|cinco|diez|quince|veinte) ?(km|kilometros?|m|metros?|cuadras?)\b(?! ?(2|cuadrados))/.exec(t);
  if (m) {
    const n = numero(m[1]) ?? 0;
    return Math.round(/^k/.test(m[2]) ? n * 1000 : /^cuadra/.test(m[2]) ? n * METROS_POR_CUADRA : n);
  }
  m = /\b(\d+|cinco|diez|quince|veinte|treinta) ?(min|minutos?) (a pie|caminando|andando)\b/.exec(t);
  return m ? Math.round((numero(m[1]) ?? 0) * METROS_POR_MINUTO_A_PIE) : null;
}

// ------------------------------------------------------------------ Anillos de servicio (ADR 0009)

const NUM_ANILLO = '(?:\\d+(?:p\\d+)?|un|una|dos|tres|cuatro|cinco|diez)';
const UNIDAD_ANILLO = '(?:km|kilometros?|metros?|m)';
/** Un número con su unidad (opcional: «1 y 2 km» comparten la unidad), sin tomar «200 m2» ni «80 metros cuadrados». */
const ITEM_ANILLO = `${NUM_ANILLO}(?: ?${UNIDAD_ANILLO}\\b(?! ?(?:2|cuadrados)))?`;
/** «1 km», «1 y 2 km», «500 m, 1 km y 2 km», «1 km y a 2 km»: el primero puede ser una palabra; los demás, solo cifras o palabras con unidad. */
const CADENA_ANILLO = new RegExp(`\\b${ITEM_ANILLO}(?:(?: (?:y|e|con|luego))?(?: a)? ${ITEM_ANILLO})*`, 'g');
const PARTES_ANILLO = new RegExp(`(${NUM_ANILLO})(?: ?(${UNIDAD_ANILLO})\\b(?! ?(?:2|cuadrados)))?`, 'g');

/** Distancias en metros de un texto ya normalizado con normalizarFrase, en el orden en que se dicen. Un número sin unidad toma la del siguiente de su serie («1 y 2 km»); si no hay, se descarta. */
function leerDistancias(t: string): number[] {
  const metros: number[] = [];
  for (const cadena of t.match(CADENA_ANILLO) ?? []) {
    const partes = [...cadena.matchAll(PARTES_ANILLO)].map((p) => ({ n: numero(p[1]) ?? 0, unidad: p[2] ?? null }));
    let unidad: string | null = null;
    for (let i = partes.length - 1; i >= 0; i--) {
      unidad = partes[i].unidad ?? unidad;
      if (!unidad || partes[i].n <= 0) continue;
      metros.unshift(Math.round(/^k/.test(unidad) ? partes[i].n * 1000 : partes[i].n));
    }
  }
  return metros;
}

const ANILLO_FUERTE = /\b(anillos?|circulos?|aros?)\b/;
const RADIO = /\bradios?\b/;
const ANILLO_PIDE = /^(?:(?:y|ahora|mejor|por favor|entonces) )*(?:muestrame|mostrame|muestra|ensename|veamos|dame|mira|calcula|calculame|analiza|revisa|cambia|cambialo|pon|ponme|quiero ver|quisiera ver|ver)\b/;
const ANILLO_SOLO = /^(?:(?:y|ahora|mejor|por favor|entonces) )*(?:solo|solamente|unicamente|nada mas)\b/;
const ANILLO_OMISION = /\b(por defecto|por omision|de fabrica|estandar|normal(?:es)?|habituales?|originales?|de siempre)\b/;
const ANILLO_VUELVE = /\b(?:vuelve|volver|vuelva|regresa|regresar|restablece|restablecer|restaura|restaurar|resetea|resetear|deja|dejar|pon|poner)(?: (?:a|en|de))?(?: (?:los|las|el|la|lo))? (?:normal|normales|habitual|habituales|por defecto|por omision|de siempre|estandar|original|originales)\b/;

/** Lo que la persona pidió de los anillos: los radios ya normalizados (o `omision`) y los metros tal como los dijo. */
export interface PedidoDeAnillos {
  radios: number[] | 'omision';
  /** Metros tal como se dijeron, antes de acotarlos: sirve para avisar que se ajustó a los límites. */
  pedidos: number[];
}

/**
 * «muéstrame a 2 km», «solo 500 m», «anillos de 1 y 2 km», «vuelve a lo normal»: el pedido de cambiar los anillos de servicio, o null si el mensaje es otra cosa.
 * Una distancia suelta dentro de una búsqueda («cerca de un colegio a 800 m») no es un pedido de anillos: hace falta decir «anillos», empezar por «muéstrame…»
 * o por «solo…», y no pedir a la vez un tipo de inmueble ni algo que medir.
 */
export function leerPedidoDeAnillos(crudo: string): PedidoDeAnillos | null {
  const t = normalizarFrase(crudo);
  if (!t) return null;
  const nombraAnillos = ANILLO_FUERTE.test(t) || RADIO.test(t);
  if ((nombraAnillos && ANILLO_OMISION.test(t)) || ANILLO_VUELVE.test(t)) return { radios: 'omision', pedidos: [] };

  const pedidos = leerDistancias(t);
  if (pedidos.length === 0) return null;
  const otraCosa = TIPOS.some(([patron]) => patron.test(t)) || CRITERIOS_TEXTO.some(([patron]) => patron.test(t)) || /\b(mil|millon(?:es)?|soles|dolares|dormitorios?)\b/.test(t);
  const pide = ANILLO_FUERTE.test(t) || (!otraCosa && (RADIO.test(t) || ANILLO_PIDE.test(t) || (ANILLO_SOLO.test(t) && t.split(' ').length <= 8)));
  if (!pide) return null;
  return { radios: normalizarAnillos(pedidos), pedidos };
}

/** Los anillos que se piden en un mensaje: los radios en metros, `omision` para volver a los de por omisión, o null si no se piden. */
export function leerAnillos(crudo: string): number[] | 'omision' | null {
  return leerPedidoDeAnillos(crudo)?.radios ?? null;
}

const limpiarLugar = (s: string): string =>
  s
    .replace(/^(el|la|los|las|al|del|de)\s+/i, '')
    .replace(/[\s,.;:!?¿¡]+$/g, '')
    .trim();

/** «trabajo en el Parque Industrial», «llegar a la UNSA», «combi directa al centro». Devuelve el lugar tal como se escribió, o null. */
export function leerLugarDeTrabajo(crudo: string): string | null {
  const patrones = [
    /\b(?:mi\s+)?trabaj[oa]\s+(?:queda|est[aá]|es)\s+(?:en|por|cerca\s+de)\s+(?:el\s+|la\s+|los\s+|las\s+)?([^,.;?!]+)/i,
    /\btrabajo\s+(?:en|por)\s+(?:el\s+|la\s+|los\s+|las\s+)?([^,.;?!]+)/i,
    /\b(?:llegar|ir|viajar|moverme)\s+(?:r[aá]pido\s+)?(?:a|al|hasta)\s+(?:el\s+|la\s+|los\s+|las\s+)?([^,.;?!]+)/i,
    /\b(?:combi|bus|ruta|transporte)\s+(?:directa?\s+)?(?:a|al|hasta|hacia)\s+(?:el\s+|la\s+|los\s+|las\s+)?([^,.;?!]+)/i,
  ];
  for (const p of patrones) {
    const m = p.exec(crudo);
    if (!m) continue;
    const lugar = limpiarLugar(m[1].replace(/\s+(sin\s+trasbordo|y\s+que|que\s+no|con\s+|cerca\s+de\s+).*$/i, ''));
    if (lugar.length >= 3 && !/^(mi|un|una)\b/i.test(lugar)) return lugar;
  }
  return null;
}

/**
 * Interpreta una frase. `ctx.distritos`: nombres de los distritos (como en el archivo de límites). `ctx.previa`: la consulta que se está
 * completando; `ctx.pendiente`: lo que se le preguntó a la persona en el turno anterior (su respuesta llena ese campo).
 */
export function interpretar(crudo: string, ctx: { distritos?: string[]; previa?: Consulta | null; pendiente?: Faltante | null; operacion?: Operacion | null } = {}): Consulta {
  const t = normalizarFrase(crudo);
  const previa = ctx.previa ?? null;

  // Respuesta a una pregunta de aclaración: llena el campo pendiente de la consulta anterior.
  if (previa && ctx.pendiente) {
    const c: Consulta = { ...previa, criterios: [...previa.criterios] };
    if (ctx.pendiente === 'moneda') {
      const moneda = leerMoneda(crudo) ?? (/\b(soles?|sol)\b/.test(t) ? 'PEN' : /\bdolares?\b/.test(t) ? 'USD' : null);
      if (moneda) return { ...c, moneda };
    }
    if (ctx.pendiente === 'tipo') {
      const tipo = TIPOS.find(([p]) => p.test(t));
      if (tipo) return { ...c, tipo: tipo[1] };
    }
    if (ctx.pendiente === 'trabajo') {
      const lugar = leerLugarDeTrabajo(crudo) ?? limpiarLugar(crudo.replace(/^\s*(queda|est[aá]|es|trabajo)?\s*(en|por|cerca de)?\s*/i, ''));
      if (lugar.length >= 3 && lugar.split(/\s+/).length <= 8) return { ...c, trabajoLugar: lugar };
    }
  }

  const c: Consulta = { ...CONSULTA_VACIA, criterios: [], noDisponible: [], avisos: [] };
  if (!t) return c;

  c.operacion = leerOperacion(t);
  const sinDormitorios = t.replace(CANTIDAD_DE_DORMITORIOS, ' ');
  for (const [patron, tipo, nota] of TIPOS) {
    if (!patron.test(sinDormitorios)) continue;
    // «compara el segundo y el cuarto» habla de la lista, no de un tipo de inmueble.
    if (tipo === 'cuarto' && ES_COMPARAR.test(t)) continue;
    c.tipo = tipo;
    if (nota) c.noDisponible.push(nota);
    break;
  }

  // Precio: solo si hay una palabra de precio cerca, para no tomar «200 m2» por un monto.
  const frasePrecio = /\b(?:no cueste mas de|no pase de|no mas de|cueste menos de|menos de|hasta|maximo(?: de)?|presupuesto(?: de)?|tope(?: de)?|por debajo de|que cueste|precio(?: de)?)\s+((?:s |us |usd |\$ ?)?[a-z0-9 .,]{2,30})/.exec(t);
  const candidatos = [frasePrecio?.[1], /\b(?:s |us |usd )\d[\dp]*(?: ?mil| millon(?:es)?)?/.exec(t)?.[0], /\b\d[\dp]*(?: ?mil| millon(?:es)?)? ?(?:soles|dolares)\b/.exec(t)?.[0], /\bmedio millon\b/.exec(t)?.[0], /\b\d[\dp]* millon(?:es)?\b/.exec(t)?.[0]];
  // La renta mensual es de tres o cuatro cifras («hasta 800 soles»): solo se lee si hay una moneda, para no tomar «200 m2» por un monto.
  const operacion = c.operacion ?? ctx.operacion ?? null;
  const minimo = precioMinimo(operacion);
  for (const cand of candidatos) {
    let monto = cand ? leerMonto(cand) : null;
    if (monto === null && cand && operacion === 'alquiler' && leerMoneda(crudo) !== null) monto = Number(/\b(\d{3,4})\b(?! ?(?:m2|m 2|metros))/.exec(cand)?.[1]) || null;
    if (monto && monto >= minimo) {
      c.precioMax = monto;
      break;
    }
  }
  if (c.precioMax !== null) c.moneda = leerMoneda(crudo);

  const dorm = /\b(\d+|un|una|dos|tres|cuatro|cinco) (dormitorios?|habitaciones|cuartos|dorm)\b/.exec(t);
  if (dorm) c.dormitoriosMin = numero(dorm[1]);
  const area = /\b(?:mas de|minimo(?: de)?|al menos|desde|de) (\d{2,6}) ?(?:m2|m 2|metros cuadrados|metros)\b/.exec(t) ?? /\b(\d{2,6}) ?(?:m2|m 2|metros cuadrados)\b/.exec(t);
  if (area) c.areaMinM2 = Number(area[1]);

  // «cerca de la Universidad de San Agustín» o «trabajo en el mercado» nombran un lugar: lo que dicen no es un criterio ni un distrito por sí solo.
  c.lugarCerca = leerLugarCerca(crudo);
  c.trabajoLugar = leerLugarDeTrabajo(crudo);
  const sinLugares = [c.lugarCerca, c.trabajoLugar].reduce<string>((txt, l) => (l ? txt.replace(normalizarFrase(l), ' ') : txt), t);

  const distrito = leerDistrito(sinLugares, ctx.distritos ?? []);
  if (distrito) c.distrito = distrito.d;

  // Criterios: cada uno toma la distancia que se diga en su mismo tramo de la frase (entre comas o «y»).
  const tramos = crudo.split(/[;]|,(?!\d)|\s+y\s+que\s+|\s+pero\s+/i).map(normalizarFrase).filter(Boolean);
  const agregar = (id: IdCriterio, extra: Partial<CriterioPedido> = {}) => {
    if (!c.criterios.some((x) => x.id === id)) c.criterios.push({ id, ...extra });
  };
  for (const [patron, id] of CRITERIOS_TEXTO) {
    if (!patron.test(sinLugares)) continue;
    if (id === 'paradero' && !/\bparaderos?\b/.test(t)) continue;
    if (id === 'lejos_de_cauce' && !/\b(lejos|fuera|sin|no|lejos de)\b/.test(t)) continue;
    const tramo = tramos.find((x) => patron.test(x)) ?? sinLugares;
    const metros = leerDistancia(tramo);
    agregar(id, metros !== null && id !== 'agua' && id !== 'luz' && id !== 'desague' ? { metros } : {});
  }

  if (c.lugarCerca) agregar('lugar');
  c.sinTrasbordo = /\b(sin trasbordos?|sin transbordos?|directa|directo|sin cambiar de)\b/.test(t) && /\b(combi|bus|ruta|transporte|trasbordo|transbordo)\b/.test(t);
  if (/\b(mi|del|al|el) (trabajo|oficina|chamba|centro de labores)\b|\bdonde trabajo\b/.test(t) || c.trabajoLugar) {
    const min = /\b(\d+|quince|veinte|treinta) ?(min|minutos?)\b(?! (a pie|caminando))/.exec(t);
    agregar('trabajo', min ? { maxMin: numero(min[1]) ?? undefined } : {});
  }

  for (const [patron, nota] of [[/\b(primer piso|planta baja)\b/, 'el piso del departamento'], [/\bascensor\b/, 'si el edificio tiene ascensor'], [/\b(cochera|estacionamiento)\b/, null], [/\b(amoblado|amoblada)\b/, 'si está amoblado'], [/\b(estreno|nuevo)\b/, 'si es de estreno'], [/\b(seguro|seguridad|tranquilo)\b/, 'la seguridad de la zona']] as [RegExp, string | null][]) {
    if (nota && patron.test(t)) c.noDisponible.push(nota);
  }

  const ids = [...t.matchAll(/\baviso(?:s)? (?:numero |n |#)?(\d+)(?: y (?:el )?(?:aviso )?(?:numero |n |#)?(\d+))?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean).map(Number);
  c.avisos = [...new Set(ids)];

  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|gracias|ayuda|que puedes hacer)\b/.test(t) && !c.tipo && !c.criterios.length) c.intencion = 'saludo';
  else if (ES_COMPARAR.test(t) || (/\b(cual|que aviso|entre estos|entre los dos|mejor para llegar)\b/.test(t) && (c.avisos.length >= 2 || /\b(estos dos|los dos|ambos)\b/.test(t)))) {
    c.intencion = 'comparar';
    c.posiciones = leerPosiciones(t);
  }
  else if (/\b(de donde sale|que fuente|fuente de|de que fecha|que tan actual|licencia|de donde sacas|como sabes)\b/.test(t)) {
    c.intencion = 'fuente';
    c.tema = c.criterios[0]?.id ?? (/\bprecio|aviso/.test(t) ? 'avisos' : /\bzonific/.test(t) ? 'zona_comercio' : /\bruta|combi|bus/.test(t) ? 'trabajo' : null);
  } else if (ES_PUNTO.test(t) && !c.tipo && c.precioMax === null) c.intencion = 'verificar_punto';
  else if (/\b(zonas?|sectores?|barrios?|donde (puedo |me conviene |conviene )?vivir|en que parte)\b/.test(t) && !c.tipo && c.precioMax === null) c.intencion = 'buscar_zonas';
  else if (c.tipo || c.precioMax !== null || c.dormitoriosMin !== null || /\b(avisos?|comprar|venta|vendo|vende|alquil\w*|arriend\w*|rentar|busco|quiero|necesito)\b/.test(t)) c.intencion = c.tipo || c.precioMax !== null || c.criterios.length || c.operacion ? 'buscar_avisos' : 'otra';
  else if (c.criterios.length) c.intencion = 'buscar_zonas';
  return c;
}

/** Lo que el asistente puede estar esperando que la persona conteste. `aclarar`: eligió entre varias opciones de un lugar dudoso. */
export type Faltante = 'tipo' | 'trabajo' | 'moneda' | 'precio' | 'distrito' | 'lugar' | 'aclarar';

/**
 * Lo primero que falta para poder buscar, o null. Se pregunta UNA sola cosa por turno (tarea 6.3), en este orden: el tipo de inmueble,
 * dónde queda el trabajo, y la moneda del precio.
 */
export function loQueFalta(c: Consulta): Faltante | null {
  if (c.intencion !== 'buscar_avisos') return null;
  if (!c.tipo && !c.tipoCualquiera) return 'tipo';
  if (c.criterios.some((x) => x.id === 'trabajo') && !c.trabajoLugar) return 'trabajo';
  if (c.precioMax !== null && !c.moneda) return 'moneda';
  return null;
}

export const PREGUNTA: Record<Faltante, string> = {
  tipo: '¿Qué tipo de inmueble buscas: departamento, casa, cuarto, terreno, local u oficina?',
  trabajo: '¿Dónde queda tu trabajo? Dime un lugar conocido o una dirección (por ejemplo, «Parque Industrial» o «cerca de la UNSA»).',
  moneda: '¿El precio máximo es en soles o en dólares?',
  precio: '¿Hasta cuánto quieres pagar? Por ejemplo: «400 mil soles» o «90 mil dólares».',
  distrito: '¿En qué distrito? Por ejemplo: Cayma, Yanahuara o Cerro Colorado.',
  lugar: '¿Cerca de qué lugar? Dime su nombre o una dirección.',
  aclarar: '¿A cuál te referías?',
};

// ------------------------------------------------------------------ Lectura de partes de una frase

const ES_COMPARAR = /\b(compar\w*|diferencias? entre|que diferencia|cual (?:es mejor|me conviene|conviene|elijo)|lado a lado)\b/;
const ES_PUNTO =
  /\b(me ofrecen|que deberia revisar|que debo revisar|que reviso|es seguro comprar|verificar este|revisar este|que (?:hay|tiene|tienen) (?:en|por|cerca de|alrededor de) (?:este|ese|el|mi|esta|esa) (?:punto|lugar|sitio|sector|zona|ubicacion)|que (?:hay|tiene) (?:aqui|ahi|alli|en el mapa)|(?:verific\w*|revis\w*|analiz\w*|consult\w*|evalu\w*|mira\w*) (?:este|ese|el|mi|esta|esa) (?:punto|lugar|sitio|sector|ubicacion)|(?:este|ese|mi) punto|el punto (?:elegido|seleccionado|que (?:elegi|marque|seleccione|puse))|el lugar que (?:elegi|marque|seleccione))\b/;

const ORDINALES: Record<string, number> = { primero: 1, primer: 1, primera: 1, segundo: 2, segunda: 2, tercero: 3, tercer: 3, tercera: 3, cuarto: 4, cuarta: 4, quinto: 5, quinta: 5 };

/** Los lugares de la lista que se nombran: «el 1 y el 3», «el primero y el segundo», «los dos primeros». Sin números: los dos primeros. */
export function leerPosiciones(t: string): number[] {
  const nombrados = new Set<number>();
  for (const m of t.matchAll(/\b([1-9])\b/g)) nombrados.add(Number(m[1]));
  for (const m of t.matchAll(/\b(primero|primer|primera|segundo|segunda|tercero|tercer|tercera|cuarto|cuarta|quinto|quinta)\b/g)) nombrados.add(ORDINALES[m[1]]);
  if (nombrados.size < 2) {
    nombrados.clear();
    const cantidad = /\b(los|las) tres\b/.test(t) ? 3 : 2;
    for (let i = 1; i <= cantidad; i++) nombrados.add(i);
  }
  return [...nombrados].sort((a, b) => a - b).slice(0, 3);
}

const TEXTO_GENERICO = /^(un|una|unos|unas|algun|alguna|algunos|algunas|mi|mis|tu|tus|su|sus|todo|todos|toda|todas|cualquier|cualquiera|donde|lo)\b/;
const CABEZA_DE_CRITERIO = /^(colegios?|escuelas?|universidad(?:es)?|malls?|centros? comercial(?:es)?|hospital(?:es)?|clinicas?|postas?|centros? de salud|paraderos?|mercados?|supermercados?|bancos?|parques?|quebradas?|rios?|salud|transporte|avenidas?|calles?)\b/;

/**
 * «cerca a la UNSA», «cerca de la plaza de Yanahuara»: un lugar con nombre del que se quiere estar cerca, tal como se escribió. null si lo que sigue es una
 * categoría («cerca de un colegio»), algo propio («cerca de mi trabajo») o no hay lugar.
 */
export function leerLugarCerca(crudo: string): string | null {
  const m = /\b(?:cerca|cercas|pegado|junto|al\s+lado|al\s+costado|frente|proximo)\s+(?:de|a|al|del)\s+(?:(?:la|el|los|las)\s+)?(.+?)(?=\s+(?:y|e|con|que|hasta|pero|sin|para|donde|en\s+(?:el\s+)?distrito)\s|[,;.?!]|$)/i.exec(crudo);
  if (!m) return null;
  const lugar = limpiarLugar(m[1]);
  const n = normalizar(lugar);
  if (n.length < 2 || TEXTO_GENERICO.test(n)) return null;
  const cabeza = CABEZA_DE_CRITERIO.exec(n);
  if (cabeza) {
    const resto = n.slice(cabeza[0].length).trim();
    // «universidad de San Agustín» o «universidad nacional de San Agustín» son lugares con nombre; «universidad» o «colegio de mi hijo» no.
    if (resto === '' || /^(de|del)\s+(la|el|los|las|un|una|mi|mis|tu|su)\b/.test(resto)) return null;
  }
  return lugar;
}

/** «cualquiera», «me da igual», «lo que sea»: la persona no tiene preferencia. */
export const SIN_PREFERENCIA =
  /\b(cualquiera|cualquier cosa|cualquier tipo|me da igual|da igual|me es igual|es igual|lo que sea|lo que haya|el que sea|no importa|me importa poco|sin preferencia|no tengo preferencia|indistinto|indiferente|ni idea|como quieras|lo que (?:tu )?(?:veas|recomiendes)|no se)\b/;
export const sinPreferencia = (t: string): boolean => SIN_PREFERENCIA.test(t);

export function nombreBonito(distrito: string): string {
  return distrito
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase())
    .replace(/\s(Y|De|Del|La|El)\b/g, (m) => m.toLowerCase());
}

/**
 * El distrito de una frase ya normalizada: «en Cayma», «distrito de Paucarpata». Tolera una errata en el nombre cuando lo precede «en», «de», «por» o
 * «distrito» y la primera letra coincide («en caima», «en cerro colorao»). `dicho` trae lo que se escribió cuando hubo que corregir.
 */
export function leerDistrito(t: string, distritos: string[]): { d: string; dicho: string | null } | null {
  const lista = distritos.map((d) => ({ d, n: normalizar(d) })).sort((a, b) => b.n.length - a.n.length);
  const exacto = lista.find(({ n }) => new RegExp(`\\b(en|de|por|distrito de|distrito) ${n}\\b`).test(t));
  if (exacto) return { d: exacto.d, dicho: null };
  const palabras = t.split(' ');
  for (let i = 0; i < palabras.length - 1; i++) {
    if (!/^(en|de|por|distrito)$/.test(palabras[i])) continue;
    for (let largo = 3; largo >= 1; largo--) {
      const frase = palabras.slice(i + 1, i + 1 + largo).join(' ');
      const parecido = distritoParecido(frase, lista);
      if (parecido) return { d: parecido.d, dicho: frase };
    }
  }
  return null;
}

/** El nombre de distrito que más se parece a `frase` (sin marcador), si es claro: misma primera letra, 5 letras o más y una o dos letras de diferencia. */
function distritoParecido(frase: string, lista: { d: string; n: string }[]): { d: string } | null {
  if (frase.length < 5) return null;
  const candidatos = lista.map((x) => ({ x, dist: distancia(frase, x.n) })).filter(({ x, dist }) => x.n[0] === frase[0] && dist > 0 && dist <= (x.n.length >= 9 ? 2 : 1));
  if (candidatos.length === 0) return null;
  candidatos.sort((a, b) => a.dist - b.dist);
  if (candidatos[1] && candidatos[1].dist === candidatos[0].dist) return null;
  return { d: candidatos[0].x.d };
}

/** Un distrito dicho solo, sin «en»: «¿y Cayma?», «caima». Tolera una errata. null si la frase no es solo un distrito. */
export function distritoSuelto(t: string, distritos: string[]): { d: string; dicho: string | null } | null {
  const resto = t.replace(/^(?:y|ahora|mejor|que tal|y que tal|y si es|y si fuera|dime de)\s+(?:(?:en|por|de|el distrito de|distrito de|distrito)\s+)?/, '').replace(/^(?:en|por|de|distrito de|distrito)\s+/, '').trim();
  if (!resto || resto.split(' ').length > 3) return null;
  const lista = distritos.map((d) => ({ d, n: normalizar(d) }));
  const exacto = lista.find(({ n }) => n === resto);
  if (exacto) return { d: exacto.d, dicho: null };
  const parecido = distritoParecido(resto, lista);
  return parecido ? { d: parecido.d, dicho: resto } : null;
}
