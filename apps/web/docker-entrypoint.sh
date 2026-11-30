#!/bin/sh
# Arranque del contenedor de apps/web: prepara la base (migraciones y datos públicos) y luego ejecuta el servidor.
#
#   PREPARAR_BASE=1 (por omisión)  espera a la base, migra y carga apps/estatica/public/data; idempotente, se puede repetir en cada arranque.
#   PREPARAR_BASE=0                no toca la base (por ejemplo, si otra tarea ya la preparó).
#   PREPARAR_ESPERA_SEG=90         cuánto espera a que la base responda antes de rendirse.
#
# Si no hay base o una migración falla, el contenedor termina con error (el despliegue falla y el motivo queda en el registro). Si solo algún archivo de datos
# no cargó (salida 3), el servidor arranca igual y el registro dice cuáles; /api/salud muestra cuántos archivos hay cargados.
set -eu

case "${PREPARAR_BASE:-1}" in
  0 | false | no | off)
    echo "[entrada] PREPARAR_BASE desactivado: no se migra ni se cargan datos."
    ;;
  *)
    codigo=0
    node packages/datos/src/cli.ts preparar || codigo=$?
    case "$codigo" in
      0) ;;
      3) echo "[entrada] ADVERTENCIA: algunos archivos de datos no se cargaron (ver arriba). Se arranca el servidor igualmente." >&2 ;;
      *)
        echo "[entrada] ERROR: la preparación de la base terminó con código $codigo. No se arranca el servidor." >&2
        exit "$codigo"
        ;;
    esac
    ;;
esac

# Docker pone HOSTNAME con el id del contenedor; el servidor de Next debe escuchar en todas las interfaces.
export HOSTNAME=0.0.0.0
exec "$@"
