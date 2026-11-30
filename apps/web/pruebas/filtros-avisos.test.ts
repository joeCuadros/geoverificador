import { describe, expect, it } from 'vitest';
import { ESQUEMA_AJUSTE } from '@geoverificador/agente/dialogo';
import { OPERACIONES_FILTRO, TIPOS_FILTRO, envioDeOperacion, envioDeTipo, filtrosDeConsulta } from '../app/componentes/filtros-avisos.ts';

/** La barra de filtros de avisos (Venta o Alquiler; Casa, Cuarto, Departamento): lo que muestra sale de la consulta y lo que envía es un ajuste que el servidor acepta. */
describe('filtrosDeConsulta', () => {
  it('sin búsqueda se muestra Venta y ningún tipo', () => {
    expect(filtrosDeConsulta(null)).toEqual({ operacion: 'venta', tipo: null });
    expect(filtrosDeConsulta(undefined)).toEqual({ operacion: 'venta', tipo: null });
  });

  it('lee la operación y el tipo de la consulta; sin operación dicha, venta', () => {
    expect(filtrosDeConsulta({ operacion: 'alquiler', tipo: 'cuarto' })).toEqual({ operacion: 'alquiler', tipo: 'cuarto' });
    expect(filtrosDeConsulta({ operacion: null, tipo: 'casa' })).toEqual({ operacion: 'venta', tipo: 'casa' });
  });

  it('«cualquier tipo» no marca ningún tipo', () => {
    expect(filtrosDeConsulta({ operacion: 'venta', tipo: null })).toEqual({ operacion: 'venta', tipo: null });
  });
});

describe('opciones de la barra', () => {
  it('Venta y Alquiler; Casa, Cuarto y Departamento, con una etiqueta legible', () => {
    expect(OPERACIONES_FILTRO.map((o) => [o.valor, o.etiqueta])).toEqual([['venta', 'Venta'], ['alquiler', 'Alquiler']]);
    expect(TIPOS_FILTRO.map((t) => [t.valor, t.etiqueta])).toEqual([['casa', 'Casa'], ['cuarto', 'Cuarto'], ['departamento', 'Departamento']]);
  });
});

describe('lo que envía cada control', () => {
  it('elegir una operación envía poner_operacion', () => {
    const e = envioDeOperacion('alquiler');
    expect(e.ajuste).toEqual({ accion: 'poner_operacion', valor: 'alquiler' });
    expect(e.mensaje).toBeTruthy();
  });

  it('tocar un tipo lo pone; tocar el tipo ya elegido lo quita (cualquier tipo)', () => {
    expect(envioDeTipo('cuarto', null).ajuste).toEqual({ accion: 'poner_tipo', valor: 'cuarto' });
    expect(envioDeTipo('cuarto', 'casa').ajuste).toEqual({ accion: 'poner_tipo', valor: 'cuarto' });
    expect(envioDeTipo('cuarto', 'cuarto').ajuste).toEqual({ accion: 'poner_tipo', valor: 'cualquiera' });
  });

  it('todo lo que envía lo acepta el esquema de ajustes del servidor', () => {
    for (const o of OPERACIONES_FILTRO) expect(ESQUEMA_AJUSTE.safeParse(envioDeOperacion(o.valor).ajuste).success).toBe(true);
    for (const t of TIPOS_FILTRO) for (const actual of [null, t.valor]) expect(ESQUEMA_AJUSTE.safeParse(envioDeTipo(t.valor, actual).ajuste).success).toBe(true);
  });
});
