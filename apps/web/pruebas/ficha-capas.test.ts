import { describe, expect, it } from 'vitest';
import { CAPAS_DE_FICHA, capaActual } from '../lib/ficha-capas.ts';

const secciones = (...arriba: number[]) => CAPAS_DE_FICHA.map((c, i) => ({ id: c.id, arriba: arriba[i] }));

describe('capas de la ficha', () => {
  it('son las cuatro, en el orden de la ficha y con el texto de la barra', () => {
    expect(CAPAS_DE_FICHA.map((c) => c.texto)).toEqual(['En pocas palabras', 'Entorno', 'Por tema', 'Antes de decidir']);
  });
});

describe('capaActual', () => {
  it('al empezar, la primera; pasado el umbral, la última capa que ya llegó arriba', () => {
    expect(capaActual(secciones(0, 500, 1100, 1500), 80, false)).toBe(CAPAS_DE_FICHA[0].id);
    expect(capaActual(secciones(-420, 80, 680, 1080), 80, false)).toBe(CAPAS_DE_FICHA[1].id);
    expect(capaActual(secciones(-1000, -500, 70, 470), 80, false)).toBe(CAPAS_DE_FICHA[2].id);
  });
  it('mientras una capa no llega al umbral sigue siendo la anterior', () => {
    expect(capaActual(secciones(-300, 81, 700, 1100), 80, false)).toBe(CAPAS_DE_FICHA[0].id);
  });
  it('al llegar al final del desplazamiento la última capa cuenta como actual aunque no alcance el umbral', () => {
    expect(capaActual(secciones(-1500, -1000, -300, 300), 80, true)).toBe(CAPAS_DE_FICHA[3].id);
    expect(capaActual(secciones(-1500, -1000, -300, 300), 80, false)).toBe(CAPAS_DE_FICHA[2].id);
  });
  it('sin capas (la ficha aún no está armada) no hay actual', () => {
    expect(capaActual([], 80, false)).toBeNull();
  });
});
