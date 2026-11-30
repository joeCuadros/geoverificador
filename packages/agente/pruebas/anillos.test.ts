/**
 * Los anillos de servicio en la conversación (ADR 0009): cómo se entiende lo que la persona pide («muéstrame a 2 km», «solo 500 m», «anillos de 1 y 2 km»,
 * «vuelve a lo normal»), que se recuerde entre turnos y que la respuesta diga cuántos servicios hay en cada anillo y el nivel del semáforo con su salvedad.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANILLOS_POR_OMISION } from '@geoverificador/dominio/anillos';
import { pesosPorOmision } from '@geoverificador/dominio/semaforo';
import type { Base } from '@geoverificador/datos/cliente';
import { baseDePrueba } from '../../datos/pruebas/apoyo.ts';
import { ESTADO_INICIAL, responder, sanearEstado, type Proveedor } from '../src/agente.ts';
import { CONSULTA_VACIA, leerAnillos, leerPedidoDeAnillos } from '../src/consulta.ts';
import { entender } from '../src/dialogo.ts';
import { declaraciones, ejecutar, olvidarMemoria } from '../src/herramientas.ts';
import { cifrasPermitidas, verificarRespuesta } from '../src/verificar.ts';

const DISTRITOS = ['CAYMA', 'YANAHUARA', 'AREQUIPA'];
const PLAZA = { lat: -16.39883, lon: -71.53697 };

describe('leerAnillos', () => {
  it.each([
    ['muéstrame a 2 km', [2000]],
    ['solo 500 m', [500]],
    ['anillos de 1 y 2 km', [1000, 2000]],
    ['anillos de 800 m y 1,5 km', [800, 1500]],
    ['anillos de 500 m, 1 km y 2 km', [500, 1000, 2000]],
    ['ahora muéstrame a 1 km y a 2 km', [1000, 2000]],
    ['radio de 3 km', [3000]],
    ['quiero ver los anillos a 1.5 kilómetros', [1500]],
    ['enséñame a 750 metros', [750]],
    ['anillos de dos km', [2000]],
  ])('«%s» pide los anillos %j', (frase, esperado) => {
    expect(leerAnillos(frase)).toEqual(esperado);
  });

  it.each(['vuelve a lo normal', 'anillos por defecto', 'los anillos por omisión', 'deja los anillos normales', 'vuelve a los anillos de siempre', 'radio por defecto'])(
    '«%s» vuelve a los anillos por omisión',
    (frase) => {
      expect(leerAnillos(frase)).toBe('omision');
    },
  );

  it('acota a los límites (100 m a 5 km, tres anillos) y deja lo pedido a la vista', () => {
    expect(leerAnillos('muéstrame a 10 km')).toEqual([5000]);
    expect(leerPedidoDeAnillos('muéstrame a 10 km')).toEqual({ radios: [5000], pedidos: [10000] });
    expect(leerAnillos('anillos de 1, 2, 3 y 4 km')).toEqual([1000, 2000, 3000]);
    expect(leerAnillos('solo 20 m')).toEqual([100]);
  });

  it.each([
    'hola',
    'un departamento en Cayma',
    'un departamento cerca de un colegio a 800 m',
    'muéstrame un departamento a 2 km del centro',
    'colegio a menos de 500 m',
    'hasta 400 mil soles',
    'una casa de 200 m2 en Cayma',
    'anillos',
    '¿qué hay en este punto?',
    'quiero un departamento en un radio de 500 m de la UNSA',
  ])('«%s» no es un pedido de anillos', (frase) => {
    expect(leerAnillos(frase)).toBeNull();
  });
});

describe('entender: el acto «anillos»', () => {
  it('es un acto propio y no toca la búsqueda guardada', () => {
    const previa = { ...CONSULTA_VACIA, intencion: 'buscar_avisos' as const, tipo: 'casa' as const, distrito: 'CAYMA', criterios: [{ id: 'colegio' as const }], noDisponible: [], avisos: [], posiciones: [] };
    const e = entender('muéstrame a 2 km', { distritos: DISTRITOS, previa });
    expect(e.acto).toBe('anillos');
    expect(e.anillos).toEqual([2000]);
    expect(e.consulta).toEqual(previa);
  });

  it('«vuelve a lo normal» pide los anillos por omisión', () => {
    expect(entender('vuelve a lo normal', { distritos: DISTRITOS })).toMatchObject({ acto: 'anillos', anillos: 'omision' });
  });

  it('gana a la pregunta pendiente (no se toma «solo 500 m» por un lugar)', () => {
    const previa = { ...CONSULTA_VACIA, intencion: 'buscar_avisos' as const, tipo: 'casa' as const, criterios: [{ id: 'lugar' as const }], noDisponible: [], avisos: [], posiciones: [] };
    const e = entender('solo 500 m', { distritos: DISTRITOS, previa, pendiente: 'lugar' });
    expect(e.acto).toBe('anillos');
    expect(e.consulta.lugarCerca).toBeNull();
  });

  it('una búsqueda con una distancia sigue siendo una búsqueda', () => {
    expect(entender('un departamento en Cayma cerca de un colegio a 800 m', { distritos: DISTRITOS }).acto).toBe('busqueda');
  });
});

describe('el estado recuerda los anillos', () => {
  it('sanearEstado conserva anillos válidos (normalizados) y descarta lo que no sirve', () => {
    expect(sanearEstado({ consulta: null, pendiente: null, anillos: [2000, 1000] }).anillos).toEqual([1000, 2000]);
    expect(sanearEstado({ consulta: null, pendiente: null, anillos: [20, 9000] }).anillos).toEqual([100, 5000]);
    expect(sanearEstado({ consulta: null, pendiente: null, anillos: [] }).anillos).toBeUndefined();
    expect(sanearEstado({ consulta: null, pendiente: null }).anillos).toBeUndefined();
    expect(sanearEstado({ consulta: null, pendiente: null, anillos: 'mucho' })).toEqual(ESTADO_INICIAL);
    expect(sanearEstado({ consulta: null, pendiente: null, anillos: [1, 2, 3, 4, 5] })).toEqual(ESTADO_INICIAL);
  });
});

describe('la herramienta y la respuesta, contra la base de pruebas', () => {
  let base: Base;
  const ctx = () => ({ base, hoy: '2026-11-12', publicar: 'todas' as const });
  const llamada = (r: Awaited<ReturnType<typeof responder>>) => r.herramientas.find((x) => x.nombre === 'entorno_por_anillos')!.salida as any;
  beforeAll(async () => {
    olvidarMemoria();
    base = await baseDePrueba();
  });
  afterAll(() => base?.cerrar());

  it('entorno_por_anillos está declarada para el modelo, con el punto y los radios', () => {
    const d = declaraciones().find((x) => x.nombre === 'entorno_por_anillos');
    expect(d).toBeTruthy();
    expect(JSON.stringify(d!.parametros)).toMatch(/radios/);
    expect(d!.descripcion).toMatch(/convenci[oó]n/i);
  });

  it('cuenta los servicios por anillo y trae el semáforo con sus pesos; sin radios usa 1 km y 1,5 km', async () => {
    const r = await ejecutar('entorno_por_anillos', PLAZA, ctx());
    expect(r.radios).toEqual([...ANILLOS_POR_OMISION]);
    expect(r.metricas.anillos).toHaveLength(2);
    expect(r.metricas.anillos[1].total).toBeGreaterThanOrEqual(r.metricas.anillos[0].total);
    expect(r.metricas.anillos[1].total).toBe(r.servicios.length);
    expect(['verde', 'ambar', 'rojo']).toContain(r.semaforo.global.nivel);
    expect(r.semaforo.pesos).toEqual(pesosPorOmision);
    expect(r.semaforo.radios).toEqual(r.radios);
    expect(r.limites.join(' ')).toMatch(/convenci[oó]n/i);
  });

  it('con radios propios los normaliza y mide hasta el último', async () => {
    const r = await ejecutar('entorno_por_anillos', { ...PLAZA, radios: [2000, 500] }, ctx());
    expect(r.radios).toEqual([500, 2000]);
    expect(r.servicios.every((s) => s.distanciaM <= 2000)).toBe(true);
  });

  it('usa los pesos del contexto (los que carga la aplicación) en vez de los de por omisión', async () => {
    const pesos = { ...pesosPorOmision, umbrales: { verde: 99, ambar: 98 } };
    const r = await ejecutar('entorno_por_anillos', PLAZA, { ...ctx(), pesos });
    expect(r.semaforo.pesos.umbrales).toEqual({ verde: 99, ambar: 98 });
  });

  it('rechaza un punto que no es válido', async () => {
    await expect(ejecutar('entorno_por_anillos', { lat: 200, lon: 0 }, ctx())).rejects.toThrow();
  });

  it('«muéstrame a 2 km» con un punto elegido: cuenta por anillo, dice el nivel del semáforo como convención y recuerda los anillos', async () => {
    const r = await responder('muéstrame a 2 km', ESTADO_INICIAL, ctx(), null, { punto: { ...PLAZA, etiqueta: 'Plaza de Armas' } });
    expect(r.tipo).toBe('info');
    expect(r.herramientas.map((h) => h.nombre)).toContain('entorno_por_anillos');
    expect(llamada(r).radios).toEqual([2000]);
    expect(r.estado.anillos).toEqual([2000]);
    const total = llamada(r).metricas.anillos[0].total as number;
    expect(r.texto).toContain(`${total} servicios`);
    expect(r.texto).toMatch(/2 km/);
    expect(r.texto).toMatch(/sem[aá]foro/i);
    expect(r.texto).toMatch(/convenci[oó]n/i);
    expect(r.texto).toMatch(/indicador/i);
    expect(r.texto).toMatch(/no es una recomendaci[oó]n/i);
    expect(r.texto).not.toMatch(/la mejor|comprar aqu[ií]|te conviene/i);
  });

  it('con dos anillos dice los dos conteos, en el orden de los anillos', async () => {
    const r = await responder('anillos de 1 y 2 km', ESTADO_INICIAL, ctx(), null, { punto: PLAZA });
    const m = llamada(r).metricas;
    expect(r.estado.anillos).toEqual([1000, 2000]);
    const a = r.texto.indexOf(`${m.anillos[0].total} servicios`);
    const b = r.texto.indexOf(`${m.anillos[1].total} servicios`);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThan(a);
  });

  it('los anillos se recuerdan en los turnos siguientes y «vuelve a lo normal» los restablece', async () => {
    const t1 = await responder('solo 500 m', ESTADO_INICIAL, ctx(), null, { punto: PLAZA });
    expect(t1.estado.anillos).toEqual([500]);
    const t2 = await responder('¿qué hay en este punto?', t1.estado, ctx(), null, { punto: PLAZA });
    expect(t2.estado.anillos).toEqual([500]);
    const t3 = await responder('hola', t2.estado, ctx());
    expect(t3.estado.anillos).toEqual([500]);
    const t4 = await responder('vuelve a lo normal', t3.estado, ctx(), null, { punto: PLAZA });
    expect(t4.estado.anillos).toBeUndefined();
    expect(llamada(t4).radios).toEqual([...ANILLOS_POR_OMISION]);
    expect(t4.texto).toMatch(/1 km y 1,5 km/);
  });

  it('cambiar los anillos con un punto activo repite el cálculo con los nuevos radios', async () => {
    const t1 = await responder('anillos de 1 y 2 km', ESTADO_INICIAL, ctx(), null, { punto: PLAZA });
    const t2 = await responder('solo 500 m', t1.estado, ctx(), null, { punto: PLAZA });
    expect(llamada(t2).radios).toEqual([500]);
    expect(t2.estado.anillos).toEqual([500]);
  });

  it('sin un punto elegido guarda los anillos y dice cómo ver el resultado, sin inventar cifras', async () => {
    const r = await responder('muéstrame a 2 km', ESTADO_INICIAL, ctx());
    expect(r.estado.anillos).toEqual([2000]);
    expect(r.herramientas.map((h) => h.nombre)).not.toContain('entorno_por_anillos');
    expect(r.titular).toMatch(/2 km/);
    expect(r.titular).toMatch(/mapa/i);
  });

  it('un punto fuera de Arequipa no se mide', async () => {
    const r = await responder('muéstrame a 2 km', ESTADO_INICIAL, ctx(), null, { punto: { lat: 40.4, lon: -3.7 } });
    expect(r.herramientas.map((h) => h.nombre)).not.toContain('entorno_por_anillos');
    expect(r.titular).toMatch(/fuera de Arequipa/i);
  });

  it('avisa cuando lo pedido se acotó a los límites', async () => {
    const r = await responder('muéstrame a 10 km', ESTADO_INICIAL, ctx());
    expect(r.estado.anillos).toEqual([5000]);
    expect(r.titular).toMatch(/5 km/);
    expect(r.titular).toMatch(/l[ií]mite|m[aá]ximo/i);
  });

  it('una pregunta pendiente no se pierde al cambiar los anillos', async () => {
    const t1 = await responder('quiero algo cerca de un colegio', ESTADO_INICIAL, ctx());
    expect(t1.tipo).toBe('pregunta');
    const t2 = await responder('solo 500 m', t1.estado, ctx());
    expect(t2.estado.pendiente).toBe('tipo');
    expect(t2.estado.anillos).toEqual([500]);
    expect(t2.texto).toMatch(/qu[eé] tipo de inmueble/i);
  });

  it('una búsqueda de avisos y un reinicio conservan los anillos del estado', async () => {
    const t1 = await responder('anillos de 2 km', ESTADO_INICIAL, ctx());
    const t2 = await responder('un departamento en Yanahuara', t1.estado, ctx());
    expect(t2.estado.anillos).toEqual([2000]);
    const t3 = await responder('empezar de nuevo', t2.estado, ctx());
    expect(t3.estado.anillos).toEqual([2000]);
  });

  it('los ajustes de la interfaz fijan o restablecen los anillos', async () => {
    const t1 = await responder('anillos', ESTADO_INICIAL, ctx(), null, { ajuste: { accion: 'poner_anillos', radios: [3000, 1000] }, punto: PLAZA });
    expect(t1.estado.anillos).toEqual([1000, 3000]);
    expect(llamada(t1).radios).toEqual([1000, 3000]);
    const t2 = await responder('anillos', t1.estado, ctx(), null, { ajuste: { accion: 'anillos_omision' }, punto: PLAZA });
    expect(t2.estado.anillos).toBeUndefined();
  });

  describe('con un modelo de lenguaje', () => {
    const proveedor = (texto: string): Proveedor => ({ nombre: 'doble', redactar: async () => texto });

    it('acepta un texto que cita los conteos y el semáforo tal como los dio la herramienta, y mantiene el cuerpo con la salvedad', async () => {
      const sin = await responder('muéstrame a 2 km', ESTADO_INICIAL, ctx(), null, { punto: PLAZA });
      const h = llamada(sin);
      const frase = `Dentro de 2 km del punto hay ${h.metricas.anillos[0].total} servicios y el indicador queda en ${h.semaforo.global.nivel} (${h.semaforo.global.pct} %), una convención del proyecto.`;
      const r = await responder('muéstrame a 2 km', ESTADO_INICIAL, ctx(), proveedor(frase), { punto: PLAZA });
      expect(r.modo).toBe('modelo');
      expect(r.titular).toContain(frase);
      expect(r.texto).toMatch(/no es una recomendaci[oó]n/i);
    });

    it('descarta un texto con una cifra que la herramienta no dio', async () => {
      const r = await responder('muéstrame a 2 km', ESTADO_INICIAL, ctx(), proveedor('Hay 98765 servicios cerca.'), { punto: PLAZA });
      expect(r.modo).toBe('reglas');
      expect(r.descartadoPorVerificacion).toBe(true);
      expect(r.texto).not.toContain('98765');
    });
  });
});

describe('verificarRespuesta con los radios de los anillos', () => {
  const salida = { radios: [1000, 1500], metricas: { radios: [1000, 1500], anillos: [{ radioM: 1000, total: 40 }, { radioM: 1500, total: 85 }] }, semaforo: { global: { pct: 54.2, nivel: 'ambar' } } };
  it('acepta el radio dicho en kilómetros y los conteos y porcentajes tal como salen', () => {
    expect(cifrasPermitidas([salida]).cifras.has('1.5')).toBe(true);
    expect(verificarRespuesta('Hay 40 servicios a 1 km y 85 a 1,5 km; el semáforo marca 54,2 % (ámbar).', [salida]).ok).toBe(true);
  });
  it('sigue rechazando una cifra inventada', () => {
    expect(verificarRespuesta('Hay 41 servicios a 1,5 km.', [salida]).ok).toBe(false);
  });
  it('la conversión a kilómetros solo vale para los radios, no para cualquier número', () => {
    expect(cifrasPermitidas([{ precio: 450000 }]).cifras.has('450')).toBe(false);
  });
});
