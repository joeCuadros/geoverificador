import { describe, expect, it } from 'vitest';
import { ANILLOS_POR_OMISION, LIMITES_ANILLOS, asignarAnillo, coberturaPorGrupo, metricasPorAnillo, normalizarAnillos, type ServicioCercano } from '../src/anillos.ts';
import { CATEGORIAS_RESPALDO, CATEGORIA_PARADERO, GRUPOS_SERVICIO, grupoDeCategoria, type GrupoServicio } from '../src/categorias-servicio.ts';

let n = 0;
const servicio = (grupo: GrupoServicio, distanciaM: number, extra: Partial<ServicioCercano> = {}): ServicioCercano => ({
  id: `s${++n}`,
  categoria: 'salud',
  grupo,
  nombre: null,
  lat: -16.4,
  lon: -71.5,
  distanciaM,
  ...extra,
});

describe('categorías de servicio', () => {
  it('cada categoría cruda del catálogo pertenece a un único grupo', () => {
    const vistas = new Map<string, GrupoServicio>();
    for (const g of GRUPOS_SERVICIO) {
      for (const c of g.categorias) {
        expect(vistas.has(c), `la categoría ${c} está en dos grupos`).toBe(false);
        vistas.set(c, g.id);
      }
    }
  });
  it('agrupa las categorías crudas con etiquetas en español', () => {
    expect(grupoDeCategoria('salud')).toBe('salud');
    expect(grupoDeCategoria('salud_osm')).toBe('salud');
    expect(grupoDeCategoria('educacion')).toBe('educacion');
    expect(grupoDeCategoria('educacion_osm')).toBe('educacion');
    expect(grupoDeCategoria('educacion_superior')).toBe('educacion');
    expect(grupoDeCategoria('transporte')).toBe('transporte');
    expect(grupoDeCategoria(CATEGORIA_PARADERO)).toBe('transporte');
    expect(grupoDeCategoria('mercados')).toBe('abastecimiento');
    expect(grupoDeCategoria('supermercados')).toBe('abastecimiento');
    expect(grupoDeCategoria('malls')).toBe('compras');
    expect(grupoDeCategoria('comida_fuera')).toBe('comida');
    expect(grupoDeCategoria('inventada')).toBeNull();
    for (const g of GRUPOS_SERVICIO) expect(g.etiqueta.length).toBeGreaterThan(2);
  });
  it('los consultorios son un grupo aparte: no cuentan como «salud cerca» (PRODUCT.md)', () => {
    expect(grupoDeCategoria('consultorios')).toBe('consultorios');
    expect(grupoDeCategoria('consultorios')).not.toBe(grupoDeCategoria('salud'));
  });
  it('las categorías de respaldo de OpenStreetMap apuntan a su categoría oficial', () => {
    expect(CATEGORIAS_RESPALDO).toEqual({ salud_osm: 'salud', educacion_osm: 'educacion' });
  });
});

describe('normalizarAnillos', () => {
  it('por omisión son 1 km y 1,5 km', () => {
    expect([...ANILLOS_POR_OMISION]).toEqual([1000, 1500]);
    expect(normalizarAnillos(undefined)).toEqual([1000, 1500]);
  });
  it('ordena de menor a mayor y quita repetidos', () => {
    expect(normalizarAnillos([1500, 500, 1500, 500])).toEqual([500, 1500]);
  });
  it('acota cada radio entre 100 m y 5 000 m', () => {
    expect(normalizarAnillos([10, 90000])).toEqual([100, 5000]);
    expect(normalizarAnillos([50, 100])).toEqual([100]);
    expect(LIMITES_ANILLOS).toMatchObject({ minM: 100, maxM: 5000, maxAnillos: 3 });
  });
  it('admite como máximo 3 anillos: conserva los más cercanos', () => {
    expect(normalizarAnillos([400, 800, 1200, 1600, 2000])).toEqual([400, 800, 1200]);
  });
  it('redondea a metros enteros y acepta números escritos como texto', () => {
    expect(normalizarAnillos([1000.4, '2000'])).toEqual([1000, 2000]);
  });
  it('vuelve a los valores por omisión si no queda ningún radio válido', () => {
    for (const malo of [[], null, 'mil', 7, [Number.NaN, -3, 0, 'x', null], {}]) expect(normalizarAnillos(malo)).toEqual([1000, 1500]);
  });
  it('descarta los radios inválidos y conserva los buenos', () => {
    expect(normalizarAnillos([-5, 800, Number.NaN, Infinity])).toEqual([800]);
  });
  it('respeta límites propios', () => {
    expect(normalizarAnillos([50, 20000], { minM: 10, maxM: 10000, maxAnillos: 2 })).toEqual([50, 10000]);
  });
});

describe('asignarAnillo', () => {
  it('devuelve el índice del primer anillo que contiene la distancia (el borde es del anillo interior)', () => {
    const r = [1000, 1500];
    expect(asignarAnillo(0, r)).toBe(0);
    expect(asignarAnillo(1000, r)).toBe(0);
    expect(asignarAnillo(1000.01, r)).toBe(1);
    expect(asignarAnillo(1500, r)).toBe(1);
    expect(asignarAnillo(1500.01, r)).toBe(-1);
  });
  it('una distancia no válida no cae en ningún anillo', () => {
    expect(asignarAnillo(Number.NaN, [1000])).toBe(-1);
    expect(asignarAnillo(-1, [1000])).toBe(-1);
    expect(asignarAnillo(Infinity, [1000])).toBe(-1);
  });
});

describe('metricasPorAnillo', () => {
  const servicios = [
    servicio('salud', 200),
    servicio('salud', 900),
    servicio('salud', 1200),
    servicio('educacion', 300),
    servicio('educacion', 1000),
    servicio('transporte', 1400),
    servicio('transporte', 1600), // fuera del anillo exterior
  ];
  const m = metricasPorAnillo(servicios, [1000, 1500]);

  it('los anillos son acumulados: el exterior incluye al interior', () => {
    expect(m.radios).toEqual([1000, 1500]);
    expect(m.anillos[0].radioM).toBe(1000);
    expect(m.anillos[0].total).toBe(4);
    expect(m.anillos[0].porGrupo.salud.n).toBe(2);
    expect(m.anillos[0].porGrupo.educacion.n).toBe(2);
    expect(m.anillos[1].total).toBe(6);
    expect(m.anillos[1].porGrupo.salud.n).toBe(3);
    expect(m.anillos[1].porGrupo.transporte.n).toBe(1);
  });
  it('lo que queda más allá del último anillo no se cuenta', () => {
    expect(m.anillos[1].total).toBe(6);
  });
  it('también da lo que hay solo en cada franja (sin el anillo interior)', () => {
    expect(m.anillos[0].banda.total).toBe(4);
    expect(m.anillos[0].banda.desdeM).toBe(0);
    expect(m.anillos[1].banda.desdeM).toBe(1000);
    expect(m.anillos[1].banda.total).toBe(2);
    expect(m.anillos[1].banda.porGrupo.salud).toBe(1);
    expect(m.anillos[1].banda.porGrupo.transporte).toBe(1);
    expect(m.anillos[1].banda.porGrupo.educacion).toBe(0);
  });
  it('el porcentaje es la parte del total de ese anillo, con un decimal', () => {
    expect(m.anillos[0].porGrupo.salud.pct).toBe(50);
    expect(m.anillos[1].porGrupo.salud.pct).toBe(50);
    expect(m.anillos[1].porGrupo.educacion.pct).toBe(33.3);
    expect(m.anillos[1].porGrupo.transporte.pct).toBe(16.7);
  });
  it('todos los grupos aparecen, con cero si no hay ninguno, y el porcentaje es 0 con total 0', () => {
    expect(Object.keys(m.anillos[0].porGrupo).sort()).toEqual(GRUPOS_SERVICIO.map((g) => g.id).sort());
    expect(m.anillos[0].porGrupo.finanzas).toEqual({ n: 0, pct: 0 });
    const vacio = metricasPorAnillo([], [1000, 1500]);
    expect(vacio.anillos.every((a) => a.total === 0)).toBe(true);
    expect(vacio.anillos[0].porGrupo.salud).toEqual({ n: 0, pct: 0 });
  });
  it('normaliza los radios antes de contar', () => {
    const r = metricasPorAnillo([servicio('salud', 150)], [90000, 50]);
    expect(r.radios).toEqual([100, 5000]);
    expect(r.anillos[0].total).toBe(0);
    expect(r.anillos[1].total).toBe(1);
  });
  it('ignora servicios con distancia no válida', () => {
    const r = metricasPorAnillo([servicio('salud', Number.NaN), servicio('salud', -4)], [1000]);
    expect(r.anillos[0].total).toBe(0);
  });
  it('los conteos son crudos: cientos de restaurantes no se recortan en las métricas', () => {
    const muchos = Array.from({ length: 600 }, () => servicio('comida', 400));
    expect(metricasPorAnillo(muchos, [1000]).anillos[0].porGrupo.comida.n).toBe(600);
  });
});

describe('coberturaPorGrupo', () => {
  it('dice en qué anillo aparece por primera vez cada grupo, o que está ausente', () => {
    const m = metricasPorAnillo([servicio('salud', 300), servicio('educacion', 1200)], [1000, 1500]);
    const c = coberturaPorGrupo(m);
    expect(c.salud).toEqual({ presente: true, primerAnillo: 0, radioM: 1000 });
    expect(c.educacion).toEqual({ presente: true, primerAnillo: 1, radioM: 1500 });
    expect(c.finanzas).toEqual({ presente: false, primerAnillo: null, radioM: null });
  });
});
