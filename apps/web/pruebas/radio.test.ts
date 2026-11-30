import { describe, expect, it } from 'vitest';
import { LIMITES_ANILLOS } from '@geoverificador/dominio/anillos';
import { etiquetaDeRadio, leerRadios, radioValido } from '../lib/radio.ts';

describe('etiquetaDeRadio', () => {
  it('escribe la distancia como la dice el chat: metros hasta 999 y kilómetros con coma decimal después', () => {
    expect(etiquetaDeRadio(150)).toBe('150 m');
    expect(etiquetaDeRadio(800)).toBe('800 m');
    expect(etiquetaDeRadio(1500)).toBe('1,5 km');
    expect(etiquetaDeRadio(3000)).toBe('3,0 km');
    expect(etiquetaDeRadio(10_000)).toBe('10,0 km');
  });

  it('redondea los metros enteros y los kilómetros a un decimal', () => {
    expect(etiquetaDeRadio(149.6)).toBe('150 m');
    expect(etiquetaDeRadio(1549)).toBe('1,5 km');
  });
});

describe('radioValido', () => {
  it('solo acepta números finitos y positivos', () => {
    expect(radioValido(1500)).toBe(true);
    for (const x of [0, -1, NaN, Infinity, '1500', null, undefined]) expect(radioValido(x), String(x)).toBe(false);
  });
});

describe('leerRadios', () => {
  const leer = (consulta: string) => leerRadios(new URLSearchParams(consulta));

  it('sin el parámetro usa los anillos por omisión (1 km y 1,5 km)', () => {
    expect(leer('')).toEqual({ ok: true, radios: [1000, 1500] });
    expect(leer('radios=')).toEqual({ ok: true, radios: [1000, 1500] });
  });

  it('lee radios en metros separados por coma, los ordena y quita repetidos', () => {
    expect(leer('radios=1000,1500')).toEqual({ ok: true, radios: [1000, 1500] });
    expect(leer('radios=2000')).toEqual({ ok: true, radios: [2000] });
    expect(leer('radios=1500,1000,1500')).toEqual({ ok: true, radios: [1000, 1500] });
    expect(leer('radios=500;1000 2000')).toEqual({ ok: true, radios: [500, 1000, 2000] });
  });

  it('acota cada radio a los límites del dominio y conserva solo los tres más cercanos', () => {
    expect(leer('radios=50')).toEqual({ ok: true, radios: [LIMITES_ANILLOS.minM] });
    expect(leer('radios=9000')).toEqual({ ok: true, radios: [LIMITES_ANILLOS.maxM] });
    expect(leer('radios=1000,2000,3000,4000')).toEqual({ ok: true, radios: [1000, 2000, 3000] });
  });

  it('une el parámetro repetido', () => {
    expect(leer('radios=1000&radios=2000')).toEqual({ ok: true, radios: [1000, 2000] });
  });

  it.each([['radios=abc'], ['radios=1000,xx'], ['radios=-5'], ['radios=0'], ['radios=1e9999'], ['radios=1km']])('rechaza lo que no es una lista de metros (%s)', (consulta) => {
    const r = leer(consulta);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(/radios/);
  });
});
