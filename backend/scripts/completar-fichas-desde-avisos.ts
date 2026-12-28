/**
 * Completa en la FICHA el dato que traía el Excel de RRHH y que la carga no guardó porque parecía mal escrito o dudoso
 * (quedaba solo dentro del aviso de `DatoPendiente`, y la ficha salía con el campo vacío). Así se corrige en la propia ficha,
 * que además muestra el aviso ámbar; el aviso pendiente SIGUE ABIERTO para que alguien lo confirme.
 *
 * Campos: correo (avisos CORREO_INVALIDO y la columna «Correo» guardada en otros avisos), teléfono (columna «Contacto») y
 * fecha de ingreso (avisos FECHA_INGRESO_SOSPECHOSA). Solo escribe si el campo SIGUE VACÍO (en el listado y en la ficha
 * personal): nunca pisa nada. No toca Drive ni manda correos.
 *
 * El repositorio es PÚBLICO: aquí no hay datos personales, todo se lee de la base.
 *
 * Por defecto SIMULA (no escribe nada). Aplicar:  ... --aplicar --confirmar-bd=<nombre de la BD>
 * Opciones: --empresa=<id> (1) · --campos=correo,telefono,fechaIngreso (por defecto, los tres) · --avisos=<id,id> (solo esos avisos). Idempotente.
 */
import 'reflect-metadata';
import 'dotenv/config'; // toma backend/.env solo si DATABASE_URL no viene ya en el entorno (no pisa lo exportado)
import { PrismaService } from '../src/prisma/prisma.service';

const args = new Map<string, string>();
for (const crudo of process.argv.slice(2)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(crudo);
  if (m) args.set(m[1], m[2] ?? 'true');
}
const APLICAR = args.has('aplicar');
const CONFIRMAR_BD = args.get('confirmar-bd') ?? '';
const EMPRESA = Number(args.get('empresa') ?? 1);
const CAMPOS = ['correo', 'telefono', 'fechaIngreso'] as const;
type Campo = (typeof CAMPOS)[number];
const PEDIDOS = new Set((args.get('campos') ?? CAMPOS.join(',')).split(',').map((c) => c.trim()));
// --avisos=<id,id>: solo esos avisos (por defecto, todos). Así se dejan fuera los que RRHH decidió revisar a mano.
const SOLO_AVISOS = args.get('avisos') ? new Set(args.get('avisos')!.split(',').map((x) => Number(x.trim()))) : null;

interface Aviso {
  id: number;
  tipo: string;
  cedula: string;
  datos: Record<string, unknown>;
}
interface Persona {
  id: number;
  nombre: string;
  clave: string | null;
  telefono: string | null;
  correo: string | null;
  fechaIngreso: string | null;
  fechaSalida: string | null;
  fichaCorreo: string | null;
  fichaTelefono: string | null;
  nacimiento: string | null;
}

const limpio = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** Correo tal como venía: en CORREO_INVALIDO, el de la última fila («HOJA fila N: correo»); en los demás, la columna «Correo». */
function correoDelExcel(a: Aviso): string {
  let crudo = limpio(a.datos['Correo']);
  if (a.tipo === 'CORREO_INVALIDO' && Array.isArray(a.datos['filas'])) {
    const ultima = limpio((a.datos['filas'] as unknown[]).at(-1));
    crudo = ultima.slice(ultima.indexOf(':') + 1);
  }
  const c = crudo.replace(/\s+/g, '');
  return c.includes('@') && c.length <= 120 ? c : '';
}

/** Teléfono tal como venía, con el 0 inicial que el Excel suele perder. Admite dos números separados por «/». */
function telefonoDelExcel(a: Aviso): string {
  const partes = limpio(a.datos['Contacto'])
    .split('/')
    .map((p) => {
      const n = p.replace(/[^\d+]/g, '');
      if (n.replace(/\D/g, '').length < 7) return '';
      return /^9\d{8}$/.test(n) ? `0${n}` : n;
    })
    .filter(Boolean);
  return partes.join(' / ').slice(0, 30);
}

function fechaIngresoDelExcel(a: Aviso): string {
  if (a.tipo !== 'FECHA_INGRESO_SOSPECHOSA') return '';
  const f = limpio(a.datos['fechaIngreso']).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(f) && f >= '1950-01-01' && f <= new Date().toISOString().slice(0, 10) ? f : '';
}

async function main() {
  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const bd = (await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0].db;
    console.log(`Base de datos: ${bd} · empresa ${EMPRESA} · modo ${APLICAR ? 'APLICAR' : 'SIMULACIÓN (no escribe nada)'}`);
    if (APLICAR && CONFIRMAR_BD !== bd) throw new Error(`Para aplicar hay que pasar --confirmar-bd=${bd} (el nombre de la base a la que se está conectando).`);

    const avisos = await prisma.$queryRaw<Aviso[]>`
      SELECT "id", "tipo", "cedula", "datos" FROM "DatoPendiente"
       WHERE "companyId" = ${EMPRESA} AND "area" = 'RRHH' AND "resuelto" = false AND "cedula" IS NOT NULL ORDER BY "id"`;
    const hechos = new Set<string>();
    let cambios = 0;
    let omitidos = 0;

    for (const a of avisos) {
      if (SOLO_AVISOS && !SOLO_AVISOS.has(a.id)) continue;
      const valores: [Campo, string][] = [
        ['correo', correoDelExcel(a)],
        ['telefono', telefonoDelExcel(a)],
        ['fechaIngreso', fechaIngresoDelExcel(a)],
      ];
      for (const [campo, valor] of valores) {
        if (!valor || !PEDIDOS.has(campo)) continue;
        const p = (
          await prisma.$queryRaw<Persona[]>`
            SELECT g."id", g."nombre", COALESCE(g."claveRrhh", g."cedula") AS "clave", g."telefono", g."correo",
                   to_char(g."fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", to_char(g."fechaSalida", 'YYYY-MM-DD') AS "fechaSalida",
                   NULLIF(trim(fp."camposPersonalizados"->>'email'), '') AS "fichaCorreo",
                   NULLIF(trim(fp."camposPersonalizados"->>'telefono'), '') AS "fichaTelefono",
                   COALESCE(NULLIF(trim(fp."camposPersonalizados"->>'fecha_nacimiento'), ''), to_char(fp."fechaNacimiento" AT TIME ZONE 'UTC', 'YYYY-MM-DD')) AS "nacimiento"
              FROM "OpGuardia" g
              LEFT JOIN "GuardiaFichaPersonal" fp ON fp."companyId" = g."companyId" AND fp."cedula" = COALESCE(g."claveRrhh", g."cedula")
             WHERE g."companyId" = ${EMPRESA} AND (g."cedula" = ${a.cedula} OR g."claveRrhh" = ${a.cedula})
             ORDER BY g."id" LIMIT 1`
        )[0];
        // Sin ficha todavía: lo cubre «Dar de alta» desde el propio aviso.
        if (!p || hechos.has(`${p.id}|${campo}`)) continue;
        const actual = campo === 'correo' ? p.correo?.trim() || p.fichaCorreo : campo === 'telefono' ? p.telefono?.trim() || p.fichaTelefono : p.fechaIngreso;
        if (actual) {
          console.log(`omitido aviso ${a.id} [${campo}] ${p.nombre}: la ficha ya tiene un valor.`);
          omitidos++;
          continue;
        }
        if (campo === 'fechaIngreso' && p.fechaSalida && valor > p.fechaSalida) {
          console.log(`omitido aviso ${a.id} [${campo}] ${p.nombre}: la fecha es posterior a su salida.`);
          omitidos++;
          continue;
        }
        const ojo = campo === 'fechaIngreso' && valor === p.nacimiento ? '  (OJO: es igual a su fecha de nacimiento)' : '';
        console.log(`${APLICAR ? 'escribe' : 'escribiría'} aviso ${a.id} [${campo}] ${p.nombre}: ${valor}${ojo}`);
        hechos.add(`${p.id}|${campo}`);
        cambios++;
        if (!APLICAR) continue;
        // La condición «sigue vacío» va también en el UPDATE: si alguien lo llenó mientras tanto, no se pisa.
        if (campo === 'correo') {
          await prisma.$executeRaw`UPDATE "OpGuardia" SET "correo" = ${valor}, "actualizadoEn" = now() WHERE "id" = ${p.id} AND "companyId" = ${EMPRESA} AND COALESCE(trim("correo"), '') = ''`;
        } else if (campo === 'telefono') {
          await prisma.$executeRaw`UPDATE "OpGuardia" SET "telefono" = ${valor}, "actualizadoEn" = now() WHERE "id" = ${p.id} AND "companyId" = ${EMPRESA} AND COALESCE(trim("telefono"), '') = ''`;
        } else {
          await prisma.$transaction([
            prisma.$executeRaw`UPDATE "OpGuardia" SET "fechaIngreso" = ${valor}::date, "actualizadoEn" = now() WHERE "id" = ${p.id} AND "companyId" = ${EMPRESA} AND "fechaIngreso" IS NULL`,
            // Su periodo laboral sin fecha (solo si es el único) queda igual que la ficha.
            prisma.$executeRaw`
              UPDATE "PersonaPeriodoLaboral" SET "fechaIngreso" = ${valor}::date
               WHERE "personaId" = ${p.id} AND "companyId" = ${EMPRESA} AND "fechaIngreso" IS NULL
                 AND (SELECT count(*) FROM "PersonaPeriodoLaboral" x WHERE x."personaId" = ${p.id} AND x."companyId" = ${EMPRESA}) = 1`,
          ]);
        }
      }
    }
    console.log(`\n${APLICAR ? 'Escritos' : 'Se escribirían'}: ${cambios} · omitidos: ${omitidos}. Los avisos quedan abiertos.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  // Sin la URL de la base en el mensaje.
  console.error('ERROR:', (e instanceof Error ? e.message : String(e)).replace(/postgres(ql)?:\/\/\S+/gi, '<url oculta>'));
  process.exit(1);
});
