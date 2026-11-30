import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Raíz del monorepo: Next debe rastrear los archivos desde aquí para incluir los paquetes del espacio de trabajo en la salida independiente. */
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * NEXT_OUTPUT=standalone (lo fija el Dockerfile) arma `.next/standalone`, un servidor con solo lo necesario para correr (`node apps/web/server.js`).
 * Sin la variable no cambia nada: el desarrollo, `next start` y las pruebas de extremo a extremo siguen igual.
 */
const independiente = process.env.NEXT_OUTPUT === 'standalone';

/** Los paquetes del repositorio se publican como TypeScript: Next los compila. PGlite y pg se cargan tal cual en el servidor. */
export default {
  // NEXT_DIST_DIR separa la compilación de las pruebas de extremo a extremo de la del servidor de desarrollo (no pisa su carpeta .next).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['@geoverificador/agente', '@geoverificador/datos', '@geoverificador/dominio'],
  serverExternalPackages: ['@electric-sql/pglite', '@electric-sql/pglite-postgis', 'pg'],
  poweredByHeader: false,
  ...(independiente ? { output: 'standalone', outputFileTracingRoot: raiz } : {}),
};
