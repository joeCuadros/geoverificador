import { CRITERIOS } from '@geoverificador/agente/criterios';
import { ANILLOS_POR_OMISION } from '@geoverificador/dominio/anillos';
import { describe, expect, it } from 'vitest';
import { MAXIMO_SERVICIOS_EN_MAPA, mapaDeRespuesta } from '../lib/mapa-respuesta.ts';

const VACIO = { lugares: [], sectores: [], pideViaje: false, anillos: [...ANILLOS_POR_OMISION], entorno: null };
const avisos = (entrada: Record<string, unknown>) => ({ nombre: 'buscar_avisos', entrada, salida: {} });
const consulta = (criterios: { id: string }[]) => ({ criterios }) as any;

describe('mapaDeRespuesta', () => {
  it('sin herramientas no dibuja nada', () => {
    expect(mapaDeRespuesta([], consulta([]))).toEqual(VACIO);
    expect(mapaDeRespuesta([], null)).toEqual(VACIO);
  });

  it('el lugar de trabajo que el asistente ubicó se dibuja con su nombre y su rol, y se pide el viaje', () => {
    const m = mapaDeRespuesta([avisos({ trabajo: { lat: -16.4179, lon: -71.5497, nombre: 'Parque Industrial' }, criterios: [{ id: 'trabajo' }] })], consulta([{ id: 'trabajo' }]));
    expect(m.lugares).toEqual([{ rol: 'trabajo', nombre: 'Parque Industrial', lat: -16.4179, lon: -71.5497 }]);
    expect(m.pideViaje).toBe(true);
  });

  it('el otro lugar pedido («cerca de…») se dibuja aparte del trabajo', () => {
    const m = mapaDeRespuesta([avisos({ lugar: { lat: -16.39, lon: -71.54, nombre: 'Plaza de Yanahuara' }, criterios: [{ id: 'lugar' }] })], consulta([{ id: 'lugar' }]));
    expect(m.lugares.map((l) => l.rol)).toEqual(['lugar']);
    expect(m.pideViaje).toBe(false);
  });

  describe('el círculo de «cerca de»', () => {
    const plaza = { lat: -16.39, lon: -71.54, nombre: 'Plaza de Yanahuara' };

    it('el lugar con el criterio «lugar» trae el radio que se pidió, en metros', () => {
      const m = mapaDeRespuesta([avisos({ lugar: plaza, criterios: [{ id: 'lugar', metros: 800 }] })], consulta([{ id: 'lugar' }]));
      expect(m.lugares).toEqual([{ rol: 'lugar', ...plaza, radioM: 800 }]);
    });

    it('sin una distancia dicha usa la de referencia del criterio (la que el chat llama «convención del agente»)', () => {
      const m = mapaDeRespuesta([avisos({ lugar: plaza, criterios: [{ id: 'lugar' }] })], consulta([{ id: 'lugar' }]));
      expect(m.lugares[0].radioM).toBe(CRITERIOS.lugar.omision);
    });

    it('sin el criterio «lugar» (la persona lo quitó) no hay círculo, aunque el lugar siga ubicado', () => {
      const m = mapaDeRespuesta([avisos({ lugar: plaza, criterios: [{ id: 'colegio' }] })], consulta([{ id: 'colegio' }]));
      expect(m.lugares).toHaveLength(1);
      expect(m.lugares[0].radioM).toBeUndefined();
    });

    it('el trabajo no se mide por distancia (es tiempo de viaje): nunca trae radio', () => {
      const m = mapaDeRespuesta([avisos({ trabajo: { lat: -16.41, lon: -71.55, nombre: 'Parque Industrial' }, criterios: [{ id: 'trabajo', maxMin: 30 }] })], consulta([{ id: 'trabajo' }]));
      expect(m.lugares[0].radioM).toBeUndefined();
    });

    it('descarta un radio que no es un número positivo: no se dibuja lo que no se sabe de qué tamaño es', () => {
      for (const metros of [0, -50, NaN, Infinity]) {
        const m = mapaDeRespuesta([avisos({ lugar: plaza, criterios: [{ id: 'lugar', metros }] })], consulta([{ id: 'lugar' }]));
        expect(m.lugares[0].radioM, String(metros)).toBe(CRITERIOS.lugar.omision);
      }
    });
  });

  it('un trabajo sin criterio «trabajo» se dibuja pero no pide el viaje', () => {
    const m = mapaDeRespuesta([avisos({ trabajo: { lat: -16.41, lon: -71.55, nombre: 'Oficina' }, criterios: [] })], consulta([]));
    expect(m.lugares).toHaveLength(1);
    expect(m.pideViaje).toBe(false);
  });

  it('descarta coordenadas que no son números o están fuera de Arequipa: no se dibuja lo que no se sabe dónde está', () => {
    const m = mapaDeRespuesta([avisos({ trabajo: { lat: NaN, lon: -71.5, nombre: 'X' } }), avisos({ lugar: { lat: -12.04, lon: -77.04, nombre: 'Lima' } })], consulta([]));
    expect(m.lugares).toEqual([]);
  });

  it('los sectores de buscar_zonas se numeran en el orden en que se dijeron', () => {
    const sectores = [
      { nombre: 'Cerca de la UNSA', distrito: 'AREQUIPA', hectareas: 12, lat: -16.4, lon: -71.52 },
      { nombre: null, distrito: 'CAYMA', hectareas: 7, lat: -16.37, lon: -71.55 },
    ];
    const m = mapaDeRespuesta([{ nombre: 'buscar_zonas', entrada: {}, salida: { sectores, texto: '', fecha: '2026-11-11' } }], consulta([]));
    expect(m.sectores).toEqual([
      { n: 1, nombre: 'Cerca de la UNSA', distrito: 'AREQUIPA', hectareas: 12, lat: -16.4, lon: -71.52 },
      { n: 2, nombre: null, distrito: 'CAYMA', hectareas: 7, lat: -16.37, lon: -71.55 },
    ]);
  });

  it('ignora las herramientas que no tienen nada que dibujar', () => {
    const m = mapaDeRespuesta([{ nombre: 'explicar_fuente', entrada: {}, salida: { fuentes: [] } }, { nombre: 'geocodificar_lugar', entrada: {}, salida: { candidatos: [] } }], consulta([]));
    expect(m).toEqual(VACIO);
  });

  describe('los anillos de servicio (ADR 0009)', () => {
    const servicio = (n: number, extra: Record<string, unknown> = {}) => ({ id: `lugar:${n}`, categoria: 'salud', grupo: 'salud', nombre: `Posta ${n}`, lat: -16.4 + n / 10000, lon: -71.53, distanciaM: n * 10, fuenteId: 'renipress', ...extra });
    const entorno = (radios: number[], servicios: unknown[]) => ({ nombre: 'entorno_por_anillos', entrada: { lat: -16.4, lon: -71.53, radios }, salida: { punto: { lat: -16.4, lon: -71.53 }, radios, servicios, metricas: {}, semaforo: {} } });

    it('sin nada que decir trae los anillos por omisión (1 km y 1,5 km) y ningún entorno', () => {
      const m = mapaDeRespuesta([], null);
      expect(m.anillos).toEqual([1000, 1500]);
      expect(m.entorno).toBeNull();
    });

    it('los anillos que la persona pidió y quedaron en el estado se dibujan aunque este turno no mida nada', () => {
      expect(mapaDeRespuesta([], null, [500]).anillos).toEqual([500]);
      expect(mapaDeRespuesta([], null, []).anillos).toEqual([1000, 1500]);
      expect(mapaDeRespuesta([], null, undefined).anillos).toEqual([1000, 1500]);
    });

    it('lo que midió la herramienta manda: sus radios y los servicios con su grupo y su distancia, sin copiar lo que no se dibuja', () => {
      const m = mapaDeRespuesta([entorno([2000], [servicio(1), servicio(2)])], null, [500]);
      expect(m.anillos).toEqual([2000]);
      expect(m.entorno).toEqual({
        punto: { lat: -16.4, lon: -71.53 },
        total: 2,
        servicios: [
          { id: 'lugar:1', grupo: 'salud', nombre: 'Posta 1', lat: -16.4 + 1 / 10000, lon: -71.53, distanciaM: 10 },
          { id: 'lugar:2', grupo: 'salud', nombre: 'Posta 2', lat: -16.4 + 2 / 10000, lon: -71.53, distanciaM: 20 },
        ],
      });
    });

    it('con muchos servicios dibuja los más cercanos hasta un tope y dice cuántos había', () => {
      const muchos = Array.from({ length: 450 }, (_, i) => servicio(i + 1));
      const m = mapaDeRespuesta([entorno([1000, 1500], muchos)], null);
      expect(m.entorno!.total).toBe(450);
      expect(m.entorno!.servicios).toHaveLength(MAXIMO_SERVICIOS_EN_MAPA);
      expect(m.entorno!.servicios[0].id).toBe('lugar:1');
    });

    it('si se midió más de una vez en el turno vale la última', () => {
      const m = mapaDeRespuesta([entorno([500], [servicio(1)]), entorno([2000], [servicio(2), servicio(3)])], null);
      expect(m.anillos).toEqual([2000]);
      expect(m.entorno!.total).toBe(2);
    });

    it('descarta servicios sin coordenadas válidas y un punto que no está en Arequipa', () => {
      const m = mapaDeRespuesta([entorno([1000], [servicio(1), servicio(2, { lat: NaN }), servicio(3, { lon: null })])], null);
      expect(m.entorno!.servicios.map((s) => s.id)).toEqual(['lugar:1']);
      const fuera = mapaDeRespuesta([{ nombre: 'entorno_por_anillos', entrada: {}, salida: { punto: { lat: 40, lon: -3 }, radios: [1000], servicios: [servicio(1)] } }], null);
      expect(fuera.entorno).toBeNull();
    });

    it('unos radios que no son una lista de metros válida no se dibujan: se usan los del estado', () => {
      const m = mapaDeRespuesta([{ nombre: 'entorno_por_anillos', entrada: {}, salida: { punto: { lat: -16.4, lon: -71.53 }, radios: ['x', -5], servicios: [] } }], null, [700]);
      expect(m.anillos).toEqual([700]);
    });
  });
});
