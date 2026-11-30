/**
 * apify-mapeo.js — Traduce la salida de los actores de Apify al esquema normalizado (puro, sin red). Lo prueba
 * tools/test/avisos-apify-fuentes.spec.ts con archivos SINTÉTICOS.
 *
 * Los nombres de campo salen de las páginas públicas de los actores y NO están verificados contra una salida real, así que los
 * mapeadores son defensivos: toleran campos ausentes o con otro tipo, nunca lanzan por un ítem malo (se cuenta como «no mapeado»)
 * y leen SOLO una lista cerrada de campos del inmueble. Por eso nada del anunciante o vendedor (nombres, ids, teléfonos,
 * WhatsApp, publicador, enlaces a perfiles) ni descripciones libres (que suelen traer teléfonos) ni fotos pasan a la salida.
 *
 * Tipos de actor:
 *   'scrapers_lat'  actores scrapers_lat/urbania-scraper y scrapers_lat/adondevivir-scraper
 *   'marketplace'   apify/facebook-marketplace-scraper
 */
const E = require('./esquema.js');
const Precios = require('../../../apps/estatica/public/js/precios.js');
const Marketplace = require('./fuentes/marketplace.js');

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Monto desde un número o un texto («120,000», «S/ 250,000», «120.000»); null si no es un monto positivo. */
function montoDe(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== 'string') return null;
  const m = /\d[\d.,]*/.exec(v);
  if (!m) return null;
  let t = m[0].replace(/,/g, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const monedaDeTexto = (v) => {
  if (typeof v !== 'string') return null;
  const m = /(S\/\.?|US\$|\$)/i.exec(v);
  return m ? E.normalizarMoneda(m[1]) : null;
};

/** Distrito conocido por el primer tramo de «location» («Cayma, Arequipa»); «Arequipa» solo es la ciudad y no cuenta. */
function distritoDeTexto(texto, conocidos) {
  if (typeof texto !== 'string') return null;
  for (const tramo of texto.split(/,|\||·|\s-\s/).map((s) => s.trim())) {
    const k = Precios.claveDistrito(tramo);
    if (k && k !== 'AREQUIPA' && conocidos.some((d) => Precios.claveDistrito(d) === k)) return tramo;
  }
  return null;
}

const TIPOS_EN = { apartment: 'departamento', flat: 'departamento', house: 'casa', room: 'cuarto', 'private room': 'cuarto', 'shared room': 'cuarto', land: 'terreno', lot: 'terreno', plot: 'terreno', commercial: 'local', 'commercial space': 'local', office: 'oficina' };
/**
 * Pista de tipo en el título. Se usa para proyectos cuando la búsqueda mezclaba varios tipos y, en Marketplace, para decidir si un
 * ítem es un inmueble y de qué tipo.
 */
function tipoDeTitulo(titulo) {
  if (typeof titulo !== 'string') return null;
  if (/\b((mini\s*)?departamentos?|dptos?\.?|deptos?|depas?|flats?|d[uú]plex)\b/i.test(titulo)) return 'departamento';
  if (/\bcasas?\b/i.test(titulo)) return 'casa';
  // «2 habitaciones» describe un departamento o una casa; un cuarto en alquiler es «cuarto», «habitación amoblada»… sin cifra delante.
  if (/(?<!\d\s?)\b(cuartos?|habitaci[oó]n(es)?)\b/i.test(titulo)) return 'cuarto';
  if (/\b(terrenos?|lotes?)\b/i.test(titulo)) return 'terreno';
  if (/\blocal(es)?\b/i.test(titulo)) return 'local';
  if (/\boficinas?\b/i.test(titulo)) return 'oficina';
  return null;
}

/**
 * Heurística de Marketplace: ¿el título nombra un inmueble? Es una heurística porque los ids de categoría de Marketplace para
 * inmuebles NO están verificados (no se inventa ninguna lista de ids). Además del tipo, aceptan «inmueble» y «propiedad».
 */
const esTituloInmueble = (titulo) => tipoDeTitulo(titulo) !== null || (typeof titulo === 'string' && /\b(inmuebles?|propiedad(es)?)\b/i.test(titulo));

/**
 * ¿La ubicación de Marketplace es de Arequipa? Sí cuando la ciudad, el estado o city_page.display_name nombran Arequipa o un
 * distrito conocido (sin distinguir tildes ni mayúsculas). La forma real del «estado» para Perú no se conoce (la única muestra real
 * es de Florida), por eso se compara por palabra completa y se prueban los tres textos. Sin ningún texto de ubicación: no.
 */
function ubicacionEnZona(rg, conocidos) {
  if (!esObjeto(rg)) return false;
  const textos = [rg.city, rg.state, esObjeto(rg.city_page) ? rg.city_page.display_name : null].filter((t) => typeof t === 'string' && t.trim() !== '');
  return textos.some((t) => /\bAREQUIPA\b/.test(Precios.claveDistrito(t)) || t.split(',').some((tramo) => Marketplace.ubicarCiudad(tramo.trim(), conocidos).distrito !== null));
}
const tipoDe = (v) => (typeof v === 'string' ? E.normalizarTipo(v) || TIPOS_EN[v.trim().toLowerCase()] || null : null);

function coordenadas(item) {
  const c = esObjeto(item.coordinates) ? item.coordinates : esObjeto(item.coords) ? item.coords : item;
  return { lat: c.lat ?? c.latitude ?? null, lon: c.lng ?? c.lon ?? c.longitude ?? null };
}

/** Id: listingId, luego el número del final de la URL (el mismo que usa la lectura directa), luego postingCode. */
function idDe(item, url) {
  if (item.listingId !== undefined && item.listingId !== null && String(item.listingId).trim() !== '') return String(item.listingId).trim();
  const m = /(\d{5,})(?:\.html)?\/?(?:[?#].*)?$/.exec(url);
  if (m) return m[1];
  return typeof item.postingCode === 'string' && item.postingCode.trim() ? item.postingCode.trim() : null;
}

/** Un ítem de scrapers_lat. → { aviso } | { descarte } | null (no mapeable). */
function mapearScrapersLat(item, ctx) {
  if (!esObjeto(item)) return null;
  // La operación del ítem; sin ella, la de la búsqueda que lo produjo (si fue una sola) y, si no, venta. Una que no es venta ni alquiler (traspaso, alquiler temporal) se descarta.
  const op = typeof item.operationType === 'string' ? item.operationType.trim() : '';
  const operacion = op ? E.normalizarOperacion(op) : ctx.operacionBusqueda === 'alquiler' ? 'alquiler' : 'venta';
  if (!operacion) return { descarte: 'otra_operacion' };
  if (typeof item.url !== 'string' || !item.url.trim()) return null;
  const url = /^https?:\/\//i.test(item.url) ? item.url.trim() : ctx.base + (item.url.startsWith('/') ? '' : '/') + item.url.trim();
  const id = idDe(item, url);
  if (!id) return null;

  let precio = montoDe(item.price);
  let moneda = precio === null ? null : E.normalizarMoneda(item.currency) || monedaDeTexto(item.price);
  const pen = montoDe(item.pricePen);
  const usd = montoDe(item.priceUsd);
  if (precio === null || moneda === null) {
    if (pen !== null) [precio, moneda] = [pen, 'PEN'];
    else if (usd !== null) [precio, moneda] = [usd, 'USD'];
  }
  let alterno = null;
  let monedaAlterna = null;
  if (moneda === 'PEN' && usd !== null) [alterno, monedaAlterna] = [usd, 'USD'];
  else if (moneda === 'USD' && pen !== null) [alterno, monedaAlterna] = [pen, 'PEN'];

  // Proyectos («Desarrollo» en el modo lista real; isDevelopment en Adondevivir): no son un tipo de inmueble sino una obra con varias
  // unidades. El tipo sale del propertyType si lo da; si no, de la búsqueda que lo produjo (solo cuando era de un único tipo), luego del
  // título, y si no hay pista queda null. Como en Nexo, un proyecto no lleva precio por m².
  const esProyecto = item.isDevelopment === true || (typeof item.propertyType === 'string' && /desarrollo|proyecto|development/i.test(item.propertyType));
  const tipo = esProyecto ? tipoDe(item.propertyType) || ctx.tipoBusqueda || tipoDeTitulo(item.title) || null : tipoDe(item.propertyType);

  const { lat, lon } = coordenadas(item);
  const conocidos = ctx.distritosConocidos || [];
  const aviso = E.crearAviso(
    {
      fuente: ctx.fuente,
      id_fuente: id,
      url,
      titulo: item.title,
      tipo_portal: item.propertyType,
      operacion,
      tipo_inmueble: tipo,
      es_proyecto: esProyecto,
      precio,
      moneda,
      precio_alterno: alterno,
      moneda_alterna: monedaAlterna,
      area_total_m2: montoDe(item.totalAreaM2),
      area_construida_m2: montoDe(item.builtAreaM2),
      dormitorios: item.bedrooms,
      banos: item.bathrooms,
      estacionamientos: item.parkingSpaces,
      distrito: (typeof item.district === 'string' && item.district.trim()) || distritoDeTexto(item.location, conocidos),
      direccion: item.address,
      lat,
      lon,
      fecha_publicacion: item.publishedDate,
      via: 'apify',
      actor: ctx.actor,
    },
    { ahora: ctx.ahora, distritosConocidos: conocidos }
  );
  return aviso ? { aviso } : null;
}

/** «timestamp» de Marketplace (segundos, milisegundos o ISO) → texto ISO; null si no se entiende. */
function fechaDeMarca(v) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v;
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
  const d = new Date(n < 1e11 ? n * 1000 : n);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Un ítem de apify/facebook-marketplace-scraper. → { aviso } | { descarte } | null. */
function mapearMarketplace(item, ctx) {
  if (!esObjeto(item)) return null;
  const crudoId = item.id ?? item.listingId ?? item.listing_id;
  if (crudoId === undefined || crudoId === null || String(crudoId).trim() === '') return null;
  if (item.is_sold === true) return { descarte: 'vendido' };
  const id = String(crudoId).trim();
  const url = typeof item.listingUrl === 'string' && /^https?:\/\//i.test(item.listingUrl) ? item.listingUrl : `https://www.facebook.com/marketplace/item/${id}/`;

  const rg = esObjeto(item.location) && esObjeto(item.location.reverse_geocode) ? item.location.reverse_geocode : null;
  const conocidos = ctx.distritosConocidos || [];
  if (!ubicacionEnZona(rg, conocidos)) return { descarte: 'fuera_de_zona' };
  const titulo = item.marketplace_listing_title ?? item.title;
  if (!esTituloInmueble(titulo)) return { descarte: 'no_inmueble' };

  // Precio: manda el texto visible («formatted_price.text», p. ej. «$350» o «S/ 250,000»), que da monto y moneda. Si no se entiende,
  // se prueban los campos anteriores (listing_price.formatted_amount / amount) y por último el monto con offset. Ese monto viene en
  // centésimas («35000» junto a «$350» en la única muestra real), así que se divide entre 100; esa escala NO está confirmada con más
  // muestras ni para soles, y el monto con offset no trae moneda.
  const lp = item.listing_price ?? item.price;
  const textos = [esObjeto(item.formatted_price) ? item.formatted_price.text : item.formatted_price, esObjeto(lp) ? lp.formatted_amount : lp];
  const parseado = textos.map((t) => Marketplace.parsearPrecio(typeof t === 'string' ? t : undefined)).find((p) => p.monto !== null) ?? { monto: null, moneda: null };
  const conOffset = esObjeto(lp) ? montoDe(lp.amount_with_offset_in_currency) : null;
  const precio = parseado.monto ?? (esObjeto(lp) ? montoDe(lp.amount) : null) ?? (conOffset === null ? null : conOffset / 100);

  const { distrito, zona } = Marketplace.ubicarCiudad(rg ? rg.city : null, conocidos);
  const { lat, lon } = coordenadas(item);
  const aviso = E.crearAviso(
    {
      fuente: ctx.fuente,
      id_fuente: id,
      url,
      titulo,
      // Marketplace no trae un campo de operación: manda el título; si no la dice, la de la búsqueda (si fue una sola) y, si no, venta.
      operacion: E.normalizarOperacion(titulo) ?? (ctx.operacionBusqueda === 'alquiler' ? 'alquiler' : 'venta'),
      tipo_inmueble: tipoDeTitulo(titulo),
      precio,
      moneda: parseado.moneda,
      distrito,
      zona,
      lat,
      lon,
      fecha_publicacion: fechaDeMarca(item.timestamp),
      via: 'apify',
      actor: ctx.actor,
    },
    { ahora: ctx.ahora, distritosConocidos: conocidos }
  );
  return aviso ? { aviso } : null;
}

const MAPEADORES = { scrapers_lat: mapearScrapersLat, marketplace: mapearMarketplace };

/**
 * Mapea una lista de ítems. Un ítem que falla se cuenta y no detiene a los demás.
 * → { avisos, noMapeados, descartados: { otra_operacion, vendido, fuera_de_zona, no_inmueble } }.
 * `ctx`: { fuente, base?, actor, distritosConocidos, ahora, operacionBusqueda? } (`operacionBusqueda`: 'venta' | 'alquiler' si la búsqueda fue de una sola operación).
 */
function mapearItems(items, tipo, ctx) {
  const salida = { avisos: [], noMapeados: 0, descartados: { otra_operacion: 0, vendido: 0, fuera_de_zona: 0, no_inmueble: 0 } };
  const mapear = MAPEADORES[tipo];
  if (!mapear) throw new Error(`Tipo de actor desconocido: ${tipo}`);
  if (!Array.isArray(items)) return salida;
  for (const item of items) {
    let r = null;
    try {
      r = mapear(item, ctx);
    } catch {
      r = null;
    }
    if (!r) salida.noMapeados++;
    else if (r.descarte) salida.descartados[r.descarte]++;
    else salida.avisos.push(r.aviso);
  }
  return salida;
}

module.exports = { montoDe, mapearScrapersLat, mapearMarketplace, mapearItems };
