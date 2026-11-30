/**
 * preparar.ts — Deja una base lista para servir la aplicación web: espera a que el servidor responda, aplica las migraciones y carga los archivos de
 * apps/estatica/public/data. Es idempotente: una migración aplicada no se repite y un archivo cuyo SHA-256 no cambió no se toca (ver cargar.ts),
 * de modo que correrlo en cada arranque del contenedor es seguro y, con la base ya cargada, tarda segundos.
 *
 * Una migración que falla detiene todo (error de despliegue). Un archivo de datos que falla se registra y se sigue con los demás: el resultado lo dice.
 */
import { abrirBase, type Base } from './cliente.ts';
import { cargarArchivo, listarArchivos, sembrarFuentes } from './cargar.ts';
import { migrar } from './migrar.ts';

export type Registro = (mensaje: string) => void;

export interface ResultadoPreparacion {
  migraciones: string[];
  cargados: number;
  sinCambios: number;
  /** Archivos que no se pudieron cargar, con el motivo. */
  fallos: { ruta: string; motivo: string }[];
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pistaDeConexion(motivo: string): string {
  if (/SSL/i.test(motivo)) return ' Pista: una base en la red interna de Docker no ofrece SSL; agregue «?sslmode=disable» al final de DATABASE_URL.';
  return '';
}

/** Abre la base y espera hasta `segundos` a que acepte consultas (en un despliegue el servicio de base puede arrancar después de la aplicación). */
export async function abrirConEspera(
  url: string | undefined,
  { segundos = 90, pausaMs = 2000, registro = () => {} }: { segundos?: number; pausaMs?: number; registro?: Registro } = {},
): Promise<Base> {
  const limite = Date.now() + segundos * 1000;
  for (let intento = 1; ; intento++) {
    let base: Base | null = null;
    try {
      base = await abrirBase(url);
      await base.consulta('SELECT 1');
      return base;
    } catch (e) {
      await base?.cerrar().catch(() => {});
      const motivo = e instanceof Error ? e.message : String(e);
      // Un error de configuración no se arregla esperando.
      if (/DATABASE_URL debe empezar|Falta DATABASE_URL/.test(motivo) || Date.now() + pausaMs > limite) throw new Error(`${motivo}${pistaDeConexion(motivo)}`);
      registro(`La base aún no responde (intento ${intento}): ${motivo}. Reintento en ${pausaMs / 1000} s.`);
      await pausa(pausaMs);
    }
  }
}

/** Migra y carga. `carpetaDatos` es apps/estatica/public/data (o su copia en la imagen). */
export async function prepararBase(base: Base, carpetaDatos: string, registro: Registro = () => {}): Promise<ResultadoPreparacion> {
  const migraciones = await migrar(base);
  registro(migraciones.length ? `Migraciones aplicadas: ${migraciones.join(', ')}` : 'Migraciones: la base ya está al día.');

  await sembrarFuentes(base);
  const rutas = listarArchivos(carpetaDatos);
  registro(`Datos: ${rutas.length} archivos en ${carpetaDatos}.`);
  const resultado: ResultadoPreparacion = { migraciones, cargados: 0, sinCambios: 0, fallos: [] };
  for (const [i, ruta] of rutas.entries()) {
    const inicio = Date.now();
    try {
      const r = await cargarArchivo(base, carpetaDatos, ruta);
      if (r.estado === 'cargado') {
        resultado.cargados++;
        registro(`[${i + 1}/${rutas.length}] cargado ${ruta} → ${r.tabla} (${r.registros} registros, ${((Date.now() - inicio) / 1000).toFixed(1)} s)`);
      } else resultado.sinCambios++;
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      resultado.fallos.push({ ruta, motivo });
      registro(`[${i + 1}/${rutas.length}] FALLÓ ${ruta}: ${motivo}`);
    }
  }
  // Solo si todo cargó se quitan de la base los archivos que ya no existen.
  if (!resultado.fallos.length) {
    const enBase = await base.consulta<{ ruta: string }>('SELECT ruta FROM archivo_dato');
    for (const { ruta } of enBase) if (!rutas.includes(ruta)) await base.consulta('DELETE FROM archivo_dato WHERE ruta = $1', [ruta]);
  }
  registro(`Datos: ${resultado.cargados} cargados, ${resultado.sinCambios} sin cambios, ${resultado.fallos.length} con error.`);
  return resultado;
}
