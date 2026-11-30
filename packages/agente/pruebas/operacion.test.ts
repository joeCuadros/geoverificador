/**
 * Venta o alquiler, y el tipo «cuarto»: cómo se entiende lo que la persona dice, cómo se cambia con un toque (los filtros de la interfaz) y qué devuelve la
 * búsqueda contra la base de pruebas. Un alquiler lleva el precio MENSUAL: su tope nunca se compara con el precio de una venta.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AvisoRecolectado } from '@geoverificador/dominio/avisos';
import type { Base } from '@geoverificador/datos/cliente';
import { guardarTipoCambio, ingerirCorrida } from '@geoverificador/datos/avisos';
import { baseDePrueba } from '../../datos/pruebas/apoyo.ts';
import { ESTADO_INICIAL, responder } from '../src/agente.ts';
import { interpretar, loQueFalta } from '../src/consulta.ts';
import { aplicarAjuste, ESQUEMA_AJUSTE, entender } from '../src/dialogo.ts';
import { olvidarMemoria } from '../src/herramientas.ts';

const DISTRITOS = ['CAYMA', 'YANAHUARA', 'CERRO COLORADO', 'AREQUIPA'];
const HOY = '2026-11-12';
const DIA = new Date('2026-11-12T10:00:00.000Z');

describe('interpretar: operación', () => {
  it.each([
    ['un departamento en alquiler en Cayma', 'alquiler'],
    ['quiero alquilar una casa', 'alquiler'],
    ['busco un cuarto en arriendo', 'alquiler'],
    ['departamento para rentar en Yanahuara', 'alquiler'],
    ['un departamento en venta en Cayma', 'venta'],
    ['quiero comprar una casa en Cayma', 'venta'],
  ])('«%s» es %s', (frase, operacion) => {
    expect(interpretar(frase, { distritos: DISTRITOS }).operacion).toBe(operacion);
  });

  it('si no dice nada, la operación queda sin dato (se busca venta) y si dice las dos no se adivina', () => {
    expect(interpretar('un departamento en Cayma', { distritos: DISTRITOS }).operacion).toBeNull();
    expect(interpretar('un departamento en venta o alquiler', { distritos: DISTRITOS }).operacion).toBeNull();
  });

  it('«alquiler» solo ya es una búsqueda de avisos', () => {
    const c = interpretar('alquiler en Cayma', { distritos: DISTRITOS });
    expect(c.intencion).toBe('buscar_avisos');
    expect(c.distrito).toBe('CAYMA');
  });

  it('el tope de un alquiler puede ser de tres cifras: es la renta mensual', () => {
    const c = interpretar('un cuarto en alquiler hasta 800 soles', { distritos: DISTRITOS });
    expect(c).toMatchObject({ tipo: 'cuarto', operacion: 'alquiler', precioMax: 800, moneda: 'PEN' });
  });

  it('las 200 m² de un terreno no se toman por un tope de alquiler', () => {
    const c = interpretar('un terreno en alquiler de 200 m2', { distritos: DISTRITOS });
    expect(c.precioMax).toBeNull();
    expect(c.areaMinM2).toBe(200);
  });
});

describe('interpretar: cuarto', () => {
  it('cuarto y habitación son el tipo cuarto, sin decir que no hay avisos de alquiler', () => {
    for (const frase of ['un cuarto en Cayma', 'busco una habitación', 'cuartos en alquiler', 'una habitacion cerca de la UNSA']) {
      const c = interpretar(frase, { distritos: DISTRITOS });
      expect(c.tipo).toBe('cuarto');
      expect(c.noDisponible).toEqual([]);
    }
  });

  it('«3 habitaciones» o «2 cuartos» son dormitorios, no el tipo', () => {
    const casa = interpretar('una casa de 3 habitaciones en Cayma', { distritos: DISTRITOS });
    expect(casa).toMatchObject({ tipo: 'casa', dormitoriosMin: 3 });
    const dep = interpretar('un departamento con 2 cuartos', { distritos: DISTRITOS });
    expect(dep).toMatchObject({ tipo: 'departamento', dormitoriosMin: 2 });
  });

  it('hablar del «cuarto» aviso de la lista no cambia el tipo al comparar', () => {
    expect(interpretar('compara el segundo y el cuarto', { distritos: DISTRITOS }).tipo).toBeNull();
  });

  it('un cuarto sin más datos pregunta el tipo solo si no se dijo', () => {
    expect(loQueFalta(interpretar('un cuarto en alquiler', { distritos: DISTRITOS }))).toBeNull();
    expect(loQueFalta(interpretar('algo en alquiler en Cayma', { distritos: DISTRITOS }))).toBe('tipo');
  });
});

describe('entender: seguimientos de operación', () => {
  const previa = () => interpretar('un departamento en Cayma hasta 400 mil soles', { distritos: DISTRITOS });

  it('«cambia a alquiler» cambia la operación, conserva lo demás y quita el tope de precio (era de venta)', () => {
    const e = entender('cambia a alquiler', { distritos: DISTRITOS, previa: previa() });
    expect(e.acto).toBe('seguimiento');
    expect(e.consulta).toMatchObject({ tipo: 'departamento', distrito: 'CAYMA', operacion: 'alquiler', precioMax: null, moneda: null });
    expect(e.cambios).toEqual(expect.arrayContaining(['operacion', 'precio']));
  });

  it('«mejor en alquiler hasta 1500 soles» pone el tope nuevo y lo conserva', () => {
    const e = entender('mejor en alquiler hasta 1500 soles', { distritos: DISTRITOS, previa: previa() });
    expect(e.consulta).toMatchObject({ operacion: 'alquiler', precioMax: 1500, moneda: 'PEN' });
  });

  it('repetir la misma operación no toca el tope', () => {
    const alquiler = interpretar('un departamento en alquiler en Cayma hasta 1500 soles', { distritos: DISTRITOS });
    const e = entender('y en alquiler', { distritos: DISTRITOS, previa: alquiler });
    expect(e.consulta).toMatchObject({ operacion: 'alquiler', precioMax: 1500 });
  });

  it('«más barato» en un alquiler redondea de 50 en 50, no de 5 000 en 5 000', () => {
    const alquiler = interpretar('un departamento en alquiler en Cayma hasta 1500 soles', { distritos: DISTRITOS });
    const e = entender('más barato', { distritos: DISTRITOS, previa: alquiler });
    expect(e.consulta.precioMax).toBe(1200);
  });

  it('una frase completa («un cuarto en alquiler») empieza una búsqueda nueva', () => {
    const e = entender('un cuarto en alquiler en Yanahuara', { distritos: DISTRITOS, previa: previa() });
    expect(e.acto).toBe('busqueda');
    expect(e.consulta).toMatchObject({ tipo: 'cuarto', operacion: 'alquiler', distrito: 'YANAHUARA', precioMax: null });
  });

  it('corrige una errata de «alquiler»', () => {
    const e = entender('un cuarto en alquiller', { distritos: DISTRITOS });
    expect(e.consulta.operacion).toBe('alquiler');
  });
});

describe('ajustes de la interfaz', () => {
  it('el esquema acepta poner_operacion y el tipo cuarto, y rechaza otras cosas', () => {
    expect(ESQUEMA_AJUSTE.safeParse({ accion: 'poner_operacion', valor: 'alquiler' }).success).toBe(true);
    expect(ESQUEMA_AJUSTE.safeParse({ accion: 'poner_tipo', valor: 'cuarto' }).success).toBe(true);
    expect(ESQUEMA_AJUSTE.safeParse({ accion: 'poner_operacion', valor: 'trueque' }).success).toBe(false);
  });

  it('poner_operacion sin búsqueda previa busca de cualquier tipo, en vez de preguntar', () => {
    const c = aplicarAjuste(null, { accion: 'poner_operacion', valor: 'alquiler' }, DISTRITOS)!;
    expect(c).toMatchObject({ intencion: 'buscar_avisos', operacion: 'alquiler', tipo: null, tipoCualquiera: true });
    expect(loQueFalta(c)).toBeNull();
  });

  it('cambiar de operación quita el tope de precio; ponerla igual lo deja', () => {
    const previa = interpretar('un departamento en alquiler hasta 1500 soles', { distritos: DISTRITOS });
    expect(aplicarAjuste(previa, { accion: 'poner_operacion', valor: 'alquiler' }, DISTRITOS)).toMatchObject({ precioMax: 1500 });
    expect(aplicarAjuste(previa, { accion: 'poner_operacion', valor: 'venta' }, DISTRITOS)).toMatchObject({ operacion: 'venta', precioMax: null, moneda: null });
  });

  it('poner_tipo cuarto', () => {
    expect(aplicarAjuste(null, { accion: 'poner_tipo', valor: 'cuarto' }, DISTRITOS)).toMatchObject({ tipo: 'cuarto', tipoCualquiera: false });
  });
});

describe('la conversación con alquileres', () => {
  let base: Base;
  const ctx = () => ({ base, hoy: HOY, publicar: 'todas' as const });
  let n = 0;
  const aviso = (extra: Partial<AvisoRecolectado>): AvisoRecolectado => ({
    fuente: 'urbania', id_fuente: `op-${++n}`, url: `https://urbania.pe/inmueble/op-${n}`, titulo: `Aviso ${n}`, tipo_inmueble: 'departamento', tipo_portal: 'Departamento', es_proyecto: false,
    precio: 400000, precio_max: null, moneda: 'PEN', area_total_m2: 90, area_construida_m2: 90, dormitorios: 3, dormitorios_max: null, banos: 2, estacionamientos: 1, distrito: 'YANAHUARA', zona: 'Yanahuara',
    direccion: null, lat: -16.3905, lon: -71.5435, fecha_publicacion: '2026-11-01', fecha_captura: DIA.toISOString(), ...extra,
  });

  beforeAll(async () => {
    olvidarMemoria();
    base = await baseDePrueba();
    await base.consulta('DELETE FROM aviso');
    await base.consulta('DELETE FROM corrida_avisos');
    await guardarTipoCambio(base, { fecha: HOY, venta: 3.75, fuente: 'doble de prueba' });
    await ingerirCorrida(
      base,
      [
        aviso({ titulo: 'Venta Yanahuara', precio: 400000 }),
        aviso({ titulo: 'Alquiler departamento', operacion: 'alquiler', precio: 1500, lat: -16.3915, lon: -71.5445 }),
        aviso({ titulo: 'Alquiler casa', operacion: 'alquiler', tipo_inmueble: 'casa', precio: 2500, lat: -16.3925, lon: -71.5455 }),
        aviso({ titulo: 'Cuarto amoblado', operacion: 'alquiler', tipo_inmueble: 'cuarto', tipo_portal: 'Habitación', precio: 600, area_total_m2: 14, area_construida_m2: 14, dormitorios: 1, lat: -16.3935, lon: -71.5465 }),
      ],
      { ahora: DIA, fuentes: ['urbania'], tipoCambio: { fecha: HOY, venta: 3.75, fuente: 'doble de prueba' } },
    );
  });
  afterAll(() => base?.cerrar());

  const titulos = (r: Awaited<ReturnType<typeof responder>>) => (r.resultados?.tarjetas ?? []).map((t) => t.titulo).sort();

  it('sin decir la operación se busca venta (nunca se mezclan precios de venta con rentas)', async () => {
    const r = await responder('un departamento en Yanahuara', ESTADO_INICIAL, ctx());
    expect(titulos(r)).toEqual(['Venta Yanahuara']);
  });

  it('«un cuarto en alquiler» devuelve el cuarto, con la renta por mes', async () => {
    const r = await responder('un cuarto en alquiler en Yanahuara', ESTADO_INICIAL, ctx());
    expect(r.tipo).toBe('resultado');
    expect(titulos(r)).toEqual(['Cuarto amoblado']);
    expect(r.resultados!.tarjetas[0]).toMatchObject({ operacion: 'alquiler', tipo: 'cuarto' });
    expect(r.resultados!.tarjetas[0].precioTexto).toMatch(/S\/ 600 al mes/);
    expect(r.entendido.find((c) => c.clave === 'operacion')).toMatchObject({ valor: 'Alquiler' });
    expect(r.titular).not.toMatch(/solo hay avisos de venta/i);
  });

  it('el tope de precio de un alquiler se aplica a la renta mensual', async () => {
    const barato = await responder('un departamento en alquiler hasta 1000 soles', ESTADO_INICIAL, ctx());
    expect(barato.tipo).toBe('vacio');
    const alcanza = await responder('un departamento en alquiler hasta 1600 soles', ESTADO_INICIAL, ctx());
    expect(titulos(alcanza)).toEqual(['Alquiler departamento']);
  });

  it('«cambia a alquiler» sobre una búsqueda de venta repite la búsqueda en alquiler y dice que quitó el tope', async () => {
    const t1 = await responder('un departamento en Yanahuara hasta 450 mil soles', ESTADO_INICIAL, ctx());
    expect(titulos(t1)).toEqual(['Venta Yanahuara']);
    const t2 = await responder('cambia a alquiler', t1.estado, ctx());
    expect(t2.consulta).toMatchObject({ operacion: 'alquiler', tipo: 'departamento', precioMax: null });
    expect(titulos(t2)).toEqual(['Alquiler departamento']);
    expect(t2.titular).toMatch(/alquiler/i);
    expect(t2.titular).toMatch(/tope de precio/);
  });

  it('el ajuste de la interfaz cambia la operación y el tipo y la búsqueda se repite', async () => {
    const t1 = await responder('un departamento en Yanahuara', ESTADO_INICIAL, ctx());
    const t2 = await responder('Alquiler', t1.estado, ctx(), null, { ajuste: { accion: 'poner_operacion', valor: 'alquiler' } });
    expect(titulos(t2)).toEqual(['Alquiler departamento']);
    const t3 = await responder('Cuarto', t2.estado, ctx(), null, { ajuste: { accion: 'poner_tipo', valor: 'cuarto' } });
    expect(titulos(t3)).toEqual(['Cuarto amoblado']);
    const t4 = await responder('Cualquier tipo', t3.estado, ctx(), null, { ajuste: { accion: 'poner_tipo', valor: 'cualquiera' } });
    expect(titulos(t4)).toEqual(['Alquiler casa', 'Alquiler departamento', 'Cuarto amoblado']);
  });

  it('el ajuste de operación sin búsqueda previa muestra los alquileres de cualquier tipo', async () => {
    const r = await responder('Alquiler', ESTADO_INICIAL, ctx(), null, { ajuste: { accion: 'poner_operacion', valor: 'alquiler' } });
    expect(r.tipo).toBe('resultado');
    expect(titulos(r)).toEqual(['Alquiler casa', 'Alquiler departamento', 'Cuarto amoblado']);
  });

  it('sin alquileres que cumplan, lo dice y ofrece cambiar de operación', async () => {
    const r = await responder('una casa en alquiler hasta 500 soles', ESTADO_INICIAL, ctx());
    expect(r.tipo).toBe('vacio');
    expect(r.titular).toMatch(/alquiler/i);
  });

  it('el saludo cuenta los avisos de venta y de alquiler por separado', async () => {
    const r = await responder('hola', ESTADO_INICIAL, ctx());
    expect(r.cobertura?.operaciones).toEqual(expect.arrayContaining([{ operacion: 'venta', total: 1 }, { operacion: 'alquiler', total: 3 }]));
    expect(r.titular).toMatch(/1 de venta y 3 de alquiler/);
    expect(r.texto).toContain('Puedo buscar avisos de venta y de alquiler en Arequipa');
  });

  it('el estado de un cliente con una operación inventada se descarta y empieza de cero', async () => {
    const r = await responder('hola', { consulta: { intencion: 'buscar_avisos', operacion: 'trueque' } }, ctx());
    expect(r.estado.consulta).toBeNull();
  });
});
