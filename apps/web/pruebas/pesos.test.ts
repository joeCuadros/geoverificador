import { afterEach, describe, expect, it, vi } from 'vitest';
import { pesosPorOmision } from '@geoverificador/dominio/semaforo';
import { cargarPesos, losPesos, olvidarPesos } from '../lib/pesos.ts';

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.SEMAFORO_PESOS;
  olvidarPesos();
});

describe('cargarPesos', () => {
  it('sin la variable usa los pesos de convención del proyecto', () => {
    expect(cargarPesos(undefined)).toEqual(pesosPorOmision);
    expect(cargarPesos('   ')).toEqual(pesosPorOmision);
  });

  it('un JSON parcial se combina sobre los de por omisión (cambiar un peso conserva su meta)', () => {
    const p = cargarPesos('{"grupos":{"salud":{"peso":5}}}');
    expect(p.grupos.salud?.peso).toBe(5);
    expect(p.grupos.salud?.meta).toBe(pesosPorOmision.grupos.salud?.meta);
    expect(p.pesoPorAnillo).toEqual(pesosPorOmision.pesoPorAnillo);
  });

  it('un valor que no empieza por «{» es la ruta de un archivo con el JSON', () => {
    const leer = vi.fn(() => '{"umbrales":{"verde":80,"ambar":40}}');
    const p = cargarPesos('./config/pesos.json', leer);
    expect(leer).toHaveBeenCalledWith('./config/pesos.json');
    expect(p.umbrales).toEqual({ verde: 80, ambar: 40 });
  });

  it('un JSON roto, unos pesos inválidos o un archivo ilegible no tumban nada: se avisa en el registro y se usan los de por omisión', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(cargarPesos('{roto')).toEqual(pesosPorOmision);
    expect(cargarPesos('{"umbrales":{"verde":10,"ambar":50}}')).toEqual(pesosPorOmision);
    expect(
      cargarPesos('no-existe.json', () => {
        throw new Error('ENOENT');
      }),
    ).toEqual(pesosPorOmision);
    expect(error).toHaveBeenCalledTimes(3);
    expect(String(error.mock.calls[0][0])).toMatch(/SEMAFORO_PESOS/);
  });
});

describe('losPesos', () => {
  it('lee la variable de entorno una sola vez por proceso', () => {
    process.env.SEMAFORO_PESOS = '{"umbrales":{"verde":90,"ambar":50}}';
    expect(losPesos().umbrales.verde).toBe(90);
    process.env.SEMAFORO_PESOS = '{"umbrales":{"verde":70,"ambar":30}}';
    expect(losPesos().umbrales.verde).toBe(90);
    olvidarPesos();
    expect(losPesos().umbrales.verde).toBe(70);
  });
});
