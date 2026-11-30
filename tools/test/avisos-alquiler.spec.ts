/**
 * Pruebas de la operación (venta o alquiler) y del tipo «cuarto» en el recolector de avisos: esquema, lectura de Adondevivir y Urbania, armado de URL de alquiler,
 * mapeo de los actores de Apify, filtro por operación y banderas de la línea de comandos. Sin red.
 *
 * Los alquileres siguen las mismas reglas legales que las ventas: pasan por el mismo cliente HTTP, que lee robots.txt antes de cada solicitud (ver el último bloque).
 * Las direcciones de alquiler de Adondevivir y Urbania se derivan de las de venta y NO se han comprobado contra el sitio: se dice así en sus archivos.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');
const E = require('../lib/avisos/esquema.js');
const Navent = require('../lib/avisos/fuentes/navent.js');
const Adondevivir = require('../lib/avisos/fuentes/adondevivir.js');
const Urbania = require('../lib/avisos/fuentes/urbania.js');
const Mapeo = require('../lib/avisos/apify-mapeo.js');
const AF = require('../lib/avisos/apify-fuentes.js');
const Rec = require('../lib/avisos/recolector.js');
const Cli = require('../lib/avisos/cli.js');
const R = require('../lib/avisos/robots.js');

const geojson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'estatica', 'public', 'data', 'distritos_aqp.geojson'), 'utf8'));
const DISTRITOS: string[] = geojson.features.map((f: { properties: { distrito: string } }) => f.properties.distrito);
const AHORA = new Date('2026-11-12T10:00:00.000Z');
type Aviso = Record<string, any>;

describe('Esquema: operación y cuarto', () => {
  it('normalizarOperacion lee las grafías de los portales y no adivina', () => {
    for (const v of ['venta', 'Venta', 'En venta', 'sale']) expect(E.normalizarOperacion(v)).toBe('venta');
    for (const v of ['alquiler', 'Alquiler', 'en alquiler', 'arriendo', 'renta', 'rent']) expect(E.normalizarOperacion(v)).toBe('alquiler');
    for (const v of ['', 'traspaso', 'Alquiler temporal', null, undefined, 7]) expect(E.normalizarOperacion(v)).toBeNull();
  });

  it('normalizarTipo reconoce cuarto y habitación', () => {
    for (const v of ['Cuarto', 'Cuartos', 'Habitación', 'habitaciones', 'Habitación amoblada']) expect(E.normalizarTipo(v)).toBe('cuarto');
    expect(E.TIPOS).toContain('cuarto');
  });

  const base = { fuente: 'prueba', id_fuente: '1', url: 'https://ejemplo.pe/a/1', titulo: 'Cuarto en Cayma', tipo_portal: 'Habitación', precio: '650', moneda: 'S/', area_total_m2: '15', distrito: 'Cayma' };

  it('crearAviso guarda la operación; sin ella es venta', () => {
    expect(E.crearAviso({ ...base, operacion: 'Alquiler' }, { ahora: AHORA, distritosConocidos: DISTRITOS })).toMatchObject({ operacion: 'alquiler', tipo_inmueble: 'cuarto', precio: 650, moneda: 'PEN' });
    expect(E.crearAviso(base, { ahora: AHORA, distritosConocidos: DISTRITOS }).operacion).toBe('venta');
  });

  it('una operación dicha pero desconocida no se toma por venta: el aviso no entra', () => {
    expect(E.crearAviso({ ...base, operacion: 'traspaso' }, { ahora: AHORA, distritosConocidos: DISTRITOS })).toBeNull();
  });

  it('un alquiler no tiene precio por m² (el dato es de venta y la renta es mensual)', () => {
    const alquiler = E.crearAviso({ ...base, operacion: 'alquiler', tipo_inmueble: 'departamento' }, { ahora: AHORA, distritosConocidos: DISTRITOS });
    expect(alquiler).toMatchObject({ precio: 650, precio_m2: null, precio_m2_base: null });
    const venta = E.crearAviso({ ...base, precio: '300000', area_total_m2: '100', tipo_inmueble: 'departamento' }, { ahora: AHORA, distritosConocidos: DISTRITOS });
    expect(venta).toMatchObject({ precio_m2: 3000 });
  });
});

describe('Adondevivir y Urbania: URL de alquiler', () => {
  it('la venta sigue igual y el alquiler cambia solo la palabra de la operación', () => {
    expect(Adondevivir.construirUrl({ tipo: 'departamento', pagina: 1 })).toBe('https://www.adondevivir.com/departamentos-en-venta-en-arequipa.html');
    expect(Adondevivir.construirUrl({ tipo: 'departamento', operacion: 'venta', pagina: 1 })).toBe('https://www.adondevivir.com/departamentos-en-venta-en-arequipa.html');
    expect(Adondevivir.construirUrl({ tipo: 'departamento', operacion: 'alquiler', pagina: 1 })).toBe('https://www.adondevivir.com/departamentos-en-alquiler-en-arequipa.html');
    expect(Adondevivir.construirUrl({ tipo: 'casa', operacion: 'alquiler', distrito: 'CAYMA', pagina: 3 })).toBe('https://www.adondevivir.com/casas-en-alquiler-en-cayma-pagina-3.html');
    expect(Urbania.construirUrl({ tipo: 'departamento', operacion: 'alquiler', pagina: 1 })).toBe('https://urbania.pe/buscar/alquiler-de-departamentos-en-arequipa--arequipa');
    expect(Urbania.construirUrl({ tipo: 'casa', operacion: 'alquiler', distrito: 'YANAHUARA', pagina: 2 })).toBe('https://urbania.pe/buscar/alquiler-de-casas-en-yanahuara--arequipa--arequipa?page=2');
  });

  it('el cuarto y los tipos sin dirección conocida de alquiler no inventan una URL', () => {
    expect(Adondevivir.construirUrl({ tipo: 'cuarto', operacion: 'alquiler', pagina: 1 })).toBeNull();
    expect(Urbania.construirUrl({ tipo: 'terreno', operacion: 'alquiler', pagina: 1 })).toBeNull();
  });

  it('las direcciones de alquiler cumplen las mismas reglas de robots.txt que las de venta (páginas 1 a 5)', () => {
    const robots = `User-agent: *\nDisallow: /*-map.html\nAllow: /*pagina-2.html$\nAllow: /*pagina-5.html$\nDisallow: /*pagina-*.html\n`;
    const reglas = R.reglasPara(R.parsearRobots(robots), 'GeoVerificador-avisos/1.0');
    const url = (n: number) => new URL(Adondevivir.construirUrl({ tipo: 'departamento', operacion: 'alquiler', pagina: n })).pathname;
    expect(R.permitido(reglas, url(1))).toBe(true);
    expect(R.permitido(reglas, url(2))).toBe(true);
    expect(R.permitido(reglas, url(6))).toBe(false);
  });
});

describe('Navent.parsearPagina: alquileres', () => {
  const pagina = (postings: unknown[]) => `<script>window.__PRELOADED_STATE__ = ${JSON.stringify({ listStore: { listPostings: postings, paging: { total: postings.length, currentPage: 1, totalPages: 1 } } })};</script>`;
  const opciones = { fuente: 'adondevivir', base: 'https://www.adondevivir.com', distritosConocidos: DISTRITOS, ahora: AHORA };
  const posting = (id: string, operacion: string, extra: Aviso = {}) => ({
    postingId: id, url: `/propiedades/x-${id}.html`, title: 'Aviso', realEstateType: { name: 'Departamentos' }, mainFeatures: {}, postingLocation: null,
    priceOperationTypes: [{ operationType: { name: operacion }, prices: [{ amount: 1200, currency: 'S/' }] }], ...extra,
  });

  it('un alquiler se conserva con su operación y su renta mensual', () => {
    const r = Navent.parsearPagina(pagina([posting('1', 'Alquiler')]), opciones);
    expect(r.avisos).toHaveLength(1);
    expect(r.avisos[0]).toMatchObject({ id_fuente: '1', operacion: 'alquiler', precio: 1200, moneda: 'PEN', precio_m2: null });
  });

  it('una venta y un alquiler en la misma página quedan cada uno con su operación', () => {
    const r = Navent.parsearPagina(pagina([posting('1', 'Venta'), posting('2', 'Alquiler')]), opciones);
    expect(r.avisos.map((a: Aviso) => [a.id_fuente, a.operacion])).toEqual([['1', 'venta'], ['2', 'alquiler']]);
  });

  it('el alquiler temporal y las operaciones desconocidas no entran', () => {
    const r = Navent.parsearPagina(pagina([posting('1', 'Alquiler temporal'), posting('2', 'Traspaso')]), opciones);
    expect(r.avisos).toEqual([]);
  });

  it('el tipo «Habitaciones» del portal es cuarto', () => {
    const r = Navent.parsearPagina(pagina([posting('3', 'Alquiler', { realEstateType: { name: 'Habitaciones' } })]), opciones);
    expect(r.avisos[0]).toMatchObject({ tipo_inmueble: 'cuarto', operacion: 'alquiler' });
  });

  it('sin tipos de operación, la operación de la página que se pidió', () => {
    const sin = posting('4', 'Venta', { priceOperationTypes: [] });
    expect(Navent.parsearPagina(pagina([sin]), { ...opciones, operacion: 'alquiler' }).avisos[0]).toMatchObject({ operacion: 'alquiler', precio: null });
    expect(Navent.parsearPagina(pagina([sin]), opciones).avisos[0].operacion).toBe('venta');
  });
});

describe('Adondevivir.buscar con operación', () => {
  const clienteFalso = () => {
    const pedidas: string[] = [];
    return { pedidas, obtener: async (url: string) => (pedidas.push(url), { estado: 'error', status: 404, motivo: 'HTTP 404' }) };
  };
  const ctx = { paginas: 1, distritosConocidos: DISTRITOS, ahora: AHORA };

  it('por omisión pide solo venta, como siempre', async () => {
    const cliente = clienteFalso();
    await Adondevivir.buscar({ tipo: 'departamento', distrito: null }, { cliente, ...ctx });
    expect(cliente.pedidas).toEqual(['https://www.adondevivir.com/departamentos-en-venta-en-arequipa.html']);
  });

  it('«alquiler» pide departamentos y casas en alquiler; «todas» pide venta y después alquiler', async () => {
    const a = clienteFalso();
    await Adondevivir.buscar({ tipo: 'todos', operacion: 'alquiler', distrito: null }, { cliente: a, ...ctx });
    expect(a.pedidas).toEqual(['https://www.adondevivir.com/departamentos-en-alquiler-en-arequipa.html', 'https://www.adondevivir.com/casas-en-alquiler-en-arequipa.html']);
    const b = clienteFalso();
    await Adondevivir.buscar({ tipo: 'casa', operacion: 'todas', distrito: null }, { cliente: b, ...ctx });
    expect(b.pedidas).toEqual(['https://www.adondevivir.com/casas-en-venta-en-arequipa.html', 'https://www.adondevivir.com/casas-en-alquiler-en-arequipa.html']);
  });

  it('un cuarto no tiene dirección en el portal: la fuente se omite y lo dice, sin pedir nada', async () => {
    const cliente = clienteFalso();
    const r = await Adondevivir.buscar({ tipo: 'cuarto', operacion: 'alquiler', distrito: null }, { cliente, ...ctx });
    expect(cliente.pedidas).toEqual([]);
    expect(r.estado).toBe('omitido');
    expect(r.mensaje).toMatch(/cuarto/);
  });
});

describe('Apify: operación en el mapeo', () => {
  const ctxMapeo = { fuente: 'urbania', base: 'https://urbania.pe', actor: 'scrapers_lat/urbania-scraper', distritosConocidos: DISTRITOS, ahora: AHORA };
  const item = (extra: Aviso) => ({ listingId: '9001', url: 'https://urbania.pe/inmueble/clasificado/alclapin-x-9001', title: 'Cuarto amoblado', propertyType: 'Habitación', price: 700, currency: 'PEN', ...extra });

  it('conserva los alquileres con su operación y su tipo', () => {
    const r = Mapeo.mapearItems([item({ operationType: 'alquiler' }), item({ listingId: '9002', operationType: 'Venta', propertyType: 'Casa' })], 'scrapers_lat', ctxMapeo);
    expect(r.avisos.map((a: Aviso) => [a.id_fuente, a.operacion, a.tipo_inmueble])).toEqual([['9001', 'alquiler', 'cuarto'], ['9002', 'venta', 'casa']]);
    expect(r.descartados.otra_operacion).toBe(0);
  });

  it('una operación que no es venta ni alquiler se descarta y se cuenta', () => {
    const r = Mapeo.mapearItems([item({ operationType: 'traspaso' }), item({ listingId: '9003', operationType: 'Alquiler temporal' })], 'scrapers_lat', ctxMapeo);
    expect(r.avisos).toEqual([]);
    expect(r.descartados.otra_operacion).toBe(2);
  });

  it('sin operationType el aviso toma la operación de la búsqueda, y si no hay, venta', () => {
    const sin = item({});
    expect(Mapeo.mapearItems([sin], 'scrapers_lat', { ...ctxMapeo, operacionBusqueda: 'alquiler' }).avisos[0].operacion).toBe('alquiler');
    expect(Mapeo.mapearItems([sin], 'scrapers_lat', ctxMapeo).avisos[0].operacion).toBe('venta');
  });

  it('Marketplace: «cuarto» y «habitación» son cuarto, y la operación sale del título o de la búsqueda', () => {
    const rg = { city: 'Arequipa' };
    const mk = (id: string, titulo: string) => ({ id, marketplace_listing_title: titulo, formatted_price: { text: 'S/ 600' }, location: { reverse_geocode: rg } });
    const r = Mapeo.mapearItems([mk('1', 'Cuarto en alquiler en Cayma'), mk('2', 'Casa en venta en Cayma'), mk('3', 'Habitación amoblada')], 'marketplace', { fuente: 'marketplace', actor: 'apify/facebook-marketplace-scraper', distritosConocidos: DISTRITOS, ahora: AHORA, operacionBusqueda: 'alquiler' });
    expect(r.avisos.map((a: Aviso) => [a.id_fuente, a.operacion, a.tipo_inmueble])).toEqual([['1', 'alquiler', 'cuarto'], ['2', 'venta', 'casa'], ['3', 'alquiler', 'cuarto']]);
  });
});

describe('Apify: URL de inicio con operación', () => {
  const clienteFalso = () => ({ ejecutar: jest.fn(async () => []) });
  const ctxApify = (cliente: unknown) => ({ apify: { cliente, topeUsd: 0.5, detalles: false, maxItems: null, actores: AF.resolverActores({ flags: {}, env: {} }), urlMarketplace: null }, paginas: 1, distritosConocidos: DISTRITOS, ahora: AHORA, log: jest.fn() });

  it('con «alquiler» las URL de inicio son las de alquiler', async () => {
    const c = clienteFalso();
    await AF.buscar('urbania', { tipo: 'departamento', operacion: 'alquiler', distrito: null }, ctxApify(c));
    const [, input] = c.ejecutar.mock.calls[0] as unknown as [string, Aviso];
    expect(input.startUrls).toEqual([{ url: 'https://urbania.pe/buscar/alquiler-de-departamentos-en-arequipa--arequipa' }]);
  });

  it('con «todas» van las de venta y las de alquiler en una sola ejecución', async () => {
    const c = clienteFalso();
    await AF.buscar('adondevivir', { tipo: 'casa', operacion: 'todas', distrito: null }, ctxApify(c));
    const [, input] = c.ejecutar.mock.calls[0] as unknown as [string, Aviso];
    expect(input.startUrls).toEqual([{ url: 'https://www.adondevivir.com/casas-en-venta-en-arequipa.html' }, { url: 'https://www.adondevivir.com/casas-en-alquiler-en-arequipa.html' }]);
    expect(input.maxListings).toBe(60);
  });
});

describe('Recolector.filtrarAvisos por operación', () => {
  const av = (id: string, operacion: string | undefined) => ({ fuente: 'a', id_fuente: id, tipo_inmueble: 'departamento', distrito: 'CAYMA', operacion });
  const lista = [av('1', 'venta'), av('2', 'alquiler'), av('3', undefined)];
  it('«venta» y «alquiler» dejan solo esa operación; sin dato cuenta como venta', () => {
    expect(Rec.filtrarAvisos(lista, { distrito: null, tipo: 'todos', operacion: 'venta' }).avisos.map((a: Aviso) => a.id_fuente)).toEqual(['1', '3']);
    expect(Rec.filtrarAvisos(lista, { distrito: null, tipo: 'todos', operacion: 'alquiler' }).avisos.map((a: Aviso) => a.id_fuente)).toEqual(['2']);
  });
  it('«todas» y sin filtro dejan todo', () => {
    expect(Rec.filtrarAvisos(lista, { distrito: null, tipo: 'todos', operacion: 'todas' }).avisos).toHaveLength(3);
    expect(Rec.filtrarAvisos(lista, { distrito: null, tipo: 'todos' }).avisos).toHaveLength(3);
  });
});

describe('Cli: --operacion y --tipo cuarto', () => {
  it('por omisión solo venta (no cambia lo que hacía el programa ni cuesta más en Apify)', () => {
    expect(Cli.parsearArgumentos([]).operacion).toBe('venta');
  });
  it('acepta venta, alquiler y todas', () => {
    expect(Cli.parsearArgumentos(['--operacion', 'alquiler']).operacion).toBe('alquiler');
    expect(Cli.parsearArgumentos(['--operacion=Venta']).operacion).toBe('venta');
    expect(Cli.parsearArgumentos(['--operacion', 'todas']).operacion).toBe('todas');
  });
  it('rechaza otra operación con un mensaje en español', () => {
    expect(() => Cli.parsearArgumentos(['--operacion', 'trueque'])).toThrow(/Operación no válida/);
  });
  it('acepta el tipo cuarto', () => {
    expect(Cli.parsearArgumentos(['--tipo', 'cuartos']).tipo).toBe('cuarto');
  });
  it('la ayuda describe la operación', () => {
    expect(Cli.textoAyuda()).toMatch(/--operacion/);
    expect(Cli.textoAyuda()).toMatch(/alquiler/);
  });
});
