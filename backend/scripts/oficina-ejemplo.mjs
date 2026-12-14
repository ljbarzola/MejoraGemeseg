// Datos de EJEMPLO para ver la «Oficina de agentes» llena sin gastar IA.
//
//   node scripts/oficina-ejemplo.mjs --empresa <companyId>   inserta las filas de ejemplo
//   node scripts/oficina-ejemplo.mjs                          igual, para la empresa con slug 'gemeseg'
//   node scripts/oficina-ejemplo.mjs --borrar                 borra las filas de ejemplo (accion que empieza por «EJEMPLO »)
//   node scripts/oficina-ejemplo.mjs --borrar --empresa 1     solo las de esa empresa
//
// Solo toca la tabla "IaLlamada" y solo filas cuya accion empieza por «EJEMPLO »: nunca llamadas reales.
// Se ejecuta desde backend/ y lee DATABASE_URL de backend/.env, como los demás scripts del repo.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const aqui = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(aqui, '..', '.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/gemeseg?schema=public';
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });

const PREFIJO = 'EJEMPLO ';
const MIN = 60 * 1000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

// Misma definición que backend/src/modules/ai/ia-llamadas/ia-llamadas.schema.ts (el servidor las crea al arrancar;
// aquí se aseguran por si el script corre antes de arrancar el servidor con este código).
const DDL = [
  `CREATE TABLE IF NOT EXISTS "IaLlamada" (
    "id" SERIAL NOT NULL,
    "agenteClave" TEXT NOT NULL,
    "agenteNombre" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "accion" TEXT NOT NULL,
    "companyId" INTEGER,
    "userId" INTEGER,
    "userNombre" TEXT,
    "modelo" TEXT,
    "tokensEntrada" INTEGER,
    "tokensSalida" INTEGER,
    "unidades" INTEGER,
    "estado" TEXT NOT NULL DEFAULT 'EN_CURSO',
    "error" TEXT,
    "duracionMs" INTEGER,
    "inicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    CONSTRAINT "IaLlamada_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "IaLlamada_companyId_inicio_idx" ON "IaLlamada"("companyId", "inicio")`,
  `CREATE INDEX IF NOT EXISTS "IaLlamada_agenteClave_inicio_idx" ON "IaLlamada"("agenteClave", "inicio")`,
  `CREATE INDEX IF NOT EXISTS "IaLlamada_estado_idx" ON "IaLlamada"("estado")`,
  `CREATE TABLE IF NOT EXISTS "IaPrecioModelo" (
    "modelo" TEXT NOT NULL,
    "entradaPorMillon" NUMERIC(12,6),
    "salidaPorMillon" NUMERIC(12,6),
    "porUnidad" NUMERIC(12,6),
    "actualizadoPor" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IaPrecioModelo_pkey" PRIMARY KEY ("modelo")
  )`,
];

function leerArgumentos(argv) {
  const r = { borrar: false, empresa: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--borrar') r.borrar = true;
    else if (argv[i] === '--empresa') {
      const n = Number(argv[i + 1]);
      if (!Number.isInteger(n) || n <= 0) throw new Error('--empresa necesita el id numérico de la empresa');
      r.empresa = n;
      i += 1;
    } else {
      throw new Error(`Argumento desconocido: ${argv[i]}. Usa --empresa <id> o --borrar.`);
    }
  }
  return r;
}

async function main() {
  const args = leerArgumentos(process.argv.slice(2));
  for (const sql of DDL) await prisma.$executeRawUnsafe(sql);

  if (args.borrar) {
    const patron = `${PREFIJO}%`;
    const n =
      args.empresa === null
        ? await prisma.$executeRaw`DELETE FROM "IaLlamada" WHERE "accion" LIKE ${patron}`
        : await prisma.$executeRaw`DELETE FROM "IaLlamada" WHERE "accion" LIKE ${patron} AND "companyId" = ${args.empresa}`;
    console.log(`Borradas ${n} filas de ejemplo.`);
    return;
  }

  let companyId = args.empresa;
  if (companyId === null) {
    const e = await prisma.company.findFirst({ where: { slug: 'gemeseg' }, select: { id: true } });
    if (!e) throw new Error("No hay una empresa con slug 'gemeseg': indica --empresa <id>.");
    companyId = e.id;
  } else {
    const e = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
    if (!e) throw new Error(`No existe la empresa ${companyId}.`);
  }

  // Agentes de la tabla Agent (sus claves son agente:<id>); si faltan, esas filas se omiten.
  const agentes = await prisma.agent.findMany({
    where: { isActive: true, createdBy: null },
    select: { id: true, name: true, scope: true, isDefault: true },
  });
  const porScope = (s) => agentes.find((a) => a.scope === s);
  const general = agentes.find((a) => a.isDefault) ?? agentes.find((a) => a.scope === 'GLOBAL');
  const ventas = porScope('VENTAS');
  const custodia = porScope('CUSTODIAS');
  const operaciones = porScope('OPERACIONES');

  const FUERTE = 'gemini-3.8-flash';
  const LIGERO = 'gemini-3.5-flash-lite';
  const ahora = Date.now();

  /** Una llamada ya terminada (OK o ERROR) que empezó hace `haceMs`. */
  const hecha = (clave, nombre, area, accion, haceMs, d) => ({
    clave, nombre, area, accion, estado: d.error ? 'ERROR' : 'OK',
    modelo: d.modelo ?? LIGERO, te: d.te ?? null, ts: d.ts ?? null, un: d.un ?? null,
    error: d.error ?? null, duracion: d.duracion ?? 2500, inicio: ahora - haceMs, usuario: d.usuario ?? null,
  });
  /** Una llamada que sigue en curso (sin fin ni duración). */
  const enCurso = (clave, nombre, area, accion, haceMs, modelo = LIGERO) => ({
    clave, nombre, area, accion, estado: 'EN_CURSO', modelo, te: null, ts: null, un: null,
    error: null, duracion: null, inicio: ahora - haceMs, usuario: null,
  });

  const filas = [
    // Trabajando ahora: el bot atiende a dos personas y el lector lee un extracto.
    enCurso('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Atendiendo a un posible cliente', 40 * 1000),
    enCurso('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Atendiendo a un posible cliente', 15 * 1000),
    enCurso('contabilidad-extractos', 'Lector de extractos bancarios', 'Contabilidad', 'Leyendo extracto bancario', 55 * 1000, FUERTE),

    // Hoy: llamadas terminadas con tokens y modelos distintos.
    hecha('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Atendiendo a un posible cliente', 20 * MIN, { te: 2200, ts: 310, duracion: 3100 }),
    hecha('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Armando la cotización', 35 * MIN, { te: 3400, ts: 520, duracion: 4200 }),
    hecha('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Atendiendo a un posible cliente', 70 * MIN, { te: 1900, ts: 260, duracion: 2800 }),
    hecha('whatsapp-medios', 'Lector de audios e imágenes de WhatsApp', 'Ventas', 'Transcribiendo un audio', 50 * MIN, { te: 900, ts: 140, duracion: 1900 }),
    hecha('contabilidad-extractos', 'Lector de extractos bancarios', 'Contabilidad', 'Leyendo extracto bancario', 3 * HORA, { modelo: FUERTE, te: 18500, ts: 6200, duracion: 21000 }),
    hecha('cotizador-fichas', 'Agente de Fichas Comerciales', 'Ventas', 'Redactando una ficha comercial', 2 * HORA, { modelo: FUERTE, te: 4100, ts: 1300, duracion: 7600 }),
    hecha('rrhh-documentos', 'Lector de fechas de documentos', 'RRHH', 'Leyendo fechas de un documento', 4 * HORA, { te: 1500, ts: 90, duracion: 1700 }),
    hecha('marketing-asistente', 'Asistente de campañas', 'Marketing', 'Generando una imagen', 5 * HORA, { modelo: 'gemini-3.1-flash-image', un: 1, duracion: 14000 }),
    // Error de hace 1 hora: Reclutamiento con IA.
    hecha('rrhh-reclutamiento', 'Reclutamiento con IA', 'RRHH', 'Buscando documentos dentro de un PDF', 1 * HORA, { modelo: FUERTE, error: 'Vertex respondió 429', duracion: 900 }),

    // Días anteriores: dan volumen al mes.
    hecha('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Atendiendo a un posible cliente', 1 * DIA + 2 * HORA, { te: 2100, ts: 280 }),
    hecha('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Armando la cotización', 1 * DIA + 4 * HORA, { te: 3600, ts: 540 }),
    hecha('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Atendiendo a un posible cliente', 2 * DIA, { te: 1800, ts: 240 }),
    hecha('whatsapp-bot', 'Bot de WhatsApp', 'Ventas', 'Atendiendo a un posible cliente', 4 * DIA, { te: 2000, ts: 300 }),
    hecha('whatsapp-medios', 'Lector de audios e imágenes de WhatsApp', 'Ventas', 'Leyendo una imagen', 2 * DIA + HORA, { te: 1300, ts: 160 }),
    hecha('contabilidad-extractos', 'Lector de extractos bancarios', 'Contabilidad', 'Leyendo extracto bancario', 3 * DIA, { modelo: FUERTE, te: 22000, ts: 7400, duracion: 25000 }),
    hecha('contabilidad-extractos', 'Lector de extractos bancarios', 'Contabilidad', 'Leyendo extracto bancario', 9 * DIA, { modelo: FUERTE, te: 16000, ts: 5100, duracion: 19000 }),
    hecha('rrhh-reclutamiento', 'Reclutamiento con IA', 'RRHH', 'Buscando documentos dentro de un PDF', 2 * DIA, { modelo: FUERTE, te: 14000, ts: 2100, duracion: 11000 }),
    hecha('rrhh-reclutamiento', 'Reclutamiento con IA', 'RRHH', 'Revisando un documento de un postulante', 6 * DIA, { te: 5200, ts: 380 }),
    hecha('cotizador-fichas', 'Agente de Fichas Comerciales', 'Ventas', 'Redactando una ficha comercial', 5 * DIA, { modelo: FUERTE, te: 3900, ts: 1250, duracion: 7000 }),
    hecha('marketing-asistente', 'Asistente de campañas', 'Marketing', 'Generando una imagen', 8 * DIA, { modelo: 'gemini-3.1-flash-image', un: 1, duracion: 13000 }),
    hecha('marketing-asistente', 'Asistente de campañas', 'Marketing', 'Clasificando un canal de marketing', 8 * DIA + HORA, { te: 600, ts: 80 }),
    hecha('rrhh-documentos', 'Lector de fechas de documentos', 'RRHH', 'Leyendo fechas de un documento', 12 * DIA, { te: 1400, ts: 85 }),
  ];

  // Agentes de chat de la tabla Agent (si existen en esta base).
  if (general) {
    filas.push(
      hecha(`agente:${general.id}`, general.name, 'Sistemas', 'Respondiendo una pregunta', 25 * MIN, { te: 2600, ts: 420, usuario: 'Persona de ejemplo' }),
      hecha(`agente:${general.id}`, general.name, 'Sistemas', 'Respondiendo una pregunta', 1 * DIA, { te: 2300, ts: 380, usuario: 'Persona de ejemplo' }),
    );
  }
  if (ventas) {
    filas.push(
      hecha(`agente:${ventas.id}`, ventas.name, 'Ventas', 'Respondiendo una pregunta', 90 * MIN, { modelo: FUERTE, te: 6800, ts: 1500, duracion: 6400, usuario: 'Persona de ejemplo' }),
      hecha(`agente:${ventas.id}`, ventas.name, 'Ventas', 'Redactando respuesta con datos', 89 * MIN, { modelo: FUERTE, te: 7400, ts: 1900, duracion: 7200, usuario: 'Persona de ejemplo' }),
    );
  }
  if (custodia) {
    filas.push(hecha(`agente:${custodia.id}`, custodia.name, 'Custodias', 'Respondiendo una pregunta', 6 * HORA, { te: 2400, ts: 350, usuario: 'Persona de ejemplo' }));
  }
  if (operaciones) {
    filas.push(hecha(`agente:${operaciones.id}`, operaciones.name, 'Operaciones', 'Respondiendo una pregunta', 2 * DIA, { te: 2700, ts: 410, usuario: 'Persona de ejemplo' }));
  }

  let n = 0;
  for (const f of filas) {
    const inicio = new Date(f.inicio).toISOString();
    const fin = f.duracion === null ? null : new Date(f.inicio + f.duracion).toISOString();
    await prisma.$executeRaw`
      INSERT INTO "IaLlamada"
        ("agenteClave", "agenteNombre", "area", "accion", "companyId", "userNombre", "modelo",
         "tokensEntrada", "tokensSalida", "unidades", "estado", "error", "duracionMs", "inicio", "fin")
      VALUES (${f.clave}, ${f.nombre}, ${f.area}, ${PREFIJO + f.accion}, ${companyId}::int, ${f.usuario}::text, ${f.modelo},
              ${f.te}::int, ${f.ts}::int, ${f.un}::int, ${f.estado}, ${f.error}::text, ${f.duracion}::int,
              ${inicio}::timestamp, ${fin}::timestamp)`;
    n += 1;
  }
  console.log(`Insertadas ${n} filas de ejemplo para la empresa ${companyId} (accion con prefijo «${PREFIJO.trim()}»).`);
  console.log('Las 3 en curso se ven «trabajando» durante 15 minutos; después la Oficina las da por abandonadas (error).');
  console.log('Para quitarlas: node scripts/oficina-ejemplo.mjs --borrar');
}

main()
  .catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
