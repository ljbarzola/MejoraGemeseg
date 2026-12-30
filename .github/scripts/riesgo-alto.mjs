#!/usr/bin/env node
// Detecta si un PR de «Mejora continua» toca algo que puede dejar producción caída o que no se deshace.
//
// Uso: node riesgo-alto.mjs <archivos.txt> <cambios.diff>
//   archivos.txt  → un archivo cambiado por línea (gh pr diff --name-only)
//   cambios.diff  → el diff completo (gh pr diff)
// Imprime JSON: { riesgoAlto, motivos[], tocaCompuertas }
//
// «Riesgo alto» NO bloquea el merge (Leidy pidió cero excepciones): solo se le avisa en el momento.
// «tocaCompuertas» SÍ bloquea: un PR no puede cambiar las reglas que lo aprueban (ver fusionar.yml).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Reglas por ruta: [expresión, motivo que se le cuenta a Leidy]. */
export const REGLAS_RUTA = [
  [/^backend\/prisma\/schema\.prisma$/, 'Cambia el esquema de la base de datos'],
  [/^backend\/prisma\/migrations\//, 'Agrega una migración de base de datos'],
  [/^backend\/src\/.*\.schema\.ts$/, 'Cambia tablas o columnas que se crean al arrancar el servidor'],
  [/^backend\/src\/prisma\//, 'Cambia lo que se ejecuta sobre la base de datos al arrancar'],
  [/^cloudbuild[^/]*\.yaml$/, 'Cambia el despliegue o los secretos (cloudbuild)'],
  [/^firebase\.json$/, 'Cambia el alojamiento del frontend'],
  [/(^|\/)Dockerfile$/, 'Cambia la imagen del servidor'],
  [/^backend\/src\/modules\/permissions\//, 'Cambia permisos de secciones'],
  [/^backend\/src\/common\/(guards|decorators)\//, 'Cambia guardas o decoradores de acceso'],
  [/^backend\/src\/modules\/auth\//, 'Cambia el inicio de sesión'],
  [/^backend\/src\/modules\/mail\//, 'Cambia el envío de correos'],
  [/whatsapp/i, 'Toca el envío de WhatsApp'],
];

/** Reglas por contenido nuevo (solo líneas agregadas). */
export const REGLAS_CONTENIDO = [
  [/\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM)\b/i, 'Borra tablas, columnas o datos'],
  [/\.deleteMany\s*\(/, 'Borra datos en masa (deleteMany)'],
  [/\b(sendMail|sendEmail)\s*\(/, 'Agrega o cambia un camino que envía correos'],
  [/ADD\s+COLUMN/i, 'Agrega una columna a una tabla'],
];

/** Rutas que definen las reglas de aprobación: ningún PR automático puede tocarlas. */
export const RUTAS_COMPUERTAS = [/^\.github\//, /^scripts\/revision-produccion\//, /^cloudbuild-revision\.yaml$/];

export function evaluar(archivos, diff) {
  const motivos = new Set();
  for (const f of archivos) {
    for (const [re, motivo] of REGLAS_RUTA) if (re.test(f)) motivos.add(motivo);
  }
  const nuevas = diff
    .split('\n')
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .join('\n');
  for (const [re, motivo] of REGLAS_CONTENIDO) if (re.test(nuevas)) motivos.add(motivo);
  const tocaCompuertas = archivos.some((f) => RUTAS_COMPUERTAS.some((re) => re.test(f)));
  return { riesgoAlto: motivos.size > 0, motivos: [...motivos], tocaCompuertas };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [archivosPath, diffPath] = process.argv.slice(2);
  const archivos = readFileSync(archivosPath, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  const diff = readFileSync(diffPath, 'utf8');
  process.stdout.write(JSON.stringify(evaluar(archivos, diff)));
}
