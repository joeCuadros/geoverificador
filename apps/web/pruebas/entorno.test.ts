/**
 * GET /api/entorno: los anillos de servicio y el semáforo (ADR 0009). La ruta se llama directamente (sin servidor), contra la base de pruebas.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ANILLOS_POR_OMISION } from '@geoverificador/dominio/anillos';
import { GRUPOS_SERVICIO } from '@geoverificador/dominio/categorias-servicio';
import { pesosPorOmision } from '@geoverificador/dominio/semaforo';
import type { AvisoRecolectado } from '@geoverificador/dominio/avisos';
import { ingerirCorrida } from '@geoverificador/datos/avisos';
import { laBase } from '../lib/base.ts';
import { olvidarPesos } from '../lib/pesos.ts';
import { GET as entornoGET } from '../app/api/entorno/route.ts';

const AHORA = new Date();
const PLAZA = '?lat=-16.39883&lon=-71.53697';
const aviso = (extra: Partial<AvisoRecolectado> = {}): AvisoRecolectado => ({
  fuente: 'urbania', id_fuente: 'ent-1', url: 'https://portal.example/inmueble/ent-1', titulo: 'Departamento de prueba en Yanahuara', tipo_inmueble: 'departamento', tipo_portal: 'Departamento',
  es_proyecto: false, precio: 400000, precio_max: null, moneda: 'PEN', area_total_m2: 90, area_construida_m2: 90, dormitorios: 3, dormitorios_max: null, banos: 2, estacionamientos: 1,
  distrito: 'YANAHUARA', zona: 'Yanahuara', direccion: null, lat: -16.39883, lon: -71.53697, fecha_publicacion: '2026-11-01', fecha_captura: AHORA.toISOString(), ...extra,
});

let ip = 0;
const pedir = (consulta: string) => entornoGET(new Request(`http://localhost/api/entorno${consulta}`, { headers: { 'x-forwarded-for': `10.7.0.${++ip}` } }));
let idConUbicacion = 0;
let idSinUbicacion = 0;

beforeAll(async () => {
  process.env.DATABASE_URL = process.env.BASE_DE_PRUEBA;
  const base = await laBase();
  await base.consulta('DELETE FROM aviso');
  await base.consulta('DELETE FROM corrida_avisos');
  await ingerirCorrida(base, [aviso(), aviso({ id_fuente: 'ent-2', url: 'https://portal.example/inmueble/ent-2', lat: null, lon: null, titulo: 'Departamento sin ubicación' })], { ahora: AHORA, fuentes: ['urbania'], tipoCambio: null });
  idConUbicacion = Number((await base.consulta("SELECT id FROM aviso WHERE id_fuente = 'ent-1'"))[0].id);
  idSinUbicacion = Number((await base.consulta("SELECT id FROM aviso WHERE id_fuente = 'ent-2'"))[0].id);
});
afterAll(async () => {
  const base = await laBase();
  await base.consulta('DELETE FROM aviso');
  await base.consulta('DELETE FROM corrida_avisos');
  await base.cerrar();
});
beforeEach(() => {
  process.env.AVISOS_PUBLICAR = 'todas';
  olvidarPesos();
});
afterEach(() => {
  delete process.env.AVISOS_PUBLICAR;
  delete process.env.SEMAFORO_PESOS;
  olvidarPesos();
});

describe('GET /api/entorno por punto', () => {
  it('devuelve el entorno con los anillos por omisión, los conteos por grupo, el semáforo con sus pesos y la fuente de cada dato', async () => {
    const r = await pedir(PLAZA);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(Object.keys(j).sort()).toEqual(['aviso', 'cobertura', 'fuentes', 'metricas', 'peligros', 'pesos', 'punto', 'radios', 'semaforo', 'servicios']);
    expect(j.punto).toEqual({ lat: -16.39883, lon: -71.53697 });
    expect(j.radios).toEqual([...ANILLOS_POR_OMISION]);
    expect(j.aviso).toBeNull();
    expect(j.metricas.anillos).toHaveLength(2);
    expect(j.metricas.anillos[1].total).toBe(j.servicios.length);
    expect(j.metricas.anillos[1].total).toBeGreaterThanOrEqual(j.metricas.anillos[0].total);
    for (const g of GRUPOS_SERVICIO) {
      expect(j.metricas.anillos[0].porGrupo[g.id], g.id).toMatchObject({ n: expect.any(Number), pct: expect.any(Number) });
      expect(j.cobertura[g.id], g.id).toHaveProperty('presente');
    }
    expect(['verde', 'ambar', 'rojo']).toContain(j.semaforo.global.nivel);
    expect(j.semaforo.radios).toEqual(j.radios);
    expect(j.pesos).toEqual(pesosPorOmision);
    expect(j.semaforo.pesos).toEqual(pesosPorOmision);
    expect(j.pesos.nota).toMatch(/convenci[oó]n/i);
    const ids = new Set<string>([...j.servicios, ...j.peligros].map((x: any) => x.fuenteId).filter(Boolean));
    expect(ids.size).toBeGreaterThan(0);
    for (const id of ids) expect(j.fuentes[id], id).toMatchObject({ nombre: expect.any(String) });
  });

  it('los servicios vienen del más cercano al más lejano y ninguno pasa del anillo exterior', async () => {
    const j = await (await pedir(`${PLAZA}&radios=500,2000`)).json();
    expect(j.radios).toEqual([500, 2000]);
    const d = j.servicios.map((s: any) => s.distanciaM);
    expect(d).toEqual([...d].sort((a: number, b: number) => a - b));
    expect(d.every((x: number) => x <= 2000)).toBe(true);
    expect(j.metricas.anillos[0].total).toBe(d.filter((x: number) => x <= 500).length);
  });

  it('normaliza los radios (los acota, ordena y quita repetidos) y dice los que usó', async () => {
    expect((await (await pedir(`${PLAZA}&radios=1500,1000,1500`)).json()).radios).toEqual([1000, 1500]);
    expect((await (await pedir(`${PLAZA}&radios=10`)).json()).radios).toEqual([100]);
    expect((await (await pedir(`${PLAZA}&radios=1000,2000,3000,4000`)).json()).radios).toEqual([1000, 2000, 3000]);
  });

  it.each([
    ['sin parámetros', ''],
    ['sin longitud', '?lat=-16.4'],
    ['con texto', '?lat=abc&lon=-71.5'],
  ])('responde 400 y dice qué falta (%s)', async (_n, consulta) => {
    const r = await pedir(consulta);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/lat y lon/i);
  });

  it('responde 400 para un punto fuera de Arequipa', async () => {
    const r = await pedir('?lat=-12.0464&lon=-77.0428');
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/fuera de Arequipa/i);
  });

  it.each([['abc'], ['1000,xx'], ['-5'], ['0'], ['1km']])('responde 400 si los radios no son metros (%s)', async (radios) => {
    const r = await pedir(`${PLAZA}&radios=${radios}`);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/radios/);
  });

  it('usa los pesos que cambia SEMAFORO_PESOS y, si están mal, los de por omisión sin tumbar la ruta', async () => {
    process.env.SEMAFORO_PESOS = '{"umbrales":{"verde":99,"ambar":98}}';
    olvidarPesos();
    expect((await (await pedir(PLAZA)).json()).pesos.umbrales).toEqual({ verde: 99, ambar: 98 });
    process.env.SEMAFORO_PESOS = '{roto';
    olvidarPesos();
    const r = await pedir(PLAZA);
    expect(r.status).toBe(200);
    expect((await r.json()).pesos).toEqual(pesosPorOmision);
  });
});

describe('GET /api/entorno por aviso', () => {
  it('mide alrededor de la ubicación del aviso y dice cuál es', async () => {
    const r = await pedir(`?aviso=${idConUbicacion}&radios=1000`);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.aviso).toEqual({ id: idConUbicacion, titulo: 'Departamento de prueba en Yanahuara', url: 'https://portal.example/inmueble/ent-1' });
    expect(j.punto).toEqual({ lat: -16.39883, lon: -71.53697 });
    expect(j.radios).toEqual([1000]);
    expect(j.servicios.length).toBeGreaterThan(0);
  });

  it('ADR 0002: si la publicación no está activada, el aviso no existe para la API', async () => {
    delete process.env.AVISOS_PUBLICAR;
    const r = await pedir(`?aviso=${idConUbicacion}`);
    expect(r.status).toBe(404);
  });

  it('un aviso que no existe da 404; sin ubicación, 422; un número que no es un número, 400', async () => {
    expect((await pedir('?aviso=999999999')).status).toBe(404);
    const sinUbicacion = await pedir(`?aviso=${idSinUbicacion}`);
    expect(sinUbicacion.status).toBe(422);
    expect((await sinUbicacion.json()).error).toMatch(/ubicaci[oó]n/i);
    for (const malo of ['abc', '0', '-3', '1.5', '']) expect((await pedir(`?aviso=${malo}`)).status, malo).toBe(400);
  });

  it('no se puede pedir un aviso y un punto a la vez', async () => {
    const r = await pedir(`${PLAZA}&aviso=${idConUbicacion}`);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/aviso o un punto/i);
  });

  it('los radios mal escritos también se rechazan al pedir un aviso', async () => {
    expect((await pedir(`?aviso=${idConUbicacion}&radios=xx`)).status).toBe(400);
  });
});
