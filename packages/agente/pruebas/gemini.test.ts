import { describe, expect, it } from 'vitest';
import { CONSULTA_VACIA } from '../src/consulta.ts';
import { MODELO_POR_DEFECTO, crearProveedorGemini, proveedorDesdeEntorno } from '../src/gemini.ts';

const entrada = { mensaje: 'un departamento en Cayma', consulta: { ...CONSULTA_VACIA, tipo: 'departamento' as const }, salidas: [{ totalHallados: 2, avisos: [], motivoVacio: null }], borrador: 'Encontré 2 avisos.' };
const respuesta = (cuerpo: unknown, ok = true, status = 200) => ({ ok, status, json: async () => cuerpo });

describe('el proveedor de lenguaje es opcional', () => {
  it('sin GEMINI_API_KEY no hay proveedor: el asistente responde con reglas', () => {
    expect(proveedorDesdeEntorno({})).toBeNull();
    expect(proveedorDesdeEntorno({ GEMINI_API_KEY: '   ' })).toBeNull();
  });
  it('con la clave en el entorno hay proveedor, con el modelo por omisión o el que se configure', () => {
    expect(proveedorDesdeEntorno({ GEMINI_API_KEY: 'k' })?.nombre).toBe(`gemini:${MODELO_POR_DEFECTO}`);
    expect(proveedorDesdeEntorno({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-otro-1.0' })?.nombre).toBe('gemini:gemini-otro-1.0');
    expect(proveedorDesdeEntorno({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'Mal Modelo/../x' })?.nombre).toBe(`gemini:${MODELO_POR_DEFECTO}`);
  });
});

describe('la llamada al modelo', () => {
  it('manda la clave en la cabecera y no en la URL, y devuelve el texto en una línea', async () => {
    let visto: { url: string; init: any } | null = null;
    const p = crearProveedorGemini({ clave: 'CLAVE-SECRETA', fetch: async (url, init) => ((visto = { url, init }), respuesta({ candidates: [{ content: { parts: [{ text: 'Encontré 2 avisos.\nTe los muestro.' }] } }] })) });
    expect(await p.redactar(entrada)).toBe('Encontré 2 avisos. Te los muestro.');
    expect(visto!.url).not.toContain('CLAVE-SECRETA');
    expect(visto!.init.headers['x-goog-api-key']).toBe('CLAVE-SECRETA');
    const cuerpo = JSON.parse(visto!.init.body);
    expect(cuerpo.systemInstruction.parts[0].text).toMatch(/ONLY the facts/);
    expect(JSON.stringify(cuerpo)).not.toContain('CLAVE-SECRETA');
  });
  it('un error HTTP, una respuesta vacía o un fallo de red lanzan un error sin la clave ni el cuerpo', async () => {
    for (const fetch of [async () => respuesta({ error: 'CLAVE-SECRETA inválida' }, false, 403), async () => respuesta({ candidates: [] }), async () => { throw new Error('ECONNRESET CLAVE-SECRETA'); }]) {
      const p = crearProveedorGemini({ clave: 'CLAVE-SECRETA', fetch });
      const error = await p.redactar(entrada).catch((e) => e as Error);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain('CLAVE-SECRETA');
    }
  });
  it('si el modelo tarda más del tiempo permitido, se corta', async () => {
    const p = crearProveedorGemini({ clave: 'k', tiempoMs: 20, fetch: (_u, init) => new Promise((_ok, no) => init.signal.addEventListener('abort', () => no(Object.assign(new Error('abortado'), { name: 'AbortError' })))) });
    await expect(p.redactar(entrada)).rejects.toThrow(/tardó demasiado/);
  });
});

describe('el indicador de los anillos (ADR 0009)', () => {
  const anillos = {
    punto: { lat: -16.4, lon: -71.5 },
    radios: [1000, 1500],
    metricas: { radios: [1000, 1500], anillos: [{ radioM: 1000, total: 4, porGrupo: { salud: { n: 3, pct: 75 }, comida: { n: 1, pct: 25 }, educacion: { n: 0, pct: 0 } } }, { radioM: 1500, total: 6, porGrupo: { salud: { n: 4, pct: 66.7 }, comida: { n: 2, pct: 33.3 } } }] },
    semaforo: { global: { nivel: 'ambar', pct: 54.2 }, pesos: { nota: 'Convención del proyecto, no una norma.' } },
    servicios: [{ id: 'lugar:1', nombre: 'Clínica X', lat: -16.4, lon: -71.5 }],
  };
  const pedir = async (salidas: unknown[]) => {
    let cuerpo: any = null;
    const p = crearProveedorGemini({ clave: 'k', fetch: async (_u, init) => ((cuerpo = JSON.parse(init.body)), respuesta({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })) });
    await p.redactar({ ...entrada, salidas });
    return { instrucciones: cuerpo.systemInstruction.parts[0].text as string, contenido: JSON.parse(cuerpo.contents[0].parts[0].text) };
  };

  it('el modelo recibe el resumen de los anillos (conteos por grupo, nivel y porcentaje), sin coordenadas ni nombres de servicios', async () => {
    const { contenido } = await pedir([anillos]);
    const hechos = JSON.parse(contenido.FACTS);
    expect(hechos).toEqual([{ radios: [1000, 1500], anillos: [{ radioM: 1000, total: 4, porGrupo: { Salud: 3, 'Comida fuera de casa': 1 } }, { radioM: 1500, total: 6, porGrupo: { Salud: 4, 'Comida fuera de casa': 2 } }], semaforo: { nivel: 'ambar', pct: 54.2, nota: 'Convención del proyecto, no una norma.' } }]);
    expect(contenido.FACTS).not.toMatch(/-16\.4|Cl[ií]nica/);
  });

  it('la regla de «nunca dar un puntaje» permite citar el indicador solo como lo devolvió la herramienta, con su salvedad', async () => {
    const { instrucciones } = await pedir([anillos]);
    expect(instrucciones).not.toMatch(/never give a score/);
    expect(instrucciones).toMatch(/never invent or compute a score/);
    expect(instrucciones).toMatch(/traffic-light/);
    expect(instrucciones).toMatch(/convention/i);
    expect(instrucciones).toMatch(/not a recommendation/);
    expect(instrucciones).toMatch(/never rank listings/);
  });
});
