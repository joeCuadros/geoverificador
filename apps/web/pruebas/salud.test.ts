/** GET /api/salud: 200 con la base migrada, 503 sin detalles internos cuando la base no responde. */
import { describe, expect, it, vi } from 'vitest';

let falla: Error | null = null;
vi.mock('../lib/base.ts', () => ({
  laBase: async () => {
    if (falla) throw falla;
    return { motor: 'pglite', consulta: async () => [{ migraciones: 5, archivos_dato: 57 }] };
  },
}));

const { GET } = await import('../app/api/salud/route.ts');

describe('GET /api/salud', () => {
  it('responde 200 con el estado de la base', async () => {
    const r = await GET();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: 'ok', base: 'pglite', migraciones: 5, archivos_dato: 57 });
  });
  it('responde 503 sin el texto del error cuando la base falla', async () => {
    falla = new Error('connect ECONNREFUSED 10.0.0.5:5432 secreto');
    const silencio = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await GET();
    silencio.mockRestore();
    expect(r.status).toBe(503);
    const texto = await r.text();
    expect(JSON.parse(texto)).toEqual({ estado: 'sin_base' });
    expect(texto).not.toMatch(/ECONNREFUSED|secreto|10\.0/);
  });
});
