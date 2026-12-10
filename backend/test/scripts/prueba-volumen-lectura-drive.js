/**
 * Prueba de volumen de la lectura de Drive del padrón, SIN Drive real (2026-12-10).
 *
 *   node test/scripts/prueba-volumen-lectura-drive.js <arbol.json> [escenario]
 *
 * Usa el código compilado (`npm run build` antes), la BD local de DATABASE_URL y una EMPRESA DE PRUEBA (id 987001) que
 * NO existe como empresa real: sus filas se crean y se borran aquí (OpGuardia, RrhhDriveCarpeta, RrhhDriveLectura).
 * El árbol sale de `generar-drive-grande.js` (y su `.personas.json`). Escenarios:
 *   completa      lectura completa con 8 % de respuestas 429 y 2 % de 503 simuladas, páginas de 1000.
 *   incremental   lectura completa y, justo después, otra incremental sin cambios; luego se cambia algo y otra incremental.
 *   corte         lectura que se mata a la mitad (kill -9 del proceso) y se retoma sola en otro proceso.
 *   sin-errores   completa sin errores simulados (línea base de llamadas y tiempo).
 * Nunca llama a Google: fuerza DRIVE_LECTURA_SIMULADA=true.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const EMPRESA = 987001;
const arbolPath = path.resolve(process.argv[2] || '');
const escenario = process.argv[3] || 'completa';
const esHijo = process.argv.includes('--hijo');
if (!fs.existsSync(arbolPath)) {
  console.error('Falta el árbol de prueba (genéralo con generar-drive-grande.js)');
  process.exit(1);
}
process.env.NODE_ENV = 'test';
process.env.DRIVE_LECTURA_SIMULADA = 'true';
process.env.DRIVE_LECTURA_FIXTURE = arbolPath;
process.env.DRIVE_LECTURA_SIN_LATIDO_MS = '3000';
process.env.DRIVE_LECTURA_SIM_PAGINA = '1000';
process.env.DRIVE_LECTURA_SIM_LATENCIA_MS = process.env.DRIVE_LECTURA_SIM_LATENCIA_MS || '4';
if (escenario === 'sin-errores' || escenario === 'incremental') {
  process.env.DRIVE_LECTURA_SIM_429 = '0';
  process.env.DRIVE_LECTURA_SIM_503 = '0';
} else {
  process.env.DRIVE_LECTURA_SIM_429 = '8';
  process.env.DRIVE_LECTURA_SIM_503 = '2';
}

const dist = path.join(__dirname, '..', '..', 'dist');
const { PrismaService } = require(path.join(dist, 'prisma', 'prisma.service'));
const { DriveLecturaService } = require(path.join(dist, 'modules', 'personal', 'padron', 'drive-lectura.service'));

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function preparar(prisma) {
  await prisma.$executeRawUnsafe(`DELETE FROM "RrhhDriveCarpeta" WHERE "companyId" = ${EMPRESA}`);
  await prisma.$executeRawUnsafe(`DELETE FROM "RrhhDriveLectura" WHERE "companyId" = ${EMPRESA}`);
  await prisma.$executeRawUnsafe(`DELETE FROM "OpGuardia" WHERE "companyId" = ${EMPRESA}`);
  const personas = JSON.parse(fs.readFileSync(`${arbolPath}.personas.json`, 'utf8'));
  for (const p of personas) {
    await prisma.$executeRaw`INSERT INTO "OpGuardia" ("companyId","cedula","claveRrhh","nombre","origen","cargo","areaOrg") VALUES (${EMPRESA}, ${p.cedula}, ${p.cedula}, ${p.nombre}, 'PRUEBA', 'Guardia', 'SEGURIDAD')`;
  }
  return personas.length;
}

async function limpiar(prisma) {
  await prisma.$executeRawUnsafe(`DELETE FROM "RrhhDriveCarpeta" WHERE "companyId" = ${EMPRESA}`);
  await prisma.$executeRawUnsafe(`DELETE FROM "RrhhDriveLectura" WHERE "companyId" = ${EMPRESA}`);
  await prisma.$executeRawUnsafe(`DELETE FROM "OpGuardia" WHERE "companyId" = ${EMPRESA}`);
}

/** Espera a que termine la lectura y mide tiempo y memoria (pico de RSS y de heap). */
async function medir(servicio, etiqueta, esperaMaxMs = 600000, inicio = Date.now()) {
  let picoRss = 0;
  let picoHeap = 0;
  const muestreo = setInterval(() => {
    const m = process.memoryUsage();
    picoRss = Math.max(picoRss, m.rss);
    picoHeap = Math.max(picoHeap, m.heapUsed);
  }, 100);
  let actual;
  while (Date.now() - inicio < esperaMaxMs) {
    actual = (await servicio.estado(EMPRESA)).actual;
    if (actual && actual.estado !== 'EN_CURSO') break;
    await dormir(300);
  }
  clearInterval(muestreo);
  const seg = (Date.now() - inicio) / 1000;
  const r = actual?.resumen;
  console.log(`\n=== ${etiqueta} ===`);
  console.log(`estado=${actual?.estado} fase=${actual?.fase} tiempo=${seg.toFixed(1)} s  RSS pico=${(picoRss / 1048576).toFixed(0)} MB  heap pico=${(picoHeap / 1048576).toFixed(0)} MB`);
  console.log(`carpetas: total=${actual?.carpetasTotal} leídas=${actual?.carpetasLeidas} sinCambios=${actual?.carpetasSinCambios} conError=${actual?.carpetasConError}`);
  console.log(`consultas a Drive=${actual?.llamadasDrive} reintentos=${actual?.reintentos} tramos=${actual?.tramos} error=${actual?.error ?? '-'}`);
  if (r) console.log(`resumen: con carpeta=${r.conCarpeta} sin carpeta=${r.sinCarpeta} todoBien=${r.todoBien} conProblemas=${r.conProblemas} huérfanas=${r.huerfanas} duplicadas=${r.duplicadas} vacías=${r.vacias} sinAcceso=${r.sinAcceso} cédulaMalEscrita=${r.cedulaMalEscrita} nombreDistinto=${r.nombreDistinto} faltanDocs=${r.faltanDocumentos}`);
  return actual;
}

(async () => {
  const prisma = new PrismaService();
  await prisma.onModuleInit();
  const servicio = new DriveLecturaService(prisma);
  try {
    if (esHijo) {
      // Proceso que será «cortado»: arranca la lectura y sigue hasta que lo maten.
      await servicio.iniciar(EMPRESA, 1, true);
      await dormir(600000);
      return;
    }
    const n = await preparar(prisma);
    console.log(`Empresa de prueba ${EMPRESA}: ${n} personas; árbol ${(fs.statSync(arbolPath).size / 1048576).toFixed(1)} MB`);

    if (escenario === 'completa' || escenario === 'sin-errores') {
      const t = Date.now();
      await servicio.iniciar(EMPRESA, 1, true);
      await medir(servicio, `lectura completa (${escenario})`, 600000, t);
    } else if (escenario === 'incremental') {
      let t = Date.now();
      await servicio.iniciar(EMPRESA, 1, true);
      await medir(servicio, 'lectura completa', 600000, t);
      t = Date.now();
      await servicio.iniciar(EMPRESA, 1, false);
      await medir(servicio, 'incremental SIN cambios', 600000, t);
      // Cambia algo en el árbol: 5 subcarpetas con fecha nueva y archivos nuevos, y 3 carpetas de persona con un archivo nuevo.
      const arbol = JSON.parse(fs.readFileSync(arbolPath, 'utf8'));
      const subs = arbol.nodos.filter((x) => x.carpeta && x.name === 'Contratos').slice(0, 5);
      let k = 0;
      for (const s of subs) {
        s.modifiedTime = '2026-12-10T12:00:00.000Z';
        arbol.nodos.push({ id: `NUEVOARCH${String(++k).padStart(6, '0')}x`, name: 'Contrato nuevo.pdf', parentId: s.id, carpeta: false, mimeType: 'application/pdf', modifiedTime: '2026-12-10T12:00:00.000Z' });
      }
      const personasCarpetas = arbol.nodos.filter((x) => x.carpeta && x.name.startsWith('EJEMPLO GRANDE')).slice(10, 13);
      for (const f of personasCarpetas) arbol.nodos.push({ id: `NUEVOARCH${String(++k).padStart(6, '0')}x`, name: 'Certificado nuevo.pdf', parentId: f.id, carpeta: false, mimeType: 'application/pdf', modifiedTime: '2026-12-10T12:00:00.000Z' });
      const copia = arbolPath.replace(/\.json$/, '.cambiado.json');
      fs.writeFileSync(copia, JSON.stringify(arbol));
      process.env.DRIVE_LECTURA_FIXTURE = copia;
      t = Date.now();
      await servicio.iniciar(EMPRESA, 1, false);
      await medir(servicio, 'incremental CON 5 subcarpetas y 3 carpetas cambiadas', 600000, t);
      fs.unlinkSync(copia);
    } else if (escenario === 'corte') {
      const hijo = spawn(process.execPath, [__filename, arbolPath, escenario, '--hijo'], { stdio: 'inherit', env: process.env });
      await dormir(Number(process.env.CORTE_A_MS || 5000));
      hijo.kill('SIGKILL');
      await dormir(300);
      const antes = (await servicio.estado(EMPRESA)).actual;
      console.log(`\nProceso cortado. Al momento del corte: fase=${antes?.fase} leídas=${antes?.carpetasLeidas}/${antes?.carpetasTotal} estado=${antes?.estado}`);
      // Otro proceso (este) retoma: estado() la reclama cuando el latido está viejo (3 s en la prueba).
      const t = Date.now();
      const final = await medir(servicio, 'lectura retomada tras el corte', 600000, t);
      const filas = await prisma.$queryRaw`SELECT count(*)::int AS n FROM "RrhhDriveCarpeta" WHERE "companyId" = ${EMPRESA} AND "leidaEn" IS NOT NULL`;
      console.log(`carpetas con lectura guardada=${filas[0].n}; tramos=${final?.tramos} (más de 1 = se retomó)`);
    }
  } finally {
    if (!esHijo) await limpiar(prisma);
    await prisma.$disconnect();
    process.exit(0);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
