/**
 * POST /api/agente y GET /api/agente/estado: los datos estructurados que la interfaz dibuja, el ajuste y el punto del mapa, y el modelo de lenguaje solo con clave.
 * Se llaman las rutas directamente, contra la base de pruebas.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvisoRecolectado } from '@geoverificador/dominio/avisos';
import { ingerirCorrida } from '@geoverificador/datos/avisos';
import { laBase } from '../lib/base.ts';
import { olvidarPesos } from '../lib/pesos.ts';
import { POST as agentePOST } from '../app/api/agente/route.ts';
import { GET as estadoGET } from '../app/api/agente/estado/route.ts';

const AHORA = new Date();
const aviso = (extra: Partial<AvisoRecolectado> = {}): AvisoRecolectado => ({
  fuente: 'urbania', id_fuente: 'ar-1', url: 'https://portal.example/inmueble/ar-1', titulo: 'Departamento de prueba en Yanahuara', tipo_inmueble: 'departamento', tipo_portal: 'Departamento',
  es_proyecto: false, precio: 400000, precio_max: null, moneda: 'PEN', area_total_m2: 90, area_construida_m2: 90, dormitorios: 3, dormitorios_max: null, banos: 2, estacionamientos: 1,
  distrito: 'YANAHUARA', zona: 'Yanahuara', direccion: null, lat: -16.3905, lon: -71.5435, fecha_publicacion: '2026-11-01', fecha_captura: AHORA.toISOString(), ...extra,
});
let ip = 0;
const agente = (cuerpo: unknown) => agentePOST(new Request('http://localhost/api/agente', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.9.0.${++ip}` }, body: JSON.stringify(cuerpo) }));
const estado = () => estadoGET(new Request('http://localhost/api/agente/estado', { headers: { 'x-forwarded-for': `10.8.0.${++ip}` } }));

beforeAll(async () => {
  process.env.DATABASE_URL = process.env.BASE_DE_PRUEBA;
  const base = await laBase();
  await base.consulta('DELETE FROM aviso');
  await base.consulta('DELETE FROM corrida_avisos');
  await ingerirCorrida(base, [aviso(), aviso({ id_fuente: 'ar-2', url: 'https://portal.example/inmueble/ar-2', titulo: 'Departamento sin ubicación', lat: null, lon: null })], { ahora: AHORA, fuentes: ['urbania'], tipoCambio: null });
});
afterAll(async () => (await laBase()).cerrar());
beforeEach(() => {
  process.env.AVISOS_PUBLICAR = 'todas';
});
afterEach(() => {
  delete process.env.AVISOS_PUBLICAR;
  delete process.env.GEMINI_API_KEY;
  vi.unstubAllGlobals();
});

describe('POST /api/agente: datos para dibujar la conversación', () => {
  it('una búsqueda trae lo entendido, las tarjetas, las sugerencias y la cobertura, y sigue trayendo lo de siempre', async () => {
    const j = await (await agente({ mensaje: 'quiero un aprtamente en Yanahuara cerca de un colegio' })).json();
    expect(j).toMatchObject({ tipo: 'resultado', modo: 'reglas' });
    expect(j.texto).toContain('https://portal.example/inmueble/ar-1');
    expect(j.titular).toContain('Entendí «aprtamente» como «apartamento»');
    expect(j.entendido.map((c: any) => c.clave)).toEqual(['tipo', 'distrito', 'criterio:colegio']);
    expect(j.entendido[0]).toMatchObject({ valor: 'Departamento', corregido: true });
    expect(j.entendido[2].quitar).toEqual({ accion: 'quitar_criterio', id: 'colegio' });
    expect(j.resultados.tarjetas).toHaveLength(2);
    expect(j.resultados.tarjetas[0].criterios[0]).toMatchObject({ etiqueta: 'Colegio', estado: expect.stringMatching(/cumple|no_cumple|sin_dato/) });
    expect(j.resultados.limites.length).toBeGreaterThan(0);
    expect(j.sugerencias.length).toBeGreaterThan(0);
    expect(j.cobertura).toMatchObject({ vigentes: 2, publicacionActiva: true });
    expect(j.estado.ultimosAvisos).toHaveLength(2);
  });

  it('un aviso sin coordenadas trae el punto representativo de su distrito (aproximado), y uno con coordenadas no lo trae', async () => {
    const j = await (await agente({ mensaje: 'quiero un departamento en Yanahuara' })).json();
    const conPunto = j.avisos.find((a: any) => a.lat !== null);
    const sinPunto = j.avisos.find((a: any) => a.lat === null);
    expect(conPunto.ubicacionAproximada).toBeNull();
    expect(sinPunto.ubicacionAproximada).toMatchObject({ distrito: 'YANAHUARA' });
    expect(Number.isFinite(sinPunto.ubicacionAproximada.lat) && Number.isFinite(sinPunto.ubicacionAproximada.lon)).toBe(true);
    // El punto del distrito no se hace pasar por el del aviso: las coordenadas del aviso siguen siendo nulas.
    expect([sinPunto.lat, sinPunto.lon]).toEqual([null, null]);
  });

  it('los filtros de la interfaz: venta o alquiler y el tipo (incluido el cuarto) llegan como ajustes y repiten la búsqueda', async () => {
    const base = await laBase();
    await ingerirCorrida(
      base,
      [
        aviso({ id_fuente: 'ar-alq-1', url: 'https://portal.example/inmueble/ar-alq-1', titulo: 'Departamento en alquiler en Yanahuara', operacion: 'alquiler', precio: 1500 }),
        aviso({ id_fuente: 'ar-alq-2', url: 'https://portal.example/inmueble/ar-alq-2', titulo: 'Cuarto en alquiler en Yanahuara', operacion: 'alquiler', tipo_inmueble: 'cuarto', tipo_portal: 'Habitación', precio: 600, lat: -16.3915, lon: -71.5445 }),
      ],
      { ahora: AHORA, fuentes: ['urbania'], tipoCambio: null },
    );
    try {
      const t1 = await (await agente({ mensaje: 'un departamento en Yanahuara' })).json();
      expect(t1.estado.consulta).toMatchObject({ operacion: null, tipo: 'departamento' });
      expect(t1.resultados.tarjetas.every((t: any) => t.operacion === 'venta')).toBe(true);
      const t2 = await (await agente({ mensaje: 'Ver alquileres', estado: t1.estado, ajuste: { accion: 'poner_operacion', valor: 'alquiler' } })).json();
      expect(t2.estado.consulta).toMatchObject({ operacion: 'alquiler', tipo: 'departamento' });
      expect(t2.resultados.tarjetas.map((t: any) => [t.titulo, t.operacion, t.precioTexto])).toEqual([['Departamento en alquiler en Yanahuara', 'alquiler', 'S/ 1 500 al mes']]);
      const t3 = await (await agente({ mensaje: 'Solo cuartos', estado: t2.estado, ajuste: { accion: 'poner_tipo', valor: 'cuarto' } })).json();
      expect(t3.resultados.tarjetas.map((t: any) => t.titulo)).toEqual(['Cuarto en alquiler en Yanahuara']);
      expect(t3.avisos).toHaveLength(1);
      const t4 = await (await agente({ mensaje: 'Cualquier tipo', estado: t3.estado, ajuste: { accion: 'poner_tipo', valor: 'cualquiera' } })).json();
      expect(t4.resultados.tarjetas).toHaveLength(2);
      expect(t4.estado.consulta).toMatchObject({ operacion: 'alquiler', tipo: null, tipoCualquiera: true });
      const t5 = await (await agente({ mensaje: 'Ver ventas', estado: t4.estado, ajuste: { accion: 'poner_operacion', valor: 'venta' } })).json();
      expect(t5.resultados.tarjetas).toHaveLength(2);
      expect(t5.resultados.tarjetas.every((t: any) => t.operacion === 'venta')).toBe(true);
    } finally {
      await base.consulta("DELETE FROM aviso WHERE id_fuente LIKE 'ar-alq-%'");
    }
  });

  it('un ajuste de operación inventado se ignora y no rompe nada', async () => {
    const r = await agente({ mensaje: 'hola', ajuste: { accion: 'poner_operacion', valor: 'trueque' } });
    expect(r.status).toBe(200);
    expect((await r.json()).tipo).toBe('info');
  });

  it('un ajuste tocado en la interfaz se aplica sobre el estado del turno anterior', async () => {
    const t1 = await (await agente({ mensaje: 'un departamento en Yanahuara cerca de un colegio' })).json();
    const t2 = await (await agente({ mensaje: 'Quitar colegio', estado: t1.estado, ajuste: { accion: 'quitar_criterio', id: 'colegio' } })).json();
    expect(t2.entendido.map((c: any) => c.clave)).toEqual(['tipo', 'distrito']);
    expect(t2.titular).toMatch(/Quité el criterio «Colegio»/);
  });

  it('el punto elegido en el mapa responde «¿qué hay en este punto?» con la ficha', async () => {
    const j = await (await agente({ mensaje: '¿qué hay en este punto?', punto: { lat: -16.39883, lon: -71.53697 } })).json();
    expect(j.tipo).toBe('info');
    expect(j.ficha.filas.find((f: any) => f.etiqueta === 'Salud')).toMatchObject({ fuente: expect.stringContaining('RENIPRESS') });
    const sin = await (await agente({ mensaje: '¿qué hay en este punto?', punto: { lat: 'x', lon: 1 } })).json();
    expect(sin.ficha).toBeNull();
  });

  it('un estado manipulado se ignora en vez de romper el turno', async () => {
    const r = await agente({ mensaje: 'hola', estado: { consulta: { criterios: 'no es una lista' }, pendiente: 7 } });
    expect(r.status).toBe(200);
    expect((await r.json()).tipo).toBe('info');
  });
});

describe('el modelo de lenguaje solo se usa con GEMINI_API_KEY', () => {
  const consulta = { mensaje: 'un departamento en Yanahuara' };

  it('sin clave no sale ninguna llamada al modelo', async () => {
    const llamada = vi.fn();
    vi.stubGlobal('fetch', llamada);
    const j = await (await agente(consulta)).json();
    expect(j.modo).toBe('reglas');
    expect(llamada).not.toHaveBeenCalled();
    expect((await (await estado()).json()).modelo).toBe(false);
  });

  it('con clave, el modelo escribe la frase de apertura y pasa la verificación; si falla, responde con reglas', async () => {
    process.env.GEMINI_API_KEY = 'clave-de-prueba';
    const llamada = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hay avisos de departamento en Yanahuara.' }] } }] }) }));
    vi.stubGlobal('fetch', llamada);
    const j = await (await agente(consulta)).json();
    expect(j.modo).toBe('modelo');
    expect(j.titular).toContain('Hay avisos de departamento en Yanahuara.');
    expect(j.texto).toContain('https://portal.example/inmueble/ar-1');
    const [url, init] = llamada.mock.calls[0] as unknown as [string, any];
    expect(url).toContain('generativelanguage.googleapis.com');
    expect(url).not.toContain('clave-de-prueba');
    expect(init.headers['x-goog-api-key']).toBe('clave-de-prueba');
    expect((await (await estado()).json()).modelo).toBe(true);

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('sin red'); }));
    const respaldo = await (await agente(consulta)).json();
    expect(respaldo.tipo).toBe('resultado');
    expect(respaldo.modo).toBe('reglas');
  });
});

describe('GET /api/agente/estado', () => {
  it('dice cuántos avisos hay, en qué distritos y de cuándo son', async () => {
    const r = await estado();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.cobertura).toMatchObject({ publicacionActiva: true, vigentes: 2, distritos: [{ nombre: 'YANAHUARA', total: 2 }] });
    expect(j.cobertura.ultimaVez).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('con la publicación apagada no cuenta ningún aviso', async () => {
    delete process.env.AVISOS_PUBLICAR;
    const j = await (await estado()).json();
    expect(j.cobertura).toMatchObject({ publicacionActiva: false, vigentes: 0, distritos: [] });
  });
});

describe('POST /api/agente: los anillos de servicio (ADR 0009)', () => {
  const PLAZA = { lat: -16.39883, lon: -71.53697, etiqueta: 'Plaza de Armas' };
  afterEach(() => {
    delete process.env.SEMAFORO_PESOS;
    olvidarPesos();
  });

  it('«muéstrame a 2 km» con un punto elegido mide el punto: la respuesta trae los anillos, los servicios para dibujar y el semáforo en el texto', async () => {
    const j = await (await agente({ mensaje: 'muéstrame a 2 km', punto: PLAZA })).json();
    expect(j.tipo).toBe('info');
    expect(j.estado.anillos).toEqual([2000]);
    expect(j.mapa.anillos).toEqual([2000]);
    expect(j.mapa.entorno.punto).toEqual({ lat: -16.39883, lon: -71.53697 });
    expect(j.mapa.entorno.servicios.length).toBeGreaterThan(0);
    expect(j.mapa.entorno.servicios[0]).toEqual({ id: expect.any(String), grupo: expect.any(String), nombre: expect.anything(), lat: expect.any(Number), lon: expect.any(Number), distanciaM: expect.any(Number) });
    expect(j.mapa.entorno.total).toBeGreaterThanOrEqual(j.mapa.entorno.servicios.length);
    expect(j.texto).toMatch(/sem[aá]foro/i);
    expect(j.texto).toMatch(/convenci[oó]n/i);
  });

  it('el estado que devuelve la ruta recuerda los anillos entre turnos y «vuelve a lo normal» los restablece', async () => {
    const t1 = await (await agente({ mensaje: 'anillos de 1 y 2 km' })).json();
    expect(t1.estado.anillos).toEqual([1000, 2000]);
    expect(t1.mapa.anillos).toEqual([1000, 2000]);
    expect(t1.mapa.entorno).toBeNull();
    const t2 = await (await agente({ mensaje: 'hola', estado: t1.estado })).json();
    expect(t2.estado.anillos).toEqual([1000, 2000]);
    expect(t2.mapa.anillos).toEqual([1000, 2000]);
    const t3 = await (await agente({ mensaje: 'vuelve a lo normal', estado: t2.estado, punto: PLAZA })).json();
    expect(t3.estado.anillos).toBeUndefined();
    expect(t3.mapa.anillos).toEqual([1000, 1500]);
    expect(t3.mapa.entorno.punto.lat).toBe(-16.39883);
  });

  it('una búsqueda de avisos conserva los anillos y no mide ningún punto', async () => {
    const t1 = await (await agente({ mensaje: 'solo 500 m' })).json();
    const t2 = await (await agente({ mensaje: 'quiero un aprtamente en Yanahuara', estado: t1.estado })).json();
    expect(t2.tipo).toBe('resultado');
    expect(t2.estado.anillos).toEqual([500]);
    expect(t2.mapa.anillos).toEqual([500]);
    expect(t2.mapa.entorno).toBeNull();
  });

  it('un estado manipulado con anillos fuera de los límites se acota y uno mal formado se descarta', async () => {
    const acotado = await (await agente({ mensaje: 'hola', estado: { consulta: null, pendiente: null, anillos: [20, 9000] } })).json();
    expect(acotado.estado.anillos).toEqual([100, 5000]);
    const malo = await (await agente({ mensaje: 'hola', estado: { consulta: null, pendiente: null, anillos: 'mucho' } })).json();
    expect(malo.estado.anillos).toBeUndefined();
    expect(malo.mapa.anillos).toEqual([1000, 1500]);
  });

  it('el ajuste de la interfaz fija los anillos y repite la medición del punto', async () => {
    const j = await (await agente({ mensaje: 'anillos', ajuste: { accion: 'poner_anillos', radios: [3000, 800] }, punto: PLAZA })).json();
    expect(j.estado.anillos).toEqual([800, 3000]);
    expect(j.mapa.anillos).toEqual([800, 3000]);
    expect(j.mapa.entorno).not.toBeNull();
  });

  it('el semáforo usa los pesos de SEMAFORO_PESOS', async () => {
    process.env.SEMAFORO_PESOS = '{"umbrales":{"verde":100,"ambar":99.9}}';
    olvidarPesos();
    const j = await (await agente({ mensaje: 'muéstrame a 1 km', punto: PLAZA })).json();
    expect(j.texto).toMatch(/Global: [\d,]+ % \((verde|ámbar|rojo)\)/);
    expect(j.texto).not.toMatch(/Global: 100 % \(verde\)/);
  });
});
