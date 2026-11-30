import { laBase } from '../../../lib/base.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/salud — la comprobación de salud del despliegue (Dokploy, Docker, un balanceador). 200 si la aplicación llega a la base y las tablas ya están migradas;
 * 503 si no. Sin límite de solicitudes y sin detalles del error en la respuesta (el motivo queda en el registro del servidor).
 * `archivos_dato` en 0 con estado «ok» es una base migrada pero sin datos cargados: el registro de arranque (preparar) dice por qué.
 */
export async function GET() {
  try {
    const base = await laBase();
    const f = (await base.consulta('SELECT (SELECT count(*) FROM migracion)::int AS migraciones, (SELECT count(*) FROM archivo_dato)::int AS archivos_dato'))[0];
    return Response.json({ estado: 'ok', base: base.motor, migraciones: f.migraciones, archivos_dato: f.archivos_dato }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error('Comprobación de salud: la base no responde o no está migrada:', e instanceof Error ? e.message : e);
    return Response.json({ estado: 'sin_base' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}
