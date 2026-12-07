-- Solo referencia: el despliegue no corre migraciones y NO hay un mecanismo de arranque para UPDATE de datos;
-- esto se corre a mano una sola vez (es idempotente) si se quiere dejar limpios los avisos viejos.
-- No es urgente: el frontend ya redirige las direcciones viejas (/operaciones/viajes -> /custodias/viajes, etc.).
--
-- Custodias volvió a tener su propio menú (aparte de Operaciones). Los avisos ya guardados («Notification.link»)
-- que apuntan a las direcciones viejas pasan a las nuevas, conservando lo que lleven detrás (?id=, ?nueva=1, ?sub=).
UPDATE "Notification"
SET "link" = '/custodias/viajes' || substr("link", length('/operaciones/viajes') + 1)
WHERE "link" = '/operaciones/viajes' OR "link" LIKE '/operaciones/viajes?%';

UPDATE "Notification"
SET "link" = '/custodias/configuracion' || substr("link", length('/operaciones/viajes/configuracion') + 1)
WHERE "link" = '/operaciones/viajes/configuracion' OR "link" LIKE '/operaciones/viajes/configuracion?%';

UPDATE "Notification"
SET "link" = '/custodias'
WHERE "link" IN ('/operaciones?vista=custodias', '/custodias/dashboard', '/custodias/gemebot');

UPDATE "Notification"
SET "link" = '/custodias/configuracion?sub=' || substring("link" from 'sub=([a-z]+)')
WHERE "link" LIKE '/operaciones/configuracion?pestana=custodias&sub=%';

UPDATE "Notification"
SET "link" = '/custodias/configuracion'
WHERE "link" = '/operaciones/configuracion?pestana=custodias';
