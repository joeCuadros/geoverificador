import { describe, expect, it } from 'vitest';
import { metricasPorAnillo, type PeligroCercano, type ServicioCercano } from '../src/anillos.ts';
import { GRUPOS_SERVICIO, type GrupoServicio } from '../src/categorias-servicio.ts';
import { combinarPesos, pesosDesdeTexto, pesosPorOmision, puntuarGrupo, semaforo, validarPesos, type PesosSemaforo } from '../src/semaforo.ts';

let n = 0;
const servicio = (grupo: GrupoServicio, distanciaM: number): ServicioCercano => ({ id: `s${++n}`, categoria: grupo, grupo, nombre: null, lat: 0, lon: 0, distanciaM });
const varios = (grupo: GrupoServicio, cuantos: number, distanciaM: number) => Array.from({ length: cuantos }, () => servicio(grupo, distanciaM));
const peligro = (clase: string, distanciaM: number, nivel: string | null = null): PeligroCercano => ({ clase, tipo: null, nivel, nombre: null, distanciaM });

/** Pesos sencillos para razonar a mano: anillos 1 y 0,5; salud con meta 4; verde desde 50, ámbar desde 25. */
const P: PesosSemaforo = combinarPesos(pesosPorOmision, {
  pesoPorAnillo: [1, 0.5],
  grupos: { salud: { peso: 2, meta: 4 }, educacion: { peso: 1, meta: 4 } },
  umbrales: { verde: 50, ambar: 25 },
});
/** Los mismos pesos, pero solo puntúan los grupos pedidos: el global queda en función de ellos. */
const soloGrupos = (base: PesosSemaforo, ...ids: GrupoServicio[]): PesosSemaforo =>
  combinarPesos(base, { grupos: Object.fromEntries(GRUPOS_SERVICIO.filter((g) => !ids.includes(g.id)).map((g) => [g.id, { peso: 0 }])) });
const PS = soloGrupos(P, 'salud', 'educacion');
const RADIOS = [1000, 1500];
const m = (servicios: ServicioCercano[]) => metricasPorAnillo(servicios, RADIOS);

describe('pesos por omisión', () => {
  it('son válidos, se rotulan como convención y favorecen al anillo interior', () => {
    expect(() => validarPesos(pesosPorOmision)).not.toThrow();
    expect(pesosPorOmision.nota).toMatch(/convenci[oó]n/i);
    expect(pesosPorOmision.pesoPorAnillo[0]).toBeGreaterThan(pesosPorOmision.pesoPorAnillo[1]);
  });
  it('definen todos los grupos conocidos y los consultorios y el acopio no puntúan', () => {
    for (const g of GRUPOS_SERVICIO) expect(pesosPorOmision.grupos[g.id], g.id).toBeDefined();
    expect(pesosPorOmision.grupos.consultorios?.peso).toBe(0);
    expect(pesosPorOmision.grupos.acopio?.peso).toBe(0);
  });
  it('penalizan volcán, cauce y peligro geológico', () => {
    expect(Object.keys(pesosPorOmision.penalizaciones.porClase).sort()).toEqual(['cauce', 'geologico', 'volcanico']);
  });
});

describe('validarPesos', () => {
  const base = () => JSON.parse(JSON.stringify(pesosPorOmision));
  it('devuelve una copia profunda: cambiarla no cambia lo validado', () => {
    const a = validarPesos(base());
    a.grupos.salud!.peso = 99;
    expect(pesosPorOmision.grupos.salud!.peso).not.toBe(99);
  });
  it('rechaza lo que no es un objeto', () => {
    for (const x of [null, undefined, 3, 'x', [], true]) expect(() => validarPesos(x)).toThrow(/pesos del sem[aá]foro/i);
  });
  it('rechaza claves desconocidas (un error de tipeo no se ignora)', () => {
    expect(() => validarPesos({ ...base(), umbrals: {} })).toThrow(/umbrals/);
    const p = base();
    p.grupos.saluud = { peso: 1, meta: 1 };
    expect(() => validarPesos(p)).toThrow(/saluud/);
  });
  it('exige la nota de convención', () => {
    const p = base();
    delete p.nota;
    expect(() => validarPesos(p)).toThrow(/nota/);
    p.nota = '  ';
    expect(() => validarPesos(p)).toThrow(/nota/);
  });
  it('los pesos por anillo son positivos y no crecen hacia afuera', () => {
    for (const malo of [[], [0, 0], [1, -1], [0.5, 1], ['a'], [1, Number.NaN]]) {
      const p = base();
      p.pesoPorAnillo = malo;
      expect(() => validarPesos(p), JSON.stringify(malo)).toThrow(/pesoPorAnillo/);
    }
  });
  it('cada grupo trae un peso >= 0 y una meta > 0', () => {
    for (const [campo, valor] of [['peso', -1], ['peso', Number.NaN], ['peso', '2'], ['meta', 0], ['meta', -3], ['meta', Infinity]] as const) {
      const p = base();
      p.grupos.salud[campo] = valor;
      expect(() => validarPesos(p), `${campo}=${valor}`).toThrow(/grupos\.salud\./);
    }
  });
  it('al menos un grupo debe pesar más que cero', () => {
    const p = base();
    for (const g of Object.values<any>(p.grupos)) g.peso = 0;
    expect(() => validarPesos(p)).toThrow(/al menos un grupo/i);
  });
  it('los umbrales cumplen 0 < ámbar < verde <= 100', () => {
    for (const u of [{ verde: 40, ambar: 40 }, { verde: 30, ambar: 50 }, { verde: 101, ambar: 40 }, { verde: 70, ambar: 0 }, { verde: 70 }, { verde: 70, ambar: -1 }]) {
      const p = base();
      p.umbrales = u;
      expect(() => validarPesos(p), JSON.stringify(u)).toThrow(/umbrales/);
    }
  });
  it('las penalizaciones: tope >= 0, puntos por anillo >= 0 y multiplicadores por nivel >= 0', () => {
    let p = base();
    p.penalizaciones.maxima = -1;
    expect(() => validarPesos(p)).toThrow(/penalizaciones\.maxima/);
    p = base();
    p.penalizaciones.porClase.cauce.porAnillo = [];
    expect(() => validarPesos(p)).toThrow(/penalizaciones\.porClase\.cauce\.porAnillo/);
    p = base();
    p.penalizaciones.porClase.cauce.porAnillo = [5, -1];
    expect(() => validarPesos(p)).toThrow(/porAnillo/);
    p = base();
    p.penalizaciones.porClase.volcanico.porNivel.alto = -2;
    expect(() => validarPesos(p)).toThrow(/porNivel/);
  });
});

describe('combinarPesos y pesosDesdeTexto', () => {
  it('cambia solo lo que se pide y no toca la base', () => {
    const antes = JSON.stringify(pesosPorOmision);
    const r = combinarPesos(pesosPorOmision, { grupos: { salud: { peso: 9 } }, umbrales: { verde: 80 } });
    expect(r.grupos.salud).toEqual({ peso: 9, meta: pesosPorOmision.grupos.salud!.meta });
    expect(r.grupos.educacion).toEqual(pesosPorOmision.grupos.educacion);
    expect(r.umbrales).toEqual({ verde: 80, ambar: pesosPorOmision.umbrales.ambar });
    expect(r.nota).toBe(pesosPorOmision.nota);
    expect(JSON.stringify(pesosPorOmision)).toBe(antes);
  });
  it('sin cambios devuelve una copia igual', () => {
    for (const vacio of [undefined, null, {}]) {
      const r = combinarPesos(pesosPorOmision, vacio);
      expect(r).toEqual(pesosPorOmision);
      expect(r).not.toBe(pesosPorOmision);
    }
  });
  it('los pesos por anillo se reemplazan completos; las clases de peligro se combinan', () => {
    const r = combinarPesos(pesosPorOmision, { pesoPorAnillo: [1, 0.8, 0.2], penalizaciones: { porClase: { cauce: { porAnillo: [3, 1] } } } });
    expect(r.pesoPorAnillo).toEqual([1, 0.8, 0.2]);
    expect(r.penalizaciones.porClase.cauce.porAnillo).toEqual([3, 1]);
    expect(r.penalizaciones.porClase.volcanico).toEqual(pesosPorOmision.penalizaciones.porClase.volcanico);
  });
  it('un resultado inválido se rechaza con un mensaje claro', () => {
    expect(() => combinarPesos(pesosPorOmision, { grupos: { salud: { meta: 0 } } })).toThrow(/grupos\.salud\.meta/);
    expect(() => combinarPesos(pesosPorOmision, 'hola')).toThrow(/objeto/);
  });
  it('pesosDesdeTexto lee el JSON de una variable de entorno y vuelve a los de omisión si no hay', () => {
    expect(pesosDesdeTexto(undefined)).toEqual(pesosPorOmision);
    expect(pesosDesdeTexto('  ')).toEqual(pesosPorOmision);
    expect(pesosDesdeTexto('{"umbrales":{"verde":90}}').umbrales.verde).toBe(90);
    expect(() => pesosDesdeTexto('{no es json')).toThrow(/SEMAFORO_PESOS/);
    expect(() => pesosDesdeTexto('{"umbrales":{"verde":1,"ambar":2}}')).toThrow(/umbrales/);
  });
});

describe('puntuarGrupo', () => {
  it('suma los servicios de cada franja por el peso de su anillo y los lleva a la meta', () => {
    // 2 en el anillo interior (peso 1) + 2 solo en el exterior (peso 0,5) = 3 equivalentes de una meta de 4.
    const r = puntuarGrupo(m([...varios('salud', 2, 500), ...varios('salud', 2, 1200)]), 'salud', P);
    expect(r.equivalentes).toBe(3);
    expect(r.pct).toBe(75);
    expect(r.nivel).toBe('verde');
    expect(r.grupo).toBe('salud');
    expect(r.peso).toBe(2);
    expect(r.meta).toBe(4);
    expect(r.porAnillo).toEqual([
      { radioM: 1000, n: 2, pesoAnillo: 1 },
      { radioM: 1500, n: 2, pesoAnillo: 0.5 },
    ]);
  });
  it('un servicio en el anillo interior pesa más que uno en el exterior', () => {
    const dentro = puntuarGrupo(m([servicio('salud', 400)]), 'salud', P);
    const fuera = puntuarGrupo(m([servicio('salud', 1400)]), 'salud', P);
    expect(dentro.pct).toBeGreaterThan(fuera.pct);
    expect(dentro.pct).toBe(25);
    expect(fuera.pct).toBe(12.5);
  });
  it('satura en la meta: más servicios no pasan de 100 %', () => {
    expect(puntuarGrupo(m(varios('salud', 4, 300)), 'salud', P).pct).toBe(100);
    expect(puntuarGrupo(m(varios('salud', 600, 300)), 'salud', P).pct).toBe(100);
    expect(puntuarGrupo(m(varios('salud', 600, 300)), 'salud', P).nivel).toBe('verde');
  });
  it('sin servicios es rojo con 0 %', () => {
    const r = puntuarGrupo(m([]), 'salud', P);
    expect(r.pct).toBe(0);
    expect(r.nivel).toBe('rojo');
    expect(r.equivalentes).toBe(0);
  });
  it('los umbrales son inclusivos: justo en el valor sube de nivel', () => {
    expect(puntuarGrupo(m(varios('salud', 2, 100)), 'salud', P)).toMatchObject({ pct: 50, nivel: 'verde' }); // = umbral verde
    expect(puntuarGrupo(m([servicio('salud', 100), servicio('salud', 1200)]), 'salud', P)).toMatchObject({ pct: 37.5, nivel: 'ambar' });
    expect(puntuarGrupo(m(varios('salud', 1, 100)), 'salud', P)).toMatchObject({ pct: 25, nivel: 'ambar' }); // = umbral ámbar
    expect(puntuarGrupo(m(varios('salud', 1, 1200)), 'salud', P)).toMatchObject({ pct: 12.5, nivel: 'rojo' });
  });
  it('explica en español cómo se llegó al porcentaje', () => {
    const r = puntuarGrupo(m([...varios('salud', 2, 500), servicio('salud', 1200)]), 'salud', P);
    expect(r.explicacion.length).toBeGreaterThan(0);
    const texto = r.explicacion.join(' ');
    expect(texto).toMatch(/1000 m|1 000 m|1\.000 m/);
    expect(texto).toMatch(/meta/i);
    expect(r.etiqueta).toBe('Salud');
  });
  it('si no hay ningún servicio la explicación lo dice', () => {
    expect(puntuarGrupo(m([]), 'salud', P).explicacion.join(' ')).toMatch(/no hay|ning[uú]n/i);
  });
  it('usa el último peso de anillo si hay más anillos que pesos', () => {
    const tres = metricasPorAnillo([servicio('salud', 2000)], [1000, 1500, 2500]);
    const r = puntuarGrupo(tres, 'salud', P); // pesoPorAnillo = [1, 0,5]: el tercer anillo usa 0,5
    expect(r.porAnillo[2]).toEqual({ radioM: 2500, n: 1, pesoAnillo: 0.5 });
    expect(r.pct).toBe(12.5);
  });
  it('un grupo sin pesos configurados da un error claro', () => {
    const sinSalud = { ...P, grupos: { educacion: P.grupos.educacion } } as PesosSemaforo;
    expect(() => puntuarGrupo(m([]), 'salud', sinSalud)).toThrow(/salud/);
  });
  it('es monótona: agregar un servicio nunca baja el porcentaje del grupo', () => {
    let semilla = 12345;
    const azar = () => (semilla = (semilla * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let intento = 0; intento < 200; intento++) {
      const servicios = Array.from({ length: Math.floor(azar() * 8) }, () => servicio('salud', azar() * 2000));
      const antes = puntuarGrupo(m(servicios), 'salud', P).pct;
      const despues = puntuarGrupo(m([...servicios, servicio('salud', azar() * 2000)]), 'salud', P).pct;
      expect(despues).toBeGreaterThanOrEqual(antes);
    }
  });
});

describe('semaforo', () => {
  const sano = [...varios('salud', 4, 300), ...varios('educacion', 4, 300)];

  it('el global es el promedio de los grupos ponderado por su peso (solo grupos con peso > 0)', () => {
    const soloPocos = soloGrupos(P, 'salud', 'educacion');
    const r = semaforo(m(varios('salud', 4, 300)), [], soloPocos);
    expect(r.global.pct).toBeCloseTo((2 * 100 + 1 * 0) / 3, 1);
    expect(r.global.nivel).toBe('verde');
    expect(r.grupos.find((g) => g.grupo === 'educacion')?.pct).toBe(0);
  });
  it('los grupos con peso 0 se muestran pero no suben ni bajan el global', () => {
    const con = semaforo(m([...sano, ...varios('consultorios', 10, 100)]), [], pesosPorOmision);
    const sin = semaforo(m(sano), [], pesosPorOmision);
    expect(con.global.pct).toBe(sin.global.pct);
    expect(con.grupos.find((g) => g.grupo === 'consultorios')).toMatchObject({ pct: 100, contabiliza: false });
  });
  it('cero servicios es rojo, en cada grupo y en el global', () => {
    const r = semaforo(m([]), [], pesosPorOmision);
    expect(r.global).toMatchObject({ pct: 0, nivel: 'rojo' });
    expect(r.grupos.every((g) => g.nivel === 'rojo' && g.pct === 0)).toBe(true);
    expect(r.penalizaciones).toEqual([]);
  });
  it('cero servicios y con peligros sigue en 0 (nunca negativo)', () => {
    const r = semaforo(m([]), [peligro('volcanico', 0, 'alto'), peligro('cauce', 10)], pesosPorOmision);
    expect(r.global.pct).toBe(0);
    expect(r.global.nivel).toBe('rojo');
  });
  it('el global es monótono: agregar un servicio nunca lo baja', () => {
    let semilla = 987;
    const azar = () => (semilla = (semilla * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let intento = 0; intento < 150; intento++) {
      const servicios = Array.from({ length: Math.floor(azar() * 30) }, () => servicio(GRUPOS_SERVICIO[Math.floor(azar() * GRUPOS_SERVICIO.length)].id, azar() * 2000));
      const peligros = azar() > 0.5 ? [peligro('cauce', azar() * 1500)] : [];
      const antes = semaforo(m(servicios), peligros, pesosPorOmision).global.pct;
      const despues = semaforo(m([...servicios, servicio(GRUPOS_SERVICIO[Math.floor(azar() * GRUPOS_SERVICIO.length)].id, azar() * 2000)]), peligros, pesosPorOmision).global.pct;
      expect(despues).toBeGreaterThanOrEqual(antes);
    }
  });
  it('un servicio más cerca nunca baja el global', () => {
    const lejos = semaforo(m([servicio('salud', 1400)]), [], pesosPorOmision).global.pct;
    const cerca = semaforo(m([servicio('salud', 100)]), [], pesosPorOmision).global.pct;
    expect(cerca).toBeGreaterThan(lejos);
  });

  describe('peligros', () => {
    const base = semaforo(m(sano), [], PS);
    it('un peligro baja el global', () => {
      const r = semaforo(m(sano), [peligro('cauce', 200)], PS);
      expect(r.global.pct).toBeLessThan(base.global.pct);
      expect(r.penalizaciones).toHaveLength(1);
      expect(r.penalizaciones[0]).toMatchObject({ clase: 'cauce', anillo: 0, radioM: 1000, cantidad: 1 });
      expect(r.penalizaciones[0].puntos).toBeGreaterThan(0);
      expect(r.global.penalizacionPts).toBe(r.penalizaciones[0].puntos);
      expect(r.penalizaciones[0].explicacion).toMatch(/cauce/i);
    });
    it('uno en el anillo interior resta más que uno en el exterior', () => {
      const dentro = semaforo(m(sano), [peligro('cauce', 200)], PS).global.pct;
      const fuera = semaforo(m(sano), [peligro('cauce', 1300)], PS).global.pct;
      expect(dentro).toBeLessThan(fuera);
    });
    it('más allá del último anillo, o de una clase sin penalización, no resta nada', () => {
      expect(semaforo(m(sano), [peligro('cauce', 1600)], PS).global.pct).toBe(base.global.pct);
      expect(semaforo(m(sano), [peligro('sismo', 0), peligro('denuncia', 10)], PS).global.pct).toBe(base.global.pct);
      expect(semaforo(m(sano), [peligro('cauce', 1600)], PS).penalizaciones).toEqual([]);
    });
    it('de cada clase solo cuenta el peor: diez cauces no restan diez veces', () => {
      const uno = semaforo(m(sano), [peligro('cauce', 200)], PS);
      const diez = semaforo(m(sano), Array.from({ length: 10 }, (_, i) => peligro('cauce', 100 + i * 50)), PS);
      expect(diez.global.pct).toBe(uno.global.pct);
      expect(diez.penalizaciones[0].cantidad).toBe(10);
    });
    it('clases distintas se suman, con un tope total', () => {
      const todo = [peligro('cauce', 100), peligro('geologico', 100), peligro('volcanico', 0, 'alto')];
      const r = semaforo(m(sano), todo, PS);
      expect(r.penalizaciones.map((x) => x.clase).sort()).toEqual(['cauce', 'geologico', 'volcanico']);
      const sinTope = r.penalizaciones.reduce((t, x) => t + x.puntos, 0);
      expect(r.global.penalizacionPts).toBe(Math.min(sinTope, PS.penalizaciones.maxima));
      const conTopeBajo = semaforo(m(sano), todo, combinarPesos(PS, { penalizaciones: { maxima: 5 } }));
      expect(conTopeBajo.global.penalizacionPts).toBe(5);
    });
    it('el nivel del peligro volcánico modula lo que resta', () => {
      const alto = semaforo(m(sano), [peligro('volcanico', 0, 'alto')], PS).global.pct;
      const bajo = semaforo(m(sano), [peligro('volcanico', 0, 'bajo')], PS).global.pct;
      expect(alto).toBeLessThan(bajo);
      expect(bajo).toBeLessThanOrEqual(base.global.pct);
    });
    it('un peligro puede cambiar el nivel del global', () => {
      const solo = soloGrupos(P, 'salud');
      expect(semaforo(m(varios('salud', 4, 300)), [], solo).global.nivel).toBe('verde');
      const duros = combinarPesos(solo, { penalizaciones: { maxima: 80, porClase: { cauce: { porAnillo: [30, 10] }, geologico: { porAnillo: [30, 10] }, volcanico: { porAnillo: [30, 10] } } } });
      const castigado = semaforo(m(varios('salud', 4, 300)), [peligro('cauce', 100), peligro('geologico', 100), peligro('volcanico', 0, 'alto')], duros);
      expect(castigado.global.pct).toBe(20); // 100 - tope de 80
      expect(castigado.global.nivel).toBe('rojo');
    });
  });

  it('el resultado trae los pesos con los que se calculó y los radios', () => {
    const r = semaforo(m(sano), [], P);
    expect(r.pesos).toEqual(P);
    expect(r.radios).toEqual(RADIOS);
    expect(r.pesos.nota).toMatch(/convenci[oó]n/i);
    expect(r.global.explicacion.length).toBeGreaterThan(0);
  });
  it('usa los pesos por omisión si no se pasan otros', () => {
    expect(semaforo(m(sano), []).pesos).toEqual(pesosPorOmision);
  });
  it('cambiar los pesos cambia el resultado sin tocar el código', () => {
    const exigente = combinarPesos(P, { grupos: { salud: { meta: 40 } } });
    expect(semaforo(m(sano), [], exigente).grupos.find((g) => g.grupo === 'salud')!.pct).toBeLessThan(semaforo(m(sano), [], P).grupos.find((g) => g.grupo === 'salud')!.pct);
  });
  it('devuelve un grupo por cada grupo configurado, en el orden de GRUPOS_SERVICIO', () => {
    const r = semaforo(m(sano), [], pesosPorOmision);
    expect(r.grupos.map((g) => g.grupo)).toEqual(GRUPOS_SERVICIO.map((g) => g.id).filter((id) => pesosPorOmision.grupos[id]));
  });
});
