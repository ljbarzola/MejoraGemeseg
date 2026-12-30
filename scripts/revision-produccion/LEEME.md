# Revisión con copia de los datos de producción

Antes de fusionar una rama `claude/mejora-<id>`, Cloud Build hace dos copias de la base real, arranca el
servidor de `main` contra una y el de la rama contra la otra, y compara. Los datos no pasan por GitHub.

## Qué rechaza
- **Datos:** falta una tabla o columna, cambia un tipo, una columna nueva es obligatoria sin valor por defecto,
  hay menos filas o una columna queda con más valores vacíos. Además, tras usar la app, la rama no puede haber borrado más filas que `main`.
- **API:** una ruta GET sin parámetros que en `main` responde bien y en la rama no (o tarda más de 20 s).
- **Pantallas (1530x740):** en la rama y no en `main`: no carga, pantalla en blanco, «página no existe»/error,
  excepción de JavaScript o scroll horizontal.
- **Cualquier paso que no pueda correr** (falla cerrado).

Solo **avisa** (no rechaza): datos existentes modificados, más filas, tablas nuevas, rutas nuevas que no responden.

El registro muestra únicamente nombres de tablas, columnas, rutas, códigos y recuentos.

## Qué NO puede ver
- Guardar, editar, borrar o enviar: solo se usan lecturas (GET) y abrir pantallas; no se pulsa nada.
- Rutas con parámetro (`/:id`) ni las pantallas de detalle; ventanas modales y pestañas.
- Todo lo que necesita internet o claves (IA, Drive, correo, WhatsApp, SignWell, fotos en el bucket): falla igual en
  ambos lados, así que no se compara.
- Rutas que en `main` ya fallan (quedan como «no comparables»).
- Tareas programadas (`*-cron`), la extensión, la app de Android y el portal de clientes con sesión.
- Cambios en `backend/Dockerfile` (paquetes del sistema): la rama corre sobre la imagen de `main`.
- Si el cambio se puede revertir con los datos que deje escritos.

## Probar en esta PC
Necesita Docker Desktop y un volcado en formato «custom» (`pg_dump -Fc`). No usa ningún puerto de la PC.
```bash
docker exec gemeseg-postgres pg_dump -U postgres -Fc --no-owner --no-privileges gemeseg > local.dump
node scripts/revision-produccion/probar-local.mjs --volcado local.dump
```
En PowerShell el `>` daña el archivo: hacer el volcado desde Git Bash. `--rama <carpeta>` y `--main <carpeta>`
comparan dos copias del código; `--fase revisar` reutiliza lo ya compilado. La imagen de producción
(`...mejora-gemeseg-backend:latest`) debe estar en Docker: se usa como sistema base. La primera vez baja la imagen
de Playwright (unos 2 GB). Las imágenes `rev-img-*` quedan para repetir; se borran con `docker rmi`.

## Activar (una vez)
Proyecto `mejora-gemeseg`; pasar siempre `--project=mejora-gemeseg`.

1. **Usuario de solo lectura** en `gemeseg-db`. Conectado a la base de la app como su dueño:
   ```sql
   CREATE ROLE revision_lectura LOGIN PASSWORD '<contraseña larga, sin @ : / ? # %>';
   GRANT CONNECT ON DATABASE <base> TO revision_lectura;
   GRANT pg_read_all_data TO revision_lectura;
   ALTER ROLE revision_lectura SET default_transaction_read_only = on;
   ```
   Si Cloud SQL no deja conceder `pg_read_all_data`, usar `GRANT USAGE ON SCHEMA public`,
   `GRANT SELECT ON ALL TABLES` y `ON ALL SEQUENCES IN SCHEMA public`, más `ALTER DEFAULT PRIVILEGES` del dueño de
   las tablas (sin esto, una tabla nueva hace fallar el volcado). `pg_dump` 16 exige que el servidor sea 16 o menor.
2. **Secreto** `DATABASE_URL_LECTURA` en Secret Manager, sin salto de línea:
   `postgresql://revision_lectura:<contraseña>@localhost/<base>?host=/cloudsql/mejora-gemeseg:us-central1:gemeseg-db`
3. **Cuenta de servicio** `cloudbuild-revision` con solo: `roles/cloudsql.client` (proyecto),
   `roles/secretmanager.secretAccessor` (solo ese secreto), `roles/artifactregistry.reader` (solo `gemeseg-repo`),
   `roles/logging.logWriter` (proyecto). Sin permisos de despliegue ni de escritura.
4. **Disparador** de Cloud Build, con el nombre exacto `REVISION-DATOS` (`fusionar.yml` espera ese check): evento «push», rama `^claude/mejora-[0-9]+`, región a elección, cuenta
   `cloudbuild-revision`, configuración **en línea** (pegar `cloudbuild-revision.yaml`). No leerla del repositorio:
   saldría de la rama revisada. No activarlo para pull requests de forks.
5. Los scripts deben estar ya en `main` (la revisión los toma de ahí).
6. `fusionar.yml` ya no fusiona si `REVISION-DATOS` falla o no aparece en 50 minutos. Una fusión a mano no pasa
   por ese freno.

## Tiempo y costo
Medido solo en la PC (Docker Desktop, base local de 29 MB): compilar 16 a 22 min y revisar 7,5 a 8,5 min.
No medido en Cloud Build. El costo es el tiempo de máquina `E2_HIGHCPU_8` por revisión (tope 40 min); el precio por
minuto está en la página de precios de Cloud Build. No se publican imágenes ni queda nada almacenado.
