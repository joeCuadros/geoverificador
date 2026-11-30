import { describe, expect, it } from 'vitest';
import type { AvisoApi } from '../lib/marcadores.ts';
import { avisosNavegables, nombreDeDistrito, textoDePosicion, textoUbicacionAproximada, ubicacionDeAviso, vecinoDeAviso } from '../lib/ubicacion-aviso.ts';

const aviso = (extra: Partial<AvisoApi> = {}): AvisoApi => ({ id: 1, titulo: 'Departamento en Yanahuara', url: 'https://portal.example/1', lat: -16.3905, lon: -71.5435, cumplidos: 1, pedidos: 2, precio: 400000, moneda: 'PEN', distrito: 'YANAHUARA', ...extra });
const CENTRO = { distrito: 'CAYMA', lat: -16.36, lon: -71.55 };

describe('nombreDeDistrito', () => {
  it('escribe el nombre como se lee, con las partículas en minúscula', () => {
    expect(nombreDeDistrito('CAYMA')).toBe('Cayma');
    expect(nombreDeDistrito('JOSE LUIS BUSTAMANTE Y RIVERO')).toBe('Jose Luis Bustamante y Rivero');
    expect(nombreDeDistrito('SAN JUAN DE TARUCANI')).toBe('San Juan de Tarucani');
  });
});

describe('ubicacionDeAviso', () => {
  it('con coordenadas válidas dentro de Arequipa la ubicación es exacta', () => {
    expect(ubicacionDeAviso(aviso())).toEqual({ tipo: 'exacta', lat: -16.3905, lon: -71.5435 });
  });
  it('sin coordenadas pero con el centro de su distrito, es aproximada y lo dice con el distrito', () => {
    expect(ubicacionDeAviso(aviso({ lat: null, lon: null, distrito: 'CAYMA', ubicacionAproximada: CENTRO }))).toEqual({ tipo: 'aproximada', distrito: 'Cayma', lat: -16.36, lon: -71.55 });
  });
  it('unas coordenadas fuera de Arequipa no se usan: se cae al distrito, si lo hay', () => {
    expect(ubicacionDeAviso(aviso({ lat: 0, lon: 0, distrito: 'CAYMA', ubicacionAproximada: CENTRO })).tipo).toBe('aproximada');
    expect(ubicacionDeAviso(aviso({ lat: 0, lon: 0, ubicacionAproximada: null })).tipo).toBe('ninguna');
  });
  it('no inventa un punto: sin coordenadas ni centro del distrito no hay ubicación y dice por qué', () => {
    const sinDistrito = ubicacionDeAviso(aviso({ lat: null, lon: null, distrito: null }));
    expect(sinDistrito).toMatchObject({ tipo: 'ninguna' });
    expect((sinDistrito as { motivo: string }).motivo).toBe('El aviso no trae coordenadas ni distrito: no hay un lugar del que medir el entorno.');
    const desconocido = ubicacionDeAviso(aviso({ lat: null, lon: null, distrito: 'LUGAR RARO', ubicacionAproximada: null }));
    expect((desconocido as { motivo: string }).motivo).toBe('El aviso no trae coordenadas y su distrito (Lugar Raro) no está en los datos: no hay un lugar del que medir el entorno.');
  });
  it('un centro de distrito con coordenadas imposibles se descarta', () => {
    expect(ubicacionDeAviso(aviso({ lat: null, lon: null, ubicacionAproximada: { distrito: 'CAYMA', lat: 95, lon: -71.5 } })).tipo).toBe('ninguna');
  });
});

describe('textoUbicacionAproximada', () => {
  it('es la frase que acompaña a todo lo que se muestra de un punto aproximado', () => {
    expect(textoUbicacionAproximada('CAYMA')).toBe('Ubicación aproximada: centro del distrito Cayma — el aviso no trae coordenadas');
  });
});

describe('navegación entre los avisos de una búsqueda', () => {
  const lista = [aviso({ id: 10 }), aviso({ id: 11, lat: null, lon: null, distrito: 'CAYMA', ubicacionAproximada: CENTRO }), aviso({ id: 12, lat: null, lon: null, distrito: null }), aviso({ id: 13 })];

  it('textoDePosicion dice «Aviso N de M»', () => {
    expect(textoDePosicion(2, 5)).toBe('Aviso 2 de 5');
  });
  it('avisosNavegables deja los que tienen un lugar (exacto o aproximado) con su número en la lista completa', () => {
    const n = avisosNavegables(lista);
    expect(n.map((a) => [a.id, a.posicion, a.total, a.ubicacion.tipo])).toEqual([
      [10, 1, 4, 'exacta'],
      [11, 2, 4, 'aproximada'],
      [13, 4, 4, 'exacta'],
    ]);
  });
  it('vecinoDeAviso salta los avisos sin lugar y no da la vuelta en los extremos', () => {
    const n = avisosNavegables(lista);
    expect(vecinoDeAviso(n, 10, 1)?.id).toBe(11);
    expect(vecinoDeAviso(n, 11, 1)?.id).toBe(13);
    expect(vecinoDeAviso(n, 13, -1)?.id).toBe(11);
    expect(vecinoDeAviso(n, 10, -1)).toBeNull();
    expect(vecinoDeAviso(n, 13, 1)).toBeNull();
  });
  it('un aviso que ya no está en la lista (otra búsqueda) no tiene vecinos', () => {
    const n = avisosNavegables(lista);
    expect(vecinoDeAviso(n, 99, 1)).toBeNull();
    expect(vecinoDeAviso(n, 99, -1)).toBeNull();
  });
});
