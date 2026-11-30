# Despliegue de apps/web en Dokploy

La aplicación web nueva (`apps/web`, Next.js) se despliega como **una aplicación de Dokploy construida con Dockerfile** más **un servicio PostgreSQL con PostGIS** en la red interna de Docker. Nada de esto afecta al sitio estático de Vercel (`apps/estatica`).

## 1. Servicio de base de datos

En el proyecto de Dokploy: *Create Service → Database → PostgreSQL*.

| Ajuste | Valor |
|---|---|
| Docker Image | `postgis/postgis:16-3.4` (la migración 0001 ejecuta `CREATE EXTENSION postgis`) |
| Database Name | `geoverificador` |
| Database User / Password | los que elija (el usuario crea la extensión: use el usuario por omisión de la imagen) |
| External Port | **vacío** (la base solo se alcanza por la red interna) |

Dokploy muestra el *Internal Host* (el nombre del servicio, p. ej. `geoverificador-db-abc123`). Con él se arma `DATABASE_URL`.

## 2. Aplicación

*Create Service → Application*, y en la pestaña *General*:

| Ajuste | Valor |
|---|---|
| Provider | Git (URL pública del repositorio y la rama a desplegar) |
| Build Type | **Dockerfile** |
| Docker File | **`apps/web/Dockerfile`** |
| Docker Context Path | **`.`** (la raíz del repositorio: la imagen necesita `packages/*` y `apps/estatica/public/data`) |
| Docker Build Stage | vacío (la última etapa, `runtime`) |
| Dominio → puerto del contenedor | **3000** |
| Ruta de comprobación de salud | `GET /api/salud` (200 con la base migrada; 503 si no) |

Por qué `apps/web/Dockerfile` y no uno en la raíz: el archivo queda junto a la aplicación que construye y la raíz se reserva para un futuro Dockerfile de `apps/api`; el contexto sigue siendo la raíz, que es lo que importa. El `.dockerignore` está en la raíz.

La imagen: Node 24 (ejecuta TypeScript sin compilar, como `pnpm bd:*`), `pnpm install --frozen-lockfile --filter @geoverificador/web...`, `next build` con `NEXT_OUTPUT=standalone` (servidor mínimo en `apps/web/server.js`), usuario `node` sin privilegios, `PORT=3000`, `HOSTNAME=0.0.0.0`. La construcción tarda unos minutos la primera vez; después reutiliza la capa de dependencias.

### Variables de entorno (pestaña *Environment*, en tiempo de ejecución)

| Variable | Obligatoria | Qué hace |
|---|---|---|
| `DATABASE_URL` | **sí** | `postgres://USUARIO:CLAVE@HOST_INTERNO:5432/geoverificador?sslmode=disable`. El `?sslmode=disable` es necesario: el cliente exige TLS para cualquier servidor que no sea `localhost`, y la imagen de PostGIS no lo ofrece. Si falta, el arranque falla con una pista en el registro. |
| `AVISOS_PUBLICAR` | no | `ninguna` (por omisión), `permitidas` o `todas`. Regla de publicación de avisos de terceros (ADR 0002). Sin definir, la aplicación no muestra ningún aviso aunque la base los tenga. |
| `GEMINI_API_KEY` | no | Activa el modelo de lenguaje del asistente. Sin ella el chat funciona solo con reglas. |
| `GEMINI_MODEL` | no | Modelo de Gemini; por omisión el que fija `packages/agente`. |
| `SEMAFORO_PESOS` | no | Pesos del semáforo (ADR 0009): un JSON parcial tal cual (empieza con `{`) o la ruta de un archivo dentro del contenedor. Un valor roto se registra y se usan los pesos por omisión. |
| `ENTORNO_LIMITE_HORA` | no | Solicitudes por hora y por cliente a `/api/entorno` (por omisión 120). Igual, cada una con su valor por omisión: `FICHA_LIMITE_HORA` 120, `BUSCAR_LIMITE_HORA` 300, `CAPAS_LIMITE_HORA` 3000, `VIAJE_LIMITE_HORA` 600, `AGENTE_LIMITE_HORA` 30, `AGENTE_ESTADO_LIMITE_HORA` 240. Los límites viven en la memoria del proceso: no se comparten entre réplicas. |
| `PGPOOL_MAX` | no | Conexiones máximas por proceso a PostgreSQL (por omisión 5). |
| `PREPARAR_BASE` | no | `1` (por omisión) migra y carga los datos al arrancar; `0`, `false`, `no` u `off` lo omite. |
| `PREPARAR_ESPERA_SEG` | no | Segundos que el arranque espera a que la base responda (por omisión 90). |

`AUTH_*`, `GOOGLE_*` y `GEMINI_API_KEY` del sitio estático de Vercel (`apps/estatica/api`) **no** las lee `apps/web`: la web nueva no tiene inicio de sesión. Solo `GEMINI_API_KEY` y `GEMINI_MODEL` se comparten con el asistente.

## 3. Qué pasa al arrancar el contenedor

`apps/web/docker-entrypoint.sh` corre `node packages/datos/src/cli.ts preparar` antes del servidor (con `PREPARAR_BASE=1`):

1. Espera hasta `PREPARAR_ESPERA_SEG` segundos a que la base acepte consultas (el servicio de base puede arrancar después de la aplicación), registrando cada intento.
2. Aplica las migraciones de `packages/datos/migraciones` (una vez cada una, en transacción; si el contenido de una ya aplicada cambió, se detiene).
3. Carga los 57 archivos de `apps/estatica/public/data` (distritos, zonas del PDM, lugares de equipamiento, paraderos y rutas, peligros, concesiones, censo por manzana, documentos…) y siembra el catálogo de fuentes. Un archivo se carga entero o no se carga, y **no se vuelve a cargar si su SHA-256 no cambió**: repetirlo en cada arranque o en cada despliegue es seguro, no duplica filas y con la base ya cargada tarda unos segundos.

Tiempos de referencia (medidos con PGlite local): la primera carga completa, unos 10 s; las siguientes, menos de 2 s. Contra PostgreSQL en otro contenedor se espera del mismo orden (de decenas de segundos como máximo). El `HEALTHCHECK` de la imagen tiene un `start-period` de 240 s por esa primera carga.

Códigos de salida de la preparación y qué hace el contenedor:

| Salida | Significado | Contenedor |
|---|---|---|
| 0 | Migrado y cargado | arranca |
| 1 | No hay base tras la espera, `DATABASE_URL` inválida o falló una migración | **no arranca** (el despliegue falla y el registro dice por qué) |
| 3 | La base está migrada pero algún archivo de datos no cargó | arranca; el registro lista los archivos con error. `/api/salud` informa `archivos_dato` para ver cuántos hay cargados |

Con más de una réplica, la preparación de cada una corre sin coordinarse: despliegue con **una réplica** (o ponga `PREPARAR_BASE=0` en las demás).

Verificación tras el despliegue: `GET https://SU_DOMINIO/api/salud` debe responder `{"estado":"ok","base":"postgres","migraciones":5,"archivos_dato":57}`.

## 4. Avisos de venta y alquiler (opcional)

Los avisos no están en el repositorio (son datos de terceros, ADR 0002): se recolectan localmente (`pnpm datos:avisos`, luego `pnpm avisos:ingerir`) y viven en la base local PGlite (`.pglite`). Para llevarlos a la base del despliegue hay un respaldo de ida y vuelta, que conserva ids, historial de precios, ficha de entorno y coordenadas.

**En su máquina**, con la base local (desde la raíz del repositorio; pasar el archivo como argumento evita que PowerShell cambie la codificación de una redirección):

```bash
DATABASE_URL=pglite://.pglite node packages/datos/src/cli.ts exportar-avisos avisos.jsonl
```

(sin archivo escribe el JSONL en la salida estándar; los mensajes van a stderr). Es una orden de solo lectura sobre la base local.

**En el servidor**, sin abrir el puerto de PostgreSQL, ejecutando la orden dentro del contenedor de la aplicación y pasándole el archivo por la entrada estándar (la `DATABASE_URL` del contenedor ya apunta a la base interna):

```bash
ssh USUARIO@SERVIDOR 'docker exec -i $(docker ps -q -f name=NOMBRE_DE_LA_APP | head -n 1) node packages/datos/src/cli.ts importar-avisos -' < avisos.jsonl
```

`NOMBRE_DE_LA_APP` es el *App Name* que Dokploy muestra en la aplicación (en Swarm el contenedor se llama `NOMBRE_DE_LA_APP.1.xxxx`). También sirve la terminal de Dokploy sobre el contenedor si sube antes el archivo a un volumen.

Comportamiento:

- El destino debe estar **sin avisos**: si ya tiene, la orden se niega y no cambia nada. Para sustituir lo que haya, agregue `--reemplazar` (borra los avisos y corridas del destino y los reemplaza por los del archivo; el tipo de cambio se conserva). Repetir la orden con `--reemplazar` deja el mismo resultado, sin duplicados.
- Es todo o nada (una transacción). Las secuencias de ids quedan después del mayor id importado, así que `pnpm avisos:ingerir` contra esa base sigue funcionando.
- Alternativa sin pasar por el respaldo: `DATABASE_URL=postgres://… node packages/datos/src/cli.ts avisos <corrida.json>` ya funciona contra PostgreSQL, pero necesita alcanzar la base (por ejemplo, un puerto externo temporal en el servicio de base de Dokploy; ciérrelo al terminar) y recalcula todo en vez de copiar lo ya calculado.
- Los avisos solo se **muestran** con `AVISOS_PUBLICAR=permitidas` o `todas`; con el valor por omisión están en la base pero la aplicación no los muestra.

## 5. Actualizar y revertir

- Cada despliegue reconstruye la imagen desde el repositorio. Si cambian los archivos de `apps/estatica/public/data` o hay migraciones nuevas, el arranque las aplica solo.
- Una migración ya aplicada no se edita (el arranque falla si cambió): se escribe una nueva. Revertir código no deshace migraciones.
- Reconstruir la base desde cero: borre el volumen del servicio de base y vuelva a desplegar; vuelva a importar los avisos con la sección 4.

## 6. Probar la imagen en su máquina

Con Docker disponible (desde la raíz del repositorio):

```bash
docker build -f apps/web/Dockerfile -t geoverificador-web .
docker run --rm -p 3000:3000 -e DATABASE_URL='postgres://usuario:clave@host.docker.internal:5432/geoverificador?sslmode=disable' geoverificador-web
curl http://localhost:3000/api/salud
```
