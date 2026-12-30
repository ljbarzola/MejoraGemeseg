#!/bin/sh
# Volcado de SOLO LECTURA de producción. Es el único paso que ve el secreto (DATABASE_URL_LECTURA).
# Uso: volcar.sh <ruta-del-proxy> <archivo-de-salida>
# No imprime la URL ni los mensajes de Postgres que la citan. Los registros quedan en /tmp del
# contenedor del paso, que desaparece al terminar.
set -u
PROXY="$1"
SALIDA="$2"
[ -n "${DATABASE_URL_LECTURA:-}" ] || { echo "volcado: falta el secreto de solo lectura"; exit 1; }

mkdir -p /cloudsql
"$PROXY" --unix-socket /cloudsql mejora-gemeseg:us-central1:gemeseg-db >/tmp/proxy.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null' EXIT
i=0
while [ ! -S /cloudsql/mejora-gemeseg:us-central1:gemeseg-db/.s.PGSQL.5432 ]; do
  i=$((i + 1))
  [ "$i" -gt 30 ] && { echo "volcado: el proxy de Cloud SQL no arrancó"; exit 1; }
  sleep 1
done

# libpq no entiende los parámetros propios de Prisma.
URL=$(printf '%s' "$DATABASE_URL_LECTURA" | tr -d '\r\n' |
  sed -E 's/([?&])(schema|connection_limit|pool_timeout|pgbouncer)=[^&]*/\1/g; s/\?&+/?/; s/&&+/\&/g; s/[?&]$//')

if ! pg_dump --dbname="$URL" --format=custom --no-owner --no-privileges --file="$SALIDA" 2>/tmp/volcado.log; then
  echo "volcado: pg_dump falló"
  grep -oE 'permission denied for [a-z]+ [A-Za-z0-9_."]+|server version mismatch' /tmp/volcado.log | head -5
  # Un volcado a medias no debe revisarse: se deja vacío y la revisión lo rechaza.
  : >"$SALIDA"
  exit 1
fi
echo "volcado: listo ($(du -h "$SALIDA" | cut -f1))"
