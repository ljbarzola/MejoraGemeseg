# Permisos de la empresa — ahora en «Documentos» (2026-12-18)

El módulo «Permisos» (`/operaciones/permisos`, `/contratacion-publica/permisos`, `operaciones-permisos/`, tablas `OpPermiso*`) se retiró. Lo reemplaza el módulo **Documentos**, pestaña «Documentos» (`/documentos?pestana=documentos`): ver `.agents/modules/documentos.md`.

- Las rutas viejas redirigen a esa pestaña; el menú de Operaciones y de Contratación Pública tiene el atajo «Documentos de la empresa».
- La tarjeta del Resumen del Dashboard de CP es ahora `<DocumentosTarjeta />`.
- Las tablas `OpPermisoTipo`, `OpPermiso` y `OpPermisoConfig` que ya existan en una base NO se borran: solo dejan de usarse (no se migran datos).
- La clave de aviso por correo `notificaciones:permisos` ya no existe; los avisos de Documentos van solo a la campana.
