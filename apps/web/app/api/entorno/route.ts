import { avisoPorId } from '@geoverificador/datos/avisos';
import { laBase, publicar } from '../../../lib/base.ts';
import { entornoDePunto } from '../../../lib/entorno.ts';
import { clienteDe, crearLimitador } from '../../../lib/limite.ts';
import { losPesos } from '../../../lib/pesos.ts';
import { leerPunto } from '../../../lib/punto.ts';
import { leerRadios } from '../../../lib/radio.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const permitido = crearLimitador(Number(process.env.ENTORNO_LIMITE_HORA ?? 120), 3_600_000);

/**
 * GET /api/entorno?lat=…&lon=…&radios=1000,1500 — los servicios y peligros alrededor de un punto de Arequipa, repartidos en anillos (ADR 0009), con el semáforo.
 * GET /api/entorno?aviso=ID&radios=… — lo mismo alrededor de un aviso publicable (el que `AVISOS_PUBLICAR` deja mostrar).
 *
 * `radios`: metros separados por coma, de 100 a 5 000 y hasta tres; sin él, 1 000 y 1 500. Se normalizan (se acotan, se ordenan y se quitan repetidos) y la
 * respuesta dice los que se usaron. Salida: `{ punto, radios, metricas, cobertura, servicios, peligros, semaforo, pesos, fuentes, aviso }`; `aviso` es
 * `{ id, titulo, url }` si se pidió por aviso y null si no. Los pesos del semáforo son la convención del proyecto, o los de `SEMAFORO_PESOS` si el servidor los cambió.
 */
export async function GET(req: Request) {
  if (!permitido(clienteDe(req))) return Response.json({ error: 'Llegaste al límite de consultas de entorno por hora. Intenta más tarde.' }, { status: 429 });
  const params = new URL(req.url).searchParams;
  const radios = leerRadios(params);
  if (!radios.ok) return Response.json({ error: radios.error }, { status: 400 });

  try {
    const base = await laBase();
    let punto;
    let aviso: { id: number; titulo: string | null; url: string } | null = null;
    if (params.has('aviso')) {
      if (params.has('lat') || params.has('lon')) return Response.json({ error: 'Indica un aviso o un punto (lat y lon), no los dos.' }, { status: 400 });
      const id = Number(params.get('aviso'));
      if (!/^\d+$/.test(params.get('aviso') ?? '') || !Number.isSafeInteger(id) || id <= 0) return Response.json({ error: 'Indica el número del aviso, por ejemplo aviso=123.' }, { status: 400 });
      const a = await avisoPorId(base, id, publicar());
      if (!a) return Response.json({ error: 'No hay un aviso publicable con ese número.' }, { status: 404 });
      if (a.lat === null || a.lon === null) return Response.json({ error: 'Ese aviso no tiene una ubicación en el mapa.' }, { status: 422 });
      const lectura = leerPunto(new URLSearchParams({ lat: String(a.lat), lon: String(a.lon) }));
      if (!lectura.ok) return Response.json({ error: 'La ubicación de ese aviso está fuera de Arequipa.' }, { status: 422 });
      punto = lectura.punto;
      aviso = { id: a.id, titulo: a.titulo, url: a.url };
    } else {
      const lectura = leerPunto(params);
      if (!lectura.ok) return Response.json({ error: lectura.error }, { status: 400 });
      punto = lectura.punto;
    }
    return Response.json({ ...(await entornoDePunto(base, punto, radios.radios, losPesos())), aviso });
  } catch (e) {
    console.error('Error al medir el entorno:', e);
    return Response.json({ error: 'No se pudo medir el entorno de este punto. Intenta de nuevo.' }, { status: 500 });
  }
}
