import { ANILLOS_POR_OMISION, metricasPorAnillo, type PeligroCercano, type ServicioCercano } from '@geoverificador/dominio/anillos';
import { GRUPOS_SERVICIO } from '@geoverificador/dominio/categorias-servicio';
import { pesosPorOmision, semaforo } from '@geoverificador/dominio/semaforo';
import { describe, expect, it } from 'vitest';
import type { EntornoDePunto } from '../lib/entorno.ts';
import {
  ESTILO_DE_GRUPO,
  FORMAS_DE_ICONO,
  MAX_COMPARAR,
  alternarAvisoAComparar,
  alternarOculto,
  cajaDeAnillo,
  ajustarRadios,
  anchoDeBarra,
  anillosDeRespuesta,
  anuncioDeEntorno,
  clavePedido,
  construirComparacion,
  estadoConAnillos,
  filasDeGrupos,
  filasDePeligros,
  filasDePesos,
  MEDIA_ESTRECHA,
  esIdDePeligro,
  resumenDeAnillos,
  seccionesAbiertasPorOmision,
  textoDeConteo,
  peligrosParaMapa,
  filtrarServicios,
  mismosRadios,
  ocultosVigentes,
  serviciosParaMapa,
  textoDeAnillo,
  textoDeDistancia,
  textoDeFuente,
  textoDeNivel,
  textoDePesoPorAnillo,
  textoDePorcentaje,
  textoDeRadio,
  trazoDeForma,
  urlDeEntorno,
} from '../lib/tablero.ts';

const servicio = (id: string, grupo: ServicioCercano['grupo'], distanciaM: number, extra: Partial<ServicioCercano> = {}): ServicioCercano => ({ id, categoria: grupo, grupo, nombre: `Servicio ${id}`, lat: -16.4, lon: -71.5, distanciaM, fuenteId: 'oficial', ...extra });

const SERVICIOS: ServicioCercano[] = [
  servicio('lugar:3', 'educacion', 900),
  servicio('lugar:1', 'salud', 300),
  servicio('paradero:7', 'transporte', 1200),
  servicio('lugar:2', 'salud', 1400),
  servicio('lugar:9', 'comida', 300),
];
const PELIGROS: PeligroCercano[] = [
  { clase: 'cauce', tipo: null, nivel: null, nombre: 'Quebrada Mudo', distanciaM: 700, fuenteId: 'oficial', lat: -16.4012, lon: -71.5301 },
  { clase: 'volcanico', tipo: null, nivel: 'moderado', nombre: null, distanciaM: 0, fuenteId: 'oficial' },
];

function entornoDe(servicios: ServicioCercano[], peligros: PeligroCercano[] = [], radios: readonly number[] = ANILLOS_POR_OMISION): EntornoDePunto {
  const metricas = metricasPorAnillo(servicios, radios);
  const resultado = semaforo(metricas, peligros, pesosPorOmision);
  return {
    punto: { lat: -16.4, lon: -71.5 },
    radios: metricas.radios,
    metricas,
    cobertura: {} as EntornoDePunto['cobertura'],
    servicios,
    peligros,
    semaforo: resultado,
    pesos: resultado.pesos,
    fuentes: { oficial: { nombre: 'MINSA RENIPRESS', licencia: 'Datos abiertos', licenciaVerificada: true, fecha: '2026-03-01', url: null } },
  };
}

describe('textos', () => {
  it('los radios se dicen como el chat: metros hasta 999 y kilómetros con coma, sin «,0» de sobra', () => {
    expect(textoDeRadio(500)).toBe('500 m');
    expect(textoDeRadio(1000)).toBe('1 km');
    expect(textoDeRadio(1500)).toBe('1,5 km');
    expect(textoDeRadio(1250)).toBe('1,25 km');
    expect(textoDeRadio(5000)).toBe('5 km');
  });

  it('las distancias se redondean: metros enteros y, desde 1 km, un decimal', () => {
    expect(textoDeDistancia(0)).toBe('0 m');
    expect(textoDeDistancia(639.6)).toBe('640 m');
    expect(textoDeDistancia(1234)).toBe('1,2 km');
    expect(textoDeDistancia(1000)).toBe('1 km');
  });

  it('el porcentaje usa coma decimal y no agrega ceros', () => {
    expect(textoDePorcentaje(72)).toBe('72 %');
    expect(textoDePorcentaje(72.5)).toBe('72,5 %');
    expect(textoDePorcentaje(0)).toBe('0 %');
    expect(textoDePorcentaje(100)).toBe('100 %');
  });

  it('el nivel del semáforo se escribe en palabras', () => {
    expect(textoDeNivel('verde')).toBe('Verde');
    expect(textoDeNivel('ambar')).toBe('Ámbar');
    expect(textoDeNivel('rojo')).toBe('Rojo');
  });

  it('cada anillo se nombra por su franja', () => {
    expect(textoDeAnillo(0, [1000, 1500])).toBe('Hasta 1 km');
    expect(textoDeAnillo(1, [1000, 1500])).toBe('De 1 km a 1,5 km');
    expect(textoDeAnillo(-1, [1000, 1500])).toBe('Fuera de los anillos');
  });

  it('la fuente dice su nombre, la fecha de sus datos y la licencia; sin registro lo dice', () => {
    const f = { oficial: { nombre: 'MINSA RENIPRESS', licencia: 'Datos abiertos', licenciaVerificada: true, fecha: '2026-03-01', url: null }, osm: { nombre: 'OpenStreetMap', licencia: 'ODbL', licenciaVerificada: false, fecha: null, url: null } };
    expect(textoDeFuente(f, 'oficial')).toBe('Fuente: MINSA RENIPRESS · datos del 2026-03-01 · licencia Datos abiertos');
    expect(textoDeFuente(f, 'osm')).toBe('Fuente: OpenStreetMap · sin fecha registrada · licencia ODbL (sin verificar)');
    expect(textoDeFuente(f, 'otra')).toBe('Fuente no registrada');
    expect(textoDeFuente(f, undefined)).toBe('Fuente no registrada');
  });
});

describe('estilo de los grupos (el color nunca es lo único que los distingue)', () => {
  it('todos los grupos tienen color, forma y letra', () => {
    for (const g of GRUPOS_SERVICIO) {
      const e = ESTILO_DE_GRUPO[g.id];
      expect(e, g.id).toBeDefined();
      expect(e.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(FORMAS_DE_ICONO).toContain(e.forma);
      expect(e.letra).toHaveLength(1);
    }
  });

  it('no hay dos grupos con la misma forma y letra, ni con el mismo color', () => {
    const estilos = GRUPOS_SERVICIO.map((g) => ESTILO_DE_GRUPO[g.id]);
    expect(new Set(estilos.map((e) => `${e.forma}${e.letra}`)).size).toBe(estilos.length);
    expect(new Set(estilos.map((e) => e.color.toLowerCase())).size).toBe(estilos.length);
  });

  it('cada forma tiene su trazo', () => {
    for (const f of FORMAS_DE_ICONO) expect(trazoDeForma(f)).toMatch(/^M/);
  });
});

describe('barras', () => {
  it('el ancho es proporcional al máximo y lo que existe nunca desaparece', () => {
    expect(anchoDeBarra(5, 10)).toBe(0.5);
    expect(anchoDeBarra(10, 10)).toBe(1);
    expect(anchoDeBarra(0, 10)).toBe(0);
    expect(anchoDeBarra(1, 1000)).toBeGreaterThan(0.02);
    expect(anchoDeBarra(3, 0)).toBe(0);
  });
});

describe('filasDeGrupos', () => {
  const filas = filasDeGrupos(entornoDe(SERVICIOS, PELIGROS));

  it('trae todos los grupos en el orden del indicador, con nivel, porcentaje, peso y si cuentan en el global', () => {
    expect(filas.map((f) => f.grupo)).toEqual(GRUPOS_SERVICIO.map((g) => g.id));
    const salud = filas.find((f) => f.grupo === 'salud')!;
    expect(salud.etiqueta).toBe('Salud');
    expect(['verde', 'ambar', 'rojo']).toContain(salud.nivel);
    expect(salud.contabiliza).toBe(true);
    expect(filas.find((f) => f.grupo === 'consultorios')!.contabiliza).toBe(false);
  });

  it('cuenta por anillo de forma acumulada y escala las barras con el mayor conteo', () => {
    const salud = filas.find((f) => f.grupo === 'salud')!;
    expect(salud.porAnillo.map((a) => [a.radioM, a.n])).toEqual([[1000, 1], [1500, 2]]);
    expect(salud.total).toBe(2);
    const mayor = Math.max(...filas.flatMap((f) => f.porAnillo.map((a) => a.n)));
    expect(mayor).toBe(2);
    expect(salud.porAnillo[1].ancho).toBe(1);
    expect(salud.porAnillo[0].ancho).toBe(0.5);
  });

  it('un grupo sin servicios queda marcado como ausente, no como un problema', () => {
    const acopio = filas.find((f) => f.grupo === 'acopio')!;
    expect(acopio.ausente).toBe(true);
    expect(acopio.total).toBe(0);
    expect(acopio.porAnillo.every((a) => a.ancho === 0)).toBe(true);
  });
});

describe('filtrar servicios', () => {
  const radios = [1000, 1500];

  it('sin filtros devuelve todo ordenado de menor a mayor distancia, con el anillo de cada uno', () => {
    const r = filtrarServicios(SERVICIOS, radios, { grupo: null, hastaAnillo: null });
    expect(r.map((s) => s.distanciaM)).toEqual([300, 300, 900, 1200, 1400]);
    expect(r.map((s) => s.anillo)).toEqual([0, 0, 0, 1, 1]);
  });

  it('a igual distancia el orden es estable (por identificador), no por grupo ni por nombre', () => {
    const r = filtrarServicios(SERVICIOS, radios, { grupo: null, hastaAnillo: null });
    expect(r.slice(0, 2).map((s) => s.id)).toEqual(['lugar:1', 'lugar:9']);
  });

  it('filtra por grupo y por anillo (acumulado: «hasta 1 km» incluye lo de adentro)', () => {
    expect(filtrarServicios(SERVICIOS, radios, { grupo: 'salud', hastaAnillo: null }).map((s) => s.id)).toEqual(['lugar:1', 'lugar:2']);
    expect(filtrarServicios(SERVICIOS, radios, { grupo: null, hastaAnillo: 0 }).map((s) => s.id)).toEqual(['lugar:1', 'lugar:9', 'lugar:3']);
    expect(filtrarServicios(SERVICIOS, radios, { grupo: 'salud', hastaAnillo: 0 }).map((s) => s.id)).toEqual(['lugar:1']);
  });

  it('descarta lo que cae fuera de todos los anillos', () => {
    const r = filtrarServicios([servicio('lugar:5', 'salud', 2000)], radios, { grupo: null, hastaAnillo: null });
    expect(r).toEqual([]);
  });

  it('para el mapa respeta los anillos ocultos, el grupo y un tope', () => {
    expect(serviciosParaMapa(SERVICIOS, radios, { grupo: null, ocultos: [], tope: 100 })).toHaveLength(5);
    expect(serviciosParaMapa(SERVICIOS, radios, { grupo: null, ocultos: [1500], tope: 100 }).map((s) => s.id)).toEqual(['lugar:1', 'lugar:9', 'lugar:3']);
    expect(serviciosParaMapa(SERVICIOS, radios, { grupo: null, ocultos: [1000, 1500], tope: 100 })).toEqual([]);
    expect(serviciosParaMapa(SERVICIOS, radios, { grupo: 'salud', ocultos: [], tope: 100 }).map((s) => s.id)).toEqual(['lugar:1', 'lugar:2']);
    expect(serviciosParaMapa(SERVICIOS, radios, { grupo: null, ocultos: [], tope: 2 }).map((s) => s.id)).toEqual(['lugar:1', 'lugar:9']);
  });
});

describe('cupo del mapa', () => {
  it('si no caben todos, el cupo se reparte entre los grupos y no lo copa el grupo más numeroso', () => {
    const muchos = Array.from({ length: 40 }, (_, i) => servicio(`lugar:${100 + i}`, 'comida', 10 + i));
    const pocos = [servicio('lugar:1', 'salud', 900), servicio('paradero:1', 'transporte', 1200)];
    const r = serviciosParaMapa([...muchos, ...pocos], [1000, 1500], { grupo: null, ocultos: [], tope: 10 });
    expect(r).toHaveLength(10);
    expect(r.map((s) => s.id)).toEqual(expect.arrayContaining(['lugar:1', 'paradero:1']));
    expect(r.map((s) => s.distanciaM)).toEqual([...r.map((s) => s.distanciaM)].sort((a, b) => a - b));
    // Con un grupo elegido sí valen los más cercanos de ese grupo.
    expect(serviciosParaMapa([...muchos, ...pocos], [1000, 1500], { grupo: 'comida', ocultos: [], tope: 3 }).map((s) => s.id)).toEqual(['lugar:100', 'lugar:101', 'lugar:102']);
  });
});

describe('peligros y pesos', () => {
  it('los peligros se ordenan por distancia y dicen su clase, su nivel y su anillo', () => {
    const e = entornoDe(SERVICIOS, PELIGROS);
    const filas = filasDePeligros(e.peligros, e.radios, e.fuentes);
    expect(filas.map((f) => f.etiqueta)).toEqual(['Peligro volcánico', 'Cauce o quebrada']);
    expect(filas[0].distancia).toBe('El punto está dentro del área');
    expect(filas[0].nivel).toBe('moderado');
    expect(filas[0].anillo).toBe('Hasta 1 km');
    expect(filas[1].nombre).toBe('Quebrada Mudo');
    expect(filas[1].distancia).toBe('700 m');
    expect(filas[1].fuente).toMatch(/MINSA RENIPRESS/);
  });

  it('cada peligro lleva un identificador por su lugar en la lista (el mismo del marcador del mapa) y dice si tiene un punto que dibujar', () => {
    const e = entornoDe(SERVICIOS, PELIGROS);
    const filas = filasDePeligros(e.peligros, e.radios, e.fuentes);
    expect(filas.map((f) => f.id)).toEqual(['peligro:0', 'peligro:1']);
    expect(filas.every((f) => esIdDePeligro(f.id))).toBe(true);
    expect(esIdDePeligro('lugar:3')).toBe(false);
    // El volcánico cubre el punto (0 m) y no trae coordenadas: no se dibuja. El cauce sí.
    expect(filas[0]).toMatchObject({ enMapa: false, lat: null, lon: null, anilloIndice: 0 });
    expect(filas[1]).toMatchObject({ enMapa: true, lat: -16.4012, lon: -71.5301, anilloIndice: 0, etiquetaCorta: 'Cauce' });
  });

  it('en el mapa se dibujan solo los peligros con coordenadas, con los mismos identificadores que la lista, y uno de un anillo oculto no se dibuja', () => {
    const lejano: PeligroCercano = { clase: 'geologico', tipo: 'deslizamiento', nivel: null, nombre: null, distanciaM: 1300, fuenteId: 'oficial', lat: -16.41, lon: -71.52 };
    const e = entornoDe(SERVICIOS, [...PELIGROS, lejano]);
    const filas = filasDePeligros(e.peligros, e.radios, e.fuentes);
    const todos = peligrosParaMapa(e.peligros, e.radios, e.fuentes, []);
    expect(todos.map((p) => p.id)).toEqual(['peligro:1', 'peligro:2']);
    expect(todos.map((p) => p.id)).toEqual(filas.filter((f) => f.enMapa).map((f) => f.id));
    expect(todos[1]).toMatchObject({ etiqueta: 'Peligro geológico', etiquetaCorta: 'Geológico', lat: -16.41, lon: -71.52, anilloIndice: 1 });
    // Ocultar el anillo exterior (1,5 km) quita el peligro que cae en su franja y deja el del anillo interior.
    expect(peligrosParaMapa(e.peligros, e.radios, e.fuentes, [1500]).map((p) => p.id)).toEqual(['peligro:1']);
    expect(peligrosParaMapa(e.peligros, e.radios, e.fuentes, [1000, 1500])).toEqual([]);
  });

  it('un peligro sin coordenadas válidas no se dibuja aunque traiga una de las dos', () => {
    const media: PeligroCercano = { clase: 'cauce', tipo: null, nivel: null, nombre: null, distanciaM: 300, fuenteId: 'oficial', lat: -16.4 };
    const e = entornoDe(SERVICIOS, [media]);
    expect(peligrosParaMapa(e.peligros, e.radios, e.fuentes, [])).toEqual([]);
    expect(filasDePeligros(e.peligros, e.radios, e.fuentes)[0].enMapa).toBe(false);
  });

  it('lista los pesos con los que se calculó, por grupo y por anillo', () => {
    const filas = filasDePesos(pesosPorOmision);
    expect(filas.find((f) => f.grupo === 'salud')).toMatchObject({ etiqueta: 'Salud', peso: 3, meta: 3 });
    expect(filas.map((f) => f.grupo)).toEqual(GRUPOS_SERVICIO.map((g) => g.id).filter((g) => g in pesosPorOmision.grupos));
    expect(textoDePesoPorAnillo(pesosPorOmision, [1000, 1500])).toEqual(['Hasta 1 km: peso 1', 'De 1 km a 1,5 km: peso 0,6']);
    // Con más anillos que valores vale el último, como en el cálculo.
    expect(textoDePesoPorAnillo(pesosPorOmision, [500, 1000, 2000])[2]).toBe('De 1 km a 2 km: peso 0,6');
  });
});

describe('anillos que se editan', () => {
  it('normaliza lo escrito y avisa de lo que cambió', () => {
    expect(ajustarRadios([1000, 1500])).toEqual({ radios: [1000, 1500], avisos: [] });
    expect(ajustarRadios(['2000', ' 500 '])).toEqual({ radios: [500, 2000], avisos: [] });
  });

  it('acota a 100–5000 m, quita repetidos y deja tres, y lo dice', () => {
    const bajo = ajustarRadios([50, 1000]);
    expect(bajo.radios).toEqual([100, 1000]);
    expect(bajo.avisos.join(' ')).toMatch(/100 m/);
    const alto = ajustarRadios([9000]);
    expect(alto.radios).toEqual([5000]);
    expect(alto.avisos.join(' ')).toMatch(/5 km/);
    const repetidos = ajustarRadios([1000, 1000]);
    expect(repetidos.radios).toEqual([1000]);
    expect(repetidos.avisos.join(' ')).toMatch(/repetid/i);
    const muchos = ajustarRadios([500, 1000, 2000, 3000]);
    expect(muchos.radios).toEqual([500, 1000, 2000]);
    expect(muchos.avisos.join(' ')).toMatch(/3 anillos/);
  });

  it('lo que no es un número se ignora y, si no queda nada, vuelve a los de siempre', () => {
    const r = ajustarRadios(['abc', '']);
    expect(r.radios).toEqual([...ANILLOS_POR_OMISION]);
    expect(r.avisos.length).toBeGreaterThan(0);
    expect(ajustarRadios(['abc', 800]).radios).toEqual([800]);
  });

  it('compara listas de radios y mantiene solo los anillos ocultos que siguen existiendo', () => {
    expect(mismosRadios([1000, 1500], [1000, 1500])).toBe(true);
    expect(mismosRadios([1000], [1000, 1500])).toBe(false);
    expect(mismosRadios([1000, 1500], [1000, 2000])).toBe(false);
    expect(ocultosVigentes([1000, 2500], [1000, 1500])).toEqual([1000]);
    expect(alternarOculto([1000], 1500)).toEqual([1000, 1500]);
    expect(alternarOculto([1000, 1500], 1000)).toEqual([1500]);
  });
});

describe('sincronía con el chat', () => {
  it('toma los anillos de la respuesta del asistente y, si la respuesta no los trae (mapas viejos), deja los actuales', () => {
    const actuales = [1000, 1500];
    expect(anillosDeRespuesta({ anillos: [2000] }, actuales)).toEqual([2000]);
    expect(anillosDeRespuesta({ anillos: [3000, 1000] }, actuales)).toEqual([1000, 3000]);
    expect(anillosDeRespuesta({}, actuales)).toBe(actuales);
    expect(anillosDeRespuesta(null, actuales)).toBe(actuales);
    expect(anillosDeRespuesta({ anillos: [] }, actuales)).toBe(actuales);
    expect(anillosDeRespuesta({ anillos: ['x'] }, actuales)).toBe(actuales);
    expect(anillosDeRespuesta({ anillos: [1000, 1500] }, actuales)).toBe(actuales);
  });

  it('al hablar con el asistente le manda los anillos de la pantalla; los de siempre no se mandan', () => {
    expect(estadoConAnillos(null, [2000])).toEqual({ anillos: [2000] });
    expect(estadoConAnillos({ consulta: null, anillos: [1000] }, [2000, 3000])).toEqual({ consulta: null, anillos: [2000, 3000] });
    expect(estadoConAnillos({ consulta: null, anillos: [2000] }, [...ANILLOS_POR_OMISION])).toEqual({ consulta: null });
    expect(estadoConAnillos(null, [...ANILLOS_POR_OMISION])).toBeUndefined();
  });

  it('el pedido de entorno dice el punto o el aviso y los radios, y su clave cambia con cualquiera', () => {
    expect(urlDeEntorno({ tipo: 'punto', lat: -16.39883, lon: -71.53697 }, [1000, 1500])).toBe('/api/entorno?lat=-16.398830&lon=-71.536970&radios=1000,1500');
    expect(urlDeEntorno({ tipo: 'aviso', id: 12 }, [2000])).toBe('/api/entorno?aviso=12&radios=2000');
    const a = clavePedido({ tipo: 'punto', lat: -16.4, lon: -71.5 }, [1000]);
    expect(a).not.toBe(clavePedido({ tipo: 'punto', lat: -16.4, lon: -71.5 }, [1000, 1500]));
    expect(a).not.toBe(clavePedido({ tipo: 'punto', lat: -16.41, lon: -71.5 }, [1000]));
    expect(a).not.toBe(clavePedido({ tipo: 'aviso', id: 1 }, [1000]));
  });

  it('el anuncio dice cuántos servicios hay, el nivel y que es una convención', () => {
    const t = anuncioDeEntorno(entornoDe(SERVICIOS, []));
    expect(t).toMatch(/5 servicios/);
    expect(t).toMatch(/hasta 1,5 km/);
    expect(t).toMatch(/semáforo (verde|ámbar|rojo)/);
    expect(t).toMatch(/convención/);
    expect(t).not.toMatch(/recomend(amos|ado|able)|mejor/i);
    expect(anuncioDeEntorno(entornoDe([], []))).toMatch(/Sin servicios/);
  });
});

describe('comparar avisos', () => {
  it('se eligen hasta tres, en el orden en que se agregan; tocar uno elegido lo quita', () => {
    let lista: { id: number; titulo: string }[] = [];
    for (const id of [5, 3, 9]) lista = alternarAvisoAComparar(lista, { id, titulo: `A${id}` }).lista;
    expect(lista.map((a) => a.id)).toEqual([5, 3, 9]);
    const lleno = alternarAvisoAComparar(lista, { id: 1, titulo: 'A1' });
    expect(lleno.lista.map((a) => a.id)).toEqual([5, 3, 9]);
    expect(lleno.lleno).toBe(true);
    expect(MAX_COMPARAR).toBe(3);
    expect(alternarAvisoAComparar(lista, { id: 3, titulo: 'A3' }).lista.map((a) => a.id)).toEqual([5, 9]);
  });

  const a = { id: 1, titulo: 'Departamento A' };
  const b = { id: 2, titulo: 'Casa B' };
  const rico = entornoDe(SERVICIOS, PELIGROS);
  const pobre = entornoDe([servicio('lugar:20', 'salud', 800)], []);

  it('arma una fila por grupo con una celda por aviso, en el orden de las columnas', () => {
    const t = construirComparacion(
      [
        { aviso: a, estado: 'listo', entorno: rico },
        { aviso: b, estado: 'listo', entorno: pobre },
      ],
      [1000, 1500],
    );
    expect(t.radios).toEqual([1000, 1500]);
    expect(t.filas.map((f) => f.grupo)).toEqual(GRUPOS_SERVICIO.map((g) => g.id));
    const salud = t.filas.find((f) => f.grupo === 'salud')!;
    expect(salud.celdas.map((c) => c?.porAnillo.map((x) => x.n))).toEqual([[1, 2], [1, 1]]);
    expect(t.global.map((c) => c?.nivel)).toEqual([rico.semaforo.global.nivel, pobre.semaforo.global.nivel]);
    expect(t.totales.map((c) => c?.porAnillo.map((x) => x.n))).toEqual([[3, 5], [1, 1]]);
    expect(t.penalizaciones.map((c) => c?.puntos)).toEqual([rico.semaforo.global.penalizacionPts, 0]);
  });

  it('no nombra un ganador: no ordena columnas ni filas por nivel y no trae campos de ranking', () => {
    const invertido = construirComparacion(
      [
        { aviso: b, estado: 'listo', entorno: pobre },
        { aviso: a, estado: 'listo', entorno: rico },
      ],
      [1000, 1500],
    );
    expect(invertido.columnas.map((c) => c.aviso.id)).toEqual([2, 1]);
    const texto = JSON.stringify(invertido).toLowerCase();
    for (const prohibida of ['ganador', 'mejor', 'ranking', 'posicion', 'recomend']) expect(texto).not.toContain(prohibida);
    expect(invertido.filas.map((f) => f.grupo)).toEqual(GRUPOS_SERVICIO.map((g) => g.id));
  });

  it('una columna que carga o falló deja su celda vacía y dice por qué', () => {
    const t = construirComparacion(
      [
        { aviso: a, estado: 'cargando' },
        { aviso: b, estado: 'error', error: 'Ese aviso no tiene una ubicación en el mapa.' },
        { aviso: { id: 3, titulo: 'C' }, estado: 'listo', entorno: rico },
      ],
      [1000, 1500],
    );
    expect(t.columnas.map((c) => c.estado)).toEqual(['cargando', 'error', 'listo']);
    expect(t.filas[0].celdas).toEqual([null, null, expect.objectContaining({ nivel: expect.any(String) })]);
    expect(t.columnas[1].error).toMatch(/ubicación/);
  });
});

describe('secciones plegables del tablero', () => {
  it('en pantalla estrecha solo los anillos quedan abiertos; en ancha, todo', () => {
    expect(seccionesAbiertasPorOmision(true)).toEqual({ anillos: true, grupos: false, servicios: false, peligros: false });
    expect(seccionesAbiertasPorOmision(false)).toEqual({ anillos: true, grupos: true, servicios: true, peligros: true });
  });
  it('la consulta de pantalla estrecha es la que corta por debajo del ancho del panel lateral (900 px)', () => {
    expect(MEDIA_ESTRECHA).toBe('(max-width: 899px)');
  });
  it('los conteos del encabezado dicen la cantidad con su singular y su plural', () => {
    expect(textoDeConteo(0, 'servicio', 'servicios')).toBe('ninguno');
    expect(textoDeConteo(1, 'peligro', 'peligros')).toBe('1 peligro');
    expect(textoDeConteo(463, 'servicio', 'servicios')).toBe('463 servicios');
    expect(textoDeConteo(0, 'peligro', 'peligros', 'ninguno')).toBe('ninguno');
  });
  it('el resumen de los anillos dice sus radios y cuántos se ven en el mapa', () => {
    expect(resumenDeAnillos([1000, 1500], [])).toBe('1 km y 1,5 km');
    expect(resumenDeAnillos([1000, 1500], [1500])).toBe('1 km y 1,5 km, 1 oculto');
    expect(resumenDeAnillos([500, 1000, 2000], [500, 1000])).toBe('500 m, 1 km y 2 km, 2 ocultos');
    expect(resumenDeAnillos([2000], [])).toBe('2 km');
  });
});

describe('caja del anillo exterior', () => {
  it('contiene el círculo entero: la mitad de la caja es el radio, en metros, a cada lado del punto', () => {
    const [[sur, oeste], [norte, este]] = cajaDeAnillo({ lat: -16.4, lon: -71.5 }, 1500);
    expect((norte - sur) * 111_320).toBeCloseTo(3000, 0);
    expect((este - oeste) * 111_320 * Math.cos((16.4 * Math.PI) / 180)).toBeCloseTo(3000, 0);
    expect((sur + norte) / 2).toBeCloseTo(-16.4, 10);
    expect((oeste + este) / 2).toBeCloseTo(-71.5, 10);
  });
});
