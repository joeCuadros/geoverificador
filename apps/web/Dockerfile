# GeoVerificador (apps/web) para Dokploy / Docker.
#
# CONTEXTO DE CONSTRUCCIÓN: la raíz del repositorio (la aplicación depende de packages/* y de los datos de apps/estatica/public/data).
#   docker build -f apps/web/Dockerfile -t geoverificador-web .
#
# Variables en tiempo de ejecución: DATABASE_URL (obligatoria, postgres://…?sslmode=disable en la red interna de Docker), AVISOS_PUBLICAR, GEMINI_API_KEY,
# SEMAFORO_PESOS, *_LIMITE_HORA y PREPARAR_BASE. Ver docs/despliegue-dokploy.md.

ARG NODE_VERSION=24

# --- Compilación ------------------------------------------------------------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV CI=true
ENV NEXT_TELEMETRY_DISABLED=1
# La versión de pnpm la fija `packageManager` en package.json.
RUN corepack enable
WORKDIR /app

# Solo los manifiestos y el lockfile: esta capa se reutiliza mientras no cambien las dependencias.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/estatica/package.json apps/estatica/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/agente/package.json packages/agente/package.json
COPY packages/datos/package.json packages/datos/package.json
COPY packages/dominio/package.json packages/dominio/package.json
# Solo apps/web y los paquetes de los que depende (agente, datos, dominio); no el backend Nest ni las pruebas de la raíz.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter "@geoverificador/web..."

COPY apps/web apps/web
COPY packages packages
COPY apps/estatica/public/data apps/estatica/public/data
# Los tipos del paquete de dominio no están en git (/packages/dominio/tipos/): `next build` los necesita para revisar los tipos.
RUN pnpm --filter @geoverificador/web exec tsc -p /app/packages/dominio/tsconfig.tipos.json
# NEXT_OUTPUT=standalone: Next arma .next/standalone con el servidor y solo los módulos que usa (ver apps/web/next.config.mjs).
RUN NEXT_OUTPUT=standalone pnpm --filter @geoverificador/web build

# --- Ejecución --------------------------------------------------------------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
WORKDIR /app

# El servidor independiente: apps/web/server.js, sus node_modules y package.json.
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public apps/web/public

# Lo que necesita la preparación de la base (`packages/datos/src/cli.ts preparar`, Node 24 ejecuta TypeScript sin compilar): los fuentes de datos y dominio,
# las migraciones y los archivos públicos que se cargan en la base (apps/estatica/public/data).
COPY --from=build --chown=node:node /app/packages/datos/src packages/datos/src
COPY --from=build --chown=node:node /app/packages/datos/migraciones packages/datos/migraciones
COPY --from=build --chown=node:node /app/packages/dominio/src packages/dominio/src
COPY --from=build --chown=node:node /app/apps/estatica/public/data apps/estatica/public/data
COPY --chown=node:node apps/web/docker-entrypoint.sh /app/docker-entrypoint.sh

# Los paquetes `@geoverificador/*` y `pg` se resuelven desde packages/datos/src con estos enlaces (el servidor independiente ya trae los módulos, pero en
# apps/web/node_modules). Node sigue el enlace hasta packages/…, fuera de node_modules, así que puede ejecutar los .ts.
RUN mkdir -p node_modules/@geoverificador node_modules/@electric-sql apps/web/.next/cache \
 && ln -s ../../packages/dominio node_modules/@geoverificador/dominio \
 && ln -s ../../packages/datos node_modules/@geoverificador/datos \
 && ln -s ../apps/web/node_modules/pg node_modules/pg \
 && ln -s ../../apps/web/node_modules/@electric-sql/pglite node_modules/@electric-sql/pglite \
 && ln -s ../../apps/web/node_modules/@electric-sql/pglite-postgis node_modules/@electric-sql/pglite-postgis \
 && sed -i 's/\r$//' /app/docker-entrypoint.sh \
 && chmod +x /app/docker-entrypoint.sh \
 && chown -R node:node apps/web/.next/cache

USER node
EXPOSE 3000
# La preparación de la base (migraciones y datos) corre antes del servidor: la primera vez tarda; start-period lo tolera.
HEALTHCHECK --interval=30s --timeout=5s --start-period=240s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/salud').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "apps/web/server.js"]
