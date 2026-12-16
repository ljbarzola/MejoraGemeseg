/**
 * Carga del Excel del área de Contratación Pública («BASE - REPORTE ECONOMISTA NOVIEMBRE», 64 órdenes) en la plataforma.
 *
 *   node node_modules/ts-node/dist/bin.js --transpile-only scripts/cargar-cp-economista.ts [opciones]
 *
 *   --excel <ruta>            Excel del área (obligatorio; no va en el repositorio).
 *   --empresa <id>            Empresa dueña de los contratos (por defecto la del contrato más antiguo de Contratación Pública).
 *   --json <ruta>             Guarda el detalle completo (plan, conflictos, preguntas) en un archivo.
 *   --aplicar --confirmar-bd <nombre>   Escribe de verdad. Sin --aplicar solo SIMULA (transacción de solo lectura).
 *
 * Reglas (acordadas con Leidy):
 *  - SOLO completa campos vacíos y crea lo que falta. Nunca pisa un dato existente: si el Excel dice otra cosa, lo reporta como conflicto.
 *  - Es idempotente: una orden ya cargada (mismo número de orden y entidad) no se vuelve a crear; una segunda corrida da 0 cambios.
 *  - Todo es aditivo: tablas nuevas CPContratoEconomia y CPFotoMensual, contratos nuevos, entidades nuevas. No borra nada.
 *  - Queda anotado en MigracionDatos ('cp-economista-nov2026').
 *  - Lo dudoso NO se decide: se crea con el nombre que trae el Excel y se pregunta al área.
 *  - v2 (2026-12-15): además de lo anterior carga TODAS las columnas del Excel que la plataforma no tenía: armas por tipo (letal, móvil,
 *    fogueo, traumática, sin arma, decomiso), factura mensual, variación de emisión del CUR, variación del desembolso y el estado que
 *    anotó el área. De las hojas de armas completa, solo si están vacíos, municiones, caducidad del permiso y ciudad del inventario.
 *    Las columnas que son fórmulas (días pendientes, CUR pendiente, alerta de finalización, estado calculado) NO se cargan: la plataforma
 *    las calcula sola con las fechas. «Columna1» es una celda suelta del Excel sin significado (fila 36) y se ignora.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Pool, PoolClient } from 'pg';
import ExcelJS from 'exceljs';
import { provinciaDeLugar, regionDeProvincia, normalizarRegion } from '../src/modules/contratacion-publica/dashboard/economista/cp-region.util';
import {
  CP_ECONOMISTA_DDL,
  armamentoDeDescripcion,
  horasDeDescripcion,
} from '../src/modules/contratacion-publica/dashboard/economista/cp-economista.schema';
// Días entre dos fechas ISO (inclusivo): la misma cuenta del informe del área.
const diasEntre = (a: string, b: string) => {
  const t = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  return Math.round((t(b) - t(a)) / 86_400_000) + 1;
};

const CLAVE_MIGRACION = 'cp-economista-nov2026';
const ORIGEN = 'EXCEL_ECONOMISTA_NOV2026';

// ---------------------------------------------------------------- argumentos
const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const APLICAR = flag('--aplicar');
const EXCEL = opt('--excel') ?? '';
if (!EXCEL) {
  console.error('Falta --excel <ruta del Excel del área (base-reporte-economista-nov2026.xlsx)>.');
  process.exit(1);
}

function urlBase(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').replace(/^\uFEFF/, '');
  const m = /^DATABASE_URL=(.+)$/m.exec(env);
  if (!m) throw new Error('Falta DATABASE_URL');
  return m[1].trim();
}
const enmascarar = (s: string) => s.replace(/:\/\/[^@]*@/, '://***@');

// ---------------------------------------------------------------- utilidades
const sinTildes = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const limpiar = (v: unknown): string | null => {
  if (v == null) return null;
  const t = String(v).replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/^\*+\s*/, '').trim();
  return t && t !== '-' ? t : null;
};
const num = (v: unknown): number | null => {
  if (v == null || v === '' || v === '-') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const cached = (v: any): any => (v && typeof v === 'object' && !(v instanceof Date) ? ('result' in v ? v.result : null) : v);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const iguales = (a: unknown, b: unknown) => (typeof a === 'number' || typeof b === 'number' ? Math.abs(Number(a) - Number(b)) < 0.005 : String(a) === String(b));
/** Columnas del Excel que la plataforma no tenía (v2): se guardan en CPContratoEconomia con el mismo nombre. */
const camposV2 = (o: Orden): Record<string, unknown> => ({
  armaLetal: o.armasColumnas.LETAL ?? null,
  armaMovil: o.armasColumnas.MOVIL ?? null,
  armaFogueo: o.armasColumnas.FOGUEO ?? null,
  armaTraumatica: o.armasColumnas.TRAUMATICA ?? null,
  sinArma: o.armasColumnas.SIN_ARMA ?? null,
  decomiso: o.armasColumnas.DECOMISO ?? null,
  facturaMensualArea: o.facturaMensual != null ? r4(o.facturaMensual) : null,
  variacionEmisionCur: o.variacionEmision != null ? r4(o.variacionEmision) : null,
  variacionDesembolso: o.variacionDesembolso != null ? r4(o.variacionDesembolso) : null,
  estadoArea: o.estadoExcel ? o.estadoExcel.slice(0, 80) : null,
});

// ---------------------------------------------------------------- lectura del Excel
interface Orden {
  fila: number;
  entidadExcel: string;
  numero: string;
  descripcion: string | null;
  puestos: number | null;
  valorTotal: number | null;
  lugar: string | null;
  regionExcel: string | null;
  inicio: string | null;
  fin: string | null;
  duracion: number | null;
  supervisor: string | null;
  curDevengado: number | null;
  observacion: string | null;
  estadoExcel: string | null;
  facturaMensual: number | null;
  variacionEmision: number | null;
  variacionDesembolso: number | null;
  armasColumnas: Record<string, number>;
  correcciones: string[]; // lo que el script arregló del Excel (para confirmar con el área)
}

function fecha(v: any, orden: { correcciones: string[] }, campo: string): string | null {
  const x = cached(v);
  if (x == null || x === '' || x === 'N/A') return null;
  if (x instanceof Date) return ymd(x);
  const s = String(x).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4,5})$/.exec(s);
  if (m) {
    let anio = m[3];
    if (anio.length === 5) {
      anio = anio.replace(/^1(\d{4})$/, '$1');
      orden.correcciones.push(`${campo} «${s}» tenía el año con 5 cifras; se leyó como ${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${anio}`);
    }
    return `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  orden.correcciones.push(`${campo} «${s}» no se entiende como fecha; se dejó vacía`);
  return null;
}

async function leerExcel(ruta: string): Promise<{ ordenes: Orden[]; facturado: { mes: string; valor: number }[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ruta);
  const ws = wb.worksheets[0];
  const cab: Record<string, number> = {};
  ws.getRow(2).eachCell((c, i) => {
    cab[sinTildes(String(c.value ?? ''))] = i;
  });
  const col = (r: ExcelJS.Row, nombre: string) => (cab[nombre] ? r.getCell(cab[nombre]).value : null);
  const ordenes: Orden[] = [];
  for (let n = 3; n <= ws.rowCount; n++) {
    const r = ws.getRow(n);
    if (!limpiar(col(r, 'ENTIDAD')) && !limpiar(col(r, '#ORDEN'))) continue;
    const o: Orden = {
      fila: n,
      entidadExcel: limpiar(col(r, 'ENTIDAD')) ?? '',
      numero: '',
      descripcion: limpiar(col(r, 'DESCRIPCION ORDEN DE COMPRA')),
      puestos: null,
      valorTotal: num(cached(col(r, 'MONTO TOTAL SIN IVA'))),
      lugar: limpiar(col(r, 'LUGAR DE SERVICIO')),
      regionExcel: limpiar(col(r, 'REGION')),
      inicio: null,
      fin: null,
      duracion: num(cached(col(r, 'DURACION (MESES)'))),
      supervisor: limpiar(col(r, 'SUPERVISOR')),
      curDevengado: num(cached(col(r, 'CUR DEVENGADO'))),
      observacion: limpiar(col(r, 'OBSERVACION')),
      estadoExcel: limpiar(cached(col(r, 'ESTADO'))),
      facturaMensual: num(cached(col(r, 'FACTURA MENSUAL'))),
      variacionEmision: num(cached(col(r, 'VARIACION EMISION CUR'))),
      variacionDesembolso: num(cached(col(r, 'VARIACION DESEMBOLSO'))),
      armasColumnas: {},
      correcciones: [],
    };
    let numero = (limpiar(col(r, '#ORDEN')) ?? '').replace(/\s+/g, '');
    if (/^E-\d/.test(numero)) {
      o.correcciones.push(`Número de orden «${numero}» sin la «C» inicial; se leyó como CE-${numero.slice(2)}`);
      numero = 'C' + numero;
    }
    o.numero = numero;
    const p = num(cached(col(r, 'CANT. PUESTOS')));
    o.puestos = p != null && p > 0 ? Math.round(p) : null;
    // Se guarda también el 0 explícito (el área anotó «0»); lo vacío o «-» queda sin dato.
    for (const [k, nombre] of [['LETAL', 'ARMA LETAL'], ['MOVIL', 'ARMA MOVIL'], ['FOGUEO', 'ARMA FOGUEO'], ['TRAUMATICA', 'ARMA TRAUMATICA'], ['SIN_ARMA', 'NO HAY ARMA'], ['DECOMISO', 'DECOMISO']] as const) {
      const v = num(cached(col(r, nombre)));
      if (v != null) o.armasColumnas[k] = Math.round(v);
    }
    o.inicio = fecha(col(r, 'INCIO DE SERVICIO'), o, 'Inicio');
    o.fin = fecha(col(r, 'FINALIZACION DE SERVICIO'), o, 'Fin');
    if (o.inicio && o.fin && o.inicio > o.fin) {
      // Pasó con una orden de 3 meses: inicio 01/12/2026 y fin 28/02/2026. La duración (3 meses) confirma que el inicio es de 2025.
      const ini = `${+o.inicio.slice(0, 4) - 1}${o.inicio.slice(4)}`;
      if (o.duracion && Math.abs(diasEntre(ini, o.fin) / 30.4375 - o.duracion) < 1) {
        o.correcciones.push(`El inicio (${o.inicio}) era posterior al fin (${o.fin}); por la duración de ${o.duracion} meses se leyó como ${ini}`);
        o.inicio = ini;
      } else {
        o.correcciones.push(`El inicio (${o.inicio}) es posterior al fin (${o.fin}); se dejaron las dos fechas vacías`);
        o.inicio = null;
        o.fin = null;
      }
    }
    ordenes.push(o);
  }
  // Histórico de ventas Ene–Nov (hoja 2)
  const facturado: { mes: string; valor: number }[] = [];
  const hv = wb.worksheets[1];
  if (hv) {
    const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
    hv.eachRow((row) => {
      const i = MESES.indexOf(sinTildes(String(cached(row.getCell(2).value) ?? '')));
      const v = num(cached(row.getCell(3).value));
      if (i >= 0 && v != null) facturado.push({ mes: `2026-${String(i + 1).padStart(2, '0')}`, valor: r2(v) });
    });
  }
  return { ordenes, facturado };
}

// Hojas de armas (ARMAS PUBLICOS, ARMAS PRIVADOS, ARMAS CUSTODIAS, RASTRILLO): se leen por el nombre de sus cabeceras (fila 2).
interface ArmaExcel { hoja: string; serie: string; ubicacion: string | null; municiones: number | null; caduca: string | null; ciudad: boolean }
async function leerArmas(ruta: string): Promise<ArmaExcel[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ruta);
  const salida: ArmaExcel[] = [];
  for (const ws of wb.worksheets.slice(2)) {
    const cab: Record<string, number> = {};
    ws.getRow(2).eachCell((c, i) => { cab[sinTildes(String(c.value ?? ''))] = i; });
    const iSerie = cab['SERIE'];
    if (!iSerie) continue;
    const iUbic = cab['UBICACION'] ?? cab['INSTALACION'];
    const iMun = cab['MUNICIONES'];
    const iCad = cab['FECHA CADUCIDAD'] ?? cab['CADUCA'];
    for (let n = 3; n <= ws.rowCount; n++) {
      const row = ws.getRow(n);
      const serie = limpiar(cached(row.getCell(iSerie).value));
      if (!serie) continue;
      const cad = iCad ? cached(row.getCell(iCad).value) : null;
      salida.push({
        hoja: ws.name.trim(), serie: serie.replace(/\s+/g, ''),
        ubicacion: iUbic ? limpiar(cached(row.getCell(iUbic).value)) : null,
        municiones: iMun ? num(cached(row.getCell(iMun).value)) : null,
        caduca: cad instanceof Date ? ymd(cad) : null,
        ciudad: !!cab['UBICACION'], // solo «ARMAS PUBLICOS» trae una ciudad; las otras hojas traen la instalación
      });
    }
  }
  return salida;
}

// ---------------------------------------------------------------- entidad del Excel → entidad de la plataforma
interface Regla { patron: RegExp; entidad: string; certeza: 'alta' | 'media'; nota?: string }
// Va de lo más específico a lo más general. «entidad» es el nombre en la plataforma (si no existe, se crea con ese nombre).
const REGLAS: Regla[] = [
  { patron: /MINISTERIO DE GOBIERNO/, entidad: 'Ministerio de Gobierno', certeza: 'alta' },
  { patron: /ARCHIVO HISTORICO/, entidad: 'Archivo Histórico', certeza: 'alta' },
  { patron: /INSTITUTO ECUATORIANO DE SEGURIDAD SOCIAL/, entidad: 'IESS', certeza: 'alta' },
  { patron: /CNEL/, entidad: 'CNEL EP', certeza: 'alta' },
  { patron: /CONSEJO NACIONAL ELECTORAL/, entidad: 'Consejo Nacional Electoral', certeza: 'alta' },
  { patron: /GESTION DE RIESGOS/, entidad: 'Servicio Nacional de Gestión de Riesgos', certeza: 'alta' },
  { patron: /HOSPITAL MOVIL/, entidad: 'Hospital Móvil No. 2', certeza: 'alta' },
  { patron: /REGISTRO DE LA PROPIEDAD.*OTAVALO/, entidad: 'Registro de la Propiedad de Otavalo', certeza: 'alta' },
  { patron: /REGISTRO DE LA PROPIEDAD.*QUININDE/, entidad: 'Registro de la Propiedad de Quinindé', certeza: 'alta' },
  { patron: /BIBLIOTECA NACIONAL/, entidad: 'Biblioteca Nacional Eugenio Espejo', certeza: 'alta' },
  { patron: /CASA DE LA CULTURA/, entidad: 'Casa de la Cultura Ecuatoriana', certeza: 'alta' },
  {
    patron: /PEDRO VICENTE MALDONADO/,
    entidad: 'Pedro Vicente Maldonado - Puerto Quito',
    certeza: 'media',
    nota: 'En el Excel es un distrito de Educación; en la plataforma ya existe como entidad aparte. ¿Va aquí o en Ministerio de Educación?',
  },
  { patron: /MINISTERIO DE EDUCACION, DEPORTE Y CULTURA/, entidad: 'Ministerio de Educación', certeza: 'alta' },
  { patron: /DIRECCION DISTRITAL.*SALUD|COORDINACION ZONAL 9 SALUD|DIRECCION PROVINCIAL DE SALUD|GENETICA MEDICA/, entidad: 'Ministerio de Salud Pública', certeza: 'alta' },
  { patron: /HOSPITAL (GENERAL|PROVINCIAL|MATILDE)/, entidad: 'Ministerio de Salud Pública', certeza: 'media', nota: 'Hospital: se asumió del Ministerio de Salud Pública (puede ser del IESS).' },
  { patron: /CENTRO CLINICO QUIRURGICO/, entidad: 'Centro Clínico Quirúrgico Ambulatorio Hospital del Día Sur Valdivia', certeza: 'media', nota: 'No se sabe si es del IESS o del MSP; se creó con su propio nombre.' },
  { patron: /DIRECCION DISTRITAL.*EDUCACION|DIRECCION DISTRITAL.*EDUCACION/, entidad: 'Ministerio de Educación', certeza: 'alta' },
  { patron: /MINISTERIO DE DEPORTE/, entidad: 'Ministerio de Deporte', certeza: 'media', nota: 'Aparece como «Ministerio de Deporte» (aparte del de Educación, Deporte y Cultura).' },
  { patron: /DIRECCION PROVINCIAL DE CARCHI.*MINISTERIO DE TRABAJO|DIRECCION DISTRITAL.*MINISTERIO DE TRABAJO/, entidad: 'Ministerio de Trabajo y Desarrollo Humano', certeza: 'media', nota: 'El Excel dice «Ministerio de Trabajo y Desarrollo Humano»; ¿es el MIES, que ya está en la plataforma?' },
  { patron: /MINISTERIO DE DESARROLLO HUMANO/, entidad: 'Ministerio de Desarrollo Humano', certeza: 'media', nota: 'El Excel dice «Ministerio de Desarrollo Humano»; ¿es el MIES, que ya está en la plataforma?' },
  { patron: /PETROECUADOR/, entidad: 'EP Petroecuador', certeza: 'alta' },
  { patron: /SECRETARIA TECNICA DE GESTION INMOBILIARIA/, entidad: 'Secretaría Técnica de Gestión Inmobiliaria del Sector Público', certeza: 'alta' },
  { patron: /CONSEJO DE PARTICIPACION CIUDADANA/, entidad: 'Consejo de Participación Ciudadana y Control Social', certeza: 'alta' },
  { patron: /DIRECCION DISTRITAL ?08D04/, entidad: 'Dirección Distrital 08D04 (Quinindé)', certeza: 'media', nota: 'El Excel solo dice «Dirección Distrital 08D04»: no se sabe si es de Educación o de Salud.' },
];

// ---------------------------------------------------------------- tipos del plan
interface Cambio { tabla: string; id?: number | string; campo: string; antes: unknown; despues: unknown }
interface Conflicto { orden: string; entidad: string; campo: string; plataforma: unknown; excel: unknown; nota?: string }

(async () => {
  const hoy = new Date().toISOString().slice(0, 10);
  const { ordenes, facturado } = await leerExcel(EXCEL);
  const armasExcel = await leerArmas(EXCEL);
  const url = urlBase();
  const pool = new Pool({ connectionString: url, max: 1 });
  const cli: PoolClient = await pool.connect();
  const dbActual = (await cli.query('select current_database() as db')).rows[0].db as string;
  console.log(`Base: ${dbActual}  (${enmascarar(url)})`);
  console.log(`Modo: ${APLICAR ? 'APLICAR' : 'SIMULACIÓN (no escribe nada)'}`);
  if (APLICAR && opt('--confirmar-bd') !== dbActual) {
    console.error(`Para aplicar hay que escribir --confirmar-bd ${dbActual} (así se evita escribir en la base equivocada).`);
    process.exit(2);
  }

  await cli.query(APLICAR ? 'BEGIN' : 'BEGIN READ ONLY');
  try {
    const empresaOpt = opt('--empresa');
    const empresaId = empresaOpt
      ? +empresaOpt
      : (await cli.query('select "companyId" from "CPContrato" order by id limit 1')).rows[0]?.companyId;
    if (!empresaId) throw new Error('No hay contratos de Contratación Pública para saber la empresa; usa --empresa');

    // Tablas nuevas (en simulación se saltan: solo se lee si ya existen)
    const existeTabla = async (t: string) => (await cli.query('select to_regclass($1) as r', [`public."${t}"`])).rows[0].r != null;
    if (APLICAR) for (const sql of CP_ECONOMISTA_DDL) await cli.query(sql);
    const hayEco = await existeTabla('CPContratoEconomia');
    const hayFoto = await existeTabla('CPFotoMensual');
    const hayMigr = await existeTabla('MigracionDatos');
    if (APLICAR && !hayMigr) {
      await cli.query(`CREATE TABLE IF NOT EXISTS "MigracionDatos" ("clave" TEXT NOT NULL, "aplicadaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "MigracionDatos_pkey" PRIMARY KEY ("clave"))`);
    }
    const yaAplicada = hayMigr ? (await cli.query('select 1 from "MigracionDatos" where clave=$1', [CLAVE_MIGRACION])).rowCount! > 0 : false;

    const entidades: { id: number; nombre: string; provincia: string | null; tipo: string; archivada: boolean }[] = (
      await cli.query('select id, nombre, provincia, tipo, archivada from "CPEntidadPublica" where "companyId"=$1', [empresaId])
    ).rows;
    const contratos: any[] = (
      await cli.query(
        `select c.id, c."entidadId", c.numero, c.objeto, c."fechaInicio", c."fechaFin", c."valorTotal", c.estado, c."tipoCompra", c."plazoDias", c."createdBy",
                (select count(*)::int from "CPPuestoServicio" p where p."contratoId"=c.id) as puestos,
                (select string_agg(distinct p."tipoTurno", ',') from "CPPuestoServicio" p where p."contratoId"=c.id) as turnos
           from "CPContrato" c where c."companyId"=$1`,
        [empresaId],
      )
    ).rows;
    const ecos: Map<number, any> = new Map(
      hayEco ? (await cli.query('select * from "CPContratoEconomia" where "companyId"=$1', [empresaId])).rows.map((r: any) => [r.contratoId, r]) : [],
    );
    const fotos: Map<string, any> = new Map(
      hayFoto ? (await cli.query(`select mes, datos from "CPFotoMensual" where "companyId"=$1 and tipo='FACTURADO_AREA'`, [empresaId])).rows.map((r: any) => [r.mes, r.datos]) : [],
    );
    const usuarioCreador = contratos.find((c) => c.createdBy)?.createdBy ?? (await cli.query('select id from "User" where "companyId"=$1 order by id limit 1', [empresaId])).rows[0]?.id;

    const entidadPorNombre = new Map(entidades.map((e) => [sinTildes(e.nombre), e]));
    const cambios: Cambio[] = [];
    const conflictos: Conflicto[] = [];
    const preguntas: string[] = [];
    const entidadesNuevas = new Map<string, { nombre: string; provincias: Set<string>; notas: Set<string> }>();
    const contratosNuevos: any[] = [];
    const contratosExistentes: any[] = [];
    const correcciones: { orden: string; fila: number; texto: string }[] = [];
    const mapaEntidades: Record<string, { entidad: string; certeza: string; nota?: string; ordenes: number }> = {};
    const provinciasPorEntidad = new Map<string, Set<string>>();

    // 1) A qué entidad de la plataforma va cada orden
    const asignada = new Map<Orden, { nombre: string; certeza: string; nota?: string }>();
    for (const o of ordenes) {
      const clave = sinTildes(o.entidadExcel);
      const regla = REGLAS.find((r) => r.patron.test(clave));
      const nombre = regla?.entidad ?? o.entidadExcel;
      asignada.set(o, { nombre, certeza: regla?.certeza ?? 'media', nota: regla?.nota ?? (regla ? undefined : 'Entidad sin equivalente en la plataforma: se creó con el nombre del Excel.') });
      const m = (mapaEntidades[o.entidadExcel] ??= { entidad: nombre, certeza: regla?.certeza ?? 'media', nota: regla?.nota, ordenes: 0 });
      m.ordenes++;
      const prov = provinciaDeLugar(o.lugar);
      if (prov) {
        const s = provinciasPorEntidad.get(sinTildes(nombre)) ?? new Set<string>();
        s.add(prov);
        provinciasPorEntidad.set(sinTildes(nombre), s);
      }
    }

    // 2) Crear/completar por orden
    let idTemporal = -1;
    const yaAsignados = new Set<number>();
    for (const o of ordenes) {
      for (const c of o.correcciones) correcciones.push({ orden: o.numero, fila: o.fila, texto: c });
      const asg = asignada.get(o)!;
      const clave = sinTildes(asg.nombre);
      let ent = entidadPorNombre.get(clave);
      if (!ent) {
        const nueva = entidadesNuevas.get(clave) ?? { nombre: asg.nombre, provincias: new Set<string>(), notas: new Set<string>() };
        const prov = provinciaDeLugar(o.lugar);
        if (prov) nueva.provincias.add(prov);
        if (asg.nota) nueva.notas.add(asg.nota);
        entidadesNuevas.set(clave, nueva);
      }
      const provincia = provinciaDeLugar(o.lugar);
      const region = normalizarRegion(o.regionExcel) ?? regionDeProvincia(provincia);
      const regionDerivada = regionDeProvincia(provincia);
      if (provincia && region && regionDerivada && regionDerivada !== region) {
        conflictos.push({ orden: o.numero, entidad: asg.nombre, campo: 'región', plataforma: `${regionDerivada} (por la provincia ${provincia})`, excel: region, nota: 'El Excel manda para el informe; revisar el lugar o la región.' });
      }
      if (!provincia && o.lugar) preguntas.push(`No se reconoce la provincia del lugar «${o.lugar}» (orden ${o.numero}); queda sin provincia.`);
      if (o.regionExcel && !normalizarRegion(o.regionExcel)) preguntas.push(`Región «${o.regionExcel}» de la orden ${o.numero} no es Costa/Sierra/Amazonía/Insular.`);

      const horas = horasDeDescripcion(o.descripcion);
      const armamento = armamentoDeDescripcion(o.descripcion);
      const baja = /DAR DE BAJA|BAJA/.test(sinTildes(o.estadoExcel ?? ''));
      const tieneFechas = !!o.inicio && !!o.fin;
      const puestosEco = o.puestos;

      // ¿ya existe? mismo número de orden (y, si hay varias con ese número, la misma entidad)
      const cand = contratos.filter((c) => sinTildes(c.numero) === sinTildes(o.numero) && !yaAsignados.has(c.id) && !!ent && c.entidadId === ent.id);
      const existente =
        cand.find((c) => sinTildes(ecos.get(c.id)?.lugarServicio ?? '') === sinTildes(o.lugar ?? '') && !!o.lugar) ?? cand[0];
      if (existente) {
        yaAsignados.add(existente.id);
        const camb: Cambio[] = [];
        const provisional = /fechas provisionales/i.test(existente.objeto ?? '') || /^POR COMPLETAR/i.test(existente.numero);
        // Valor
        if (existente.valorTotal == null && o.valorTotal != null) camb.push({ tabla: 'CPContrato', id: existente.id, campo: 'valorTotal', antes: null, despues: r2(o.valorTotal) });
        else if (existente.valorTotal != null && o.valorTotal != null && Math.abs(existente.valorTotal - o.valorTotal) > 1)
          conflictos.push({ orden: o.numero, entidad: asg.nombre, campo: 'valor total', plataforma: existente.valorTotal, excel: r2(o.valorTotal) });
        // Fechas: las de relleno cuentan como vacías
        const fi = ymd(new Date(existente.fechaInicio)), ff = ymd(new Date(existente.fechaFin));
        if (provisional && tieneFechas) {
          camb.push({ tabla: 'CPContrato', id: existente.id, campo: 'fechaInicio', antes: `${fi} (provisional)`, despues: o.inicio });
          camb.push({ tabla: 'CPContrato', id: existente.id, campo: 'fechaFin', antes: `${ff} (provisional)`, despues: o.fin });
          if (/fechas provisionales/i.test(existente.objeto ?? '') && o.descripcion)
            camb.push({ tabla: 'CPContrato', id: existente.id, campo: 'objeto', antes: existente.objeto, despues: o.descripcion });
        } else if (!provisional && tieneFechas) {
          if (fi !== o.inicio) conflictos.push({ orden: o.numero, entidad: asg.nombre, campo: 'fecha de inicio', plataforma: fi, excel: o.inicio });
          if (ff !== o.fin) conflictos.push({ orden: o.numero, entidad: asg.nombre, campo: 'fecha de fin', plataforma: ff, excel: o.fin });
        }
        if (!existente.tipoCompra && o.numero.startsWith('CE-')) camb.push({ tabla: 'CPContrato', id: existente.id, campo: 'tipoCompra', antes: null, despues: 'Catálogo electrónico' });
        if (existente.plazoDias == null && tieneFechas) camb.push({ tabla: 'CPContrato', id: existente.id, campo: 'plazoDias', antes: null, despues: diasEntre(o.inicio!, o.fin!) });
        if (puestosEco != null && existente.puestos > 0 && existente.puestos !== puestosEco)
          conflictos.push({ orden: o.numero, entidad: asg.nombre, campo: 'puestos', plataforma: `${existente.puestos} puestos cargados`, excel: `${puestosEco} puestos`, nota: 'En la plataforma los puestos son los puntos de guardia con horario; en el Excel es lo contratado en la orden.' });
        if (horas && existente.turnos && !existente.turnos.split(',').includes(`${horas}H`))
          conflictos.push({ orden: o.numero, entidad: asg.nombre, campo: 'turno', plataforma: `puestos de ${existente.turnos}`, excel: `${horas} horas`, nota: 'El Excel habla del servicio contratado (24 h = día y noche); los puestos de la plataforma anotan la duración del turno del guardia (12 h). Probablemente no es un error: confirmar.' });
        // Fila de economía
        const eco = ecos.get(existente.id);
        const campos: Record<string, unknown> = {
          lugarServicio: o.lugar, provincia, region, puestosContratados: puestosEco, horasServicio: horas, armamento,
          supervisor: o.supervisor, duracionMeses: o.duracion != null ? Math.round(o.duracion) : null, curDevengado: o.curDevengado != null ? Math.round(o.curDevengado) : null, observacion: o.observacion,
          ...camposV2(o),
        };
        if (!eco) camb.push({ tabla: 'CPContratoEconomia', id: existente.id, campo: '(fila nueva)', antes: null, despues: JSON.stringify(campos) });
        else for (const [k, v] of Object.entries(campos)) {
          if (v == null) continue;
          if (eco[k] == null) camb.push({ tabla: 'CPContratoEconomia', id: existente.id, campo: k, antes: null, despues: v });
          else if (!iguales(eco[k], v) && k !== 'observacion' && k !== 'supervisor' && k !== 'estadoArea') conflictos.push({ orden: o.numero, entidad: asg.nombre, campo: k, plataforma: eco[k], excel: v });
        }
        cambios.push(...camb);
        contratosExistentes.push({ orden: o.numero, entidad: asg.nombre, id: existente.id, cambios: camb.length });
        (o as any)._existente = { id: existente.id, camb, campos };
        continue;
      }

      // Nueva
      contratosNuevos.push({ orden: o.numero, entidad: asg.nombre, certeza: asg.certeza, inicio: o.inicio, fin: o.fin, valorTotal: o.valorTotal != null ? r2(o.valorTotal) : null, puestos: puestosEco, horas, region, lugar: o.lugar, sinFechas: !tieneFechas, baja });
      (o as any)._nueva = { provincia, region, horas, armamento, baja, tieneFechas, idTemp: idTemporal--, v2: camposV2(o) };
      if (!tieneFechas) preguntas.push(`La orden ${o.numero} (${o.entidadExcel}) no tiene fechas en el Excel: se carga como «por completar» (fechas provisionales) hasta que el área las dé.`);
      if (o.valorTotal == null) preguntas.push(`La orden ${o.numero} (${o.entidadExcel}) no tiene monto en el Excel.`);
    }
    // Números de orden repetidos dentro del Excel
    const cuenta = new Map<string, Orden[]>();
    for (const o of ordenes) cuenta.set(o.numero, [...(cuenta.get(o.numero) ?? []), o]);
    for (const [n, os] of cuenta) if (os.length > 1) preguntas.push(`El número ${n} está repetido en el Excel (filas ${os.map((x) => x.fila).join(' y ')}: ${os.map((x) => x.entidadExcel + ' · ' + x.lugar).join(' / ')}). Se cargaron las dos como órdenes distintas; el área debe confirmar el número correcto de una.`);

    // Entidades: provincia vacía → se completa si todas sus órdenes caen en la misma provincia
    for (const e of entidades) {
      const provs = provinciasPorEntidad.get(sinTildes(e.nombre));
      if (e.provincia == null && provs && provs.size === 1) cambios.push({ tabla: 'CPEntidadPublica', id: e.id, campo: 'provincia', antes: null, despues: [...provs][0] });
    }

    // Histórico facturado (hoja «Histórico ventas»)
    const fotosNuevas: { mes: string; valor: number }[] = [];
    for (const f of facturado) {
      const previa = fotos.get(f.mes);
      if (!previa) fotosNuevas.push(f);
      else if (Math.abs(+previa.valor - f.valor) > 0.01) conflictos.push({ orden: '-', entidad: 'Facturación del mes', campo: `facturado ${f.mes}`, plataforma: previa.valor, excel: f.valor });
    }

    // Armas del inventario: solo se completan campos VACÍOS (municiones, caducidad del permiso y ciudad); lo distinto no se toca.
    const invArmas: any[] = (await cli.query('select id, serie, municiones, "permisoVence", ciudad from "InvArma" where "companyId"=$1', [empresaId])).rows;
    const invPorSerie = new Map(invArmas.map((a) => [sinTildes(a.serie).replace(/ /g, ''), a]));
    const armasSinInventario: string[] = [];
    for (const a of armasExcel) {
      const inv = invPorSerie.get(sinTildes(a.serie).replace(/ /g, ''));
      if (!inv) { armasSinInventario.push(`${a.serie} (${a.hoja})`); continue; }
      if (inv.municiones == null && a.municiones != null) cambios.push({ tabla: 'InvArma', id: inv.id, campo: 'municiones', antes: null, despues: Math.round(a.municiones) });
      if (inv.permisoVence == null && a.caduca) cambios.push({ tabla: 'InvArma', id: inv.id, campo: 'permisoVence', antes: null, despues: a.caduca });
      if (inv.ciudad == null && a.ciudad && a.ubicacion) cambios.push({ tabla: 'InvArma', id: inv.id, campo: 'ciudad', antes: null, despues: a.ubicacion });
    }
    if (armasSinInventario.length) preguntas.push(`${armasSinInventario.length} arma(s) del Excel no están en el inventario (no se crean): ${armasSinInventario.join(', ')}.`);

    // Rellenos sin número real (candidatos a reemplazar)
    const rellenos = contratos
      .filter((c) => /^POR COMPLETAR/i.test(c.numero) && !yaAsignados.has(c.id))
      .map((c) => {
        const ent = entidades.find((e) => e.id === c.entidadId);
        const cand = ordenes.filter((o) => sinTildes(asignada.get(o)!.nombre) === sinTildes(ent?.nombre ?? '')).map((o) => o.numero);
        return { contratoId: c.id, entidad: ent?.nombre, puestosCargados: c.puestos, ordenesDelExcel: cand };
      });

    // ---------------- Aplicar
    const resumen = {
      empresaId, yaAplicadaAntes: yaAplicada,
      ordenesExcel: ordenes.length,
      contratosNuevos: contratosNuevos.length, contratosExistentes: contratosExistentes.length,
      entidadesNuevas: entidadesNuevas.size, cambiosEnExistentes: cambios.length, fotosFacturado: fotosNuevas.length,
      conflictos: conflictos.length, rellenosSinVincular: rellenos.length,
    };
    if (APLICAR) {
      if (!usuarioCreador) throw new Error('No hay usuario para firmar los contratos nuevos (createdBy).');
      // Entidades nuevas
      for (const [clave, n] of entidadesNuevas) {
        const prov = n.provincias.size === 1 ? [...n.provincias][0] : null;
        const r = await cli.query(`insert into "CPEntidadPublica" (nombre, tipo, provincia, "companyId", "updatedAt") values ($1,'PUBLICA',$2,$3,now()) returning id`, [n.nombre, prov, empresaId]);
        entidadPorNombre.set(clave, { id: r.rows[0].id, nombre: n.nombre, provincia: prov, tipo: 'PUBLICA', archivada: false });
      }
      // Cambios a contratos/entidades existentes (solo campos vacíos)
      for (const c of cambios) {
        if (c.tabla === 'CPContrato') {
          const col = c.campo;
          const valor = col === 'fechaInicio' || col === 'fechaFin' ? (c.despues as string) : c.despues;
          await cli.query(`update "CPContrato" set "${col}"=$1, "updatedAt"=now() where id=$2 and "companyId"=$3`, [valor, c.id, empresaId]);
        } else if (c.tabla === 'InvArma') {
          const col = c.campo === 'permisoVence' ? '"permisoVence"' : c.campo;
          await cli.query(`update "InvArma" set ${col}=$1, "updatedAt"=now() where id=$2 and "companyId"=$3 and ${col} is null`, [c.despues, c.id, empresaId]);
        } else if (c.tabla === 'CPEntidadPublica') {
          await cli.query(`update "CPEntidadPublica" set provincia=$1, "updatedAt"=now() where id=$2 and "companyId"=$3 and provincia is null`, [c.despues, c.id, empresaId]);
        }
      }
      // Filas de economía de contratos existentes
      for (const o of ordenes) {
        const ex = (o as any)._existente;
        if (!ex) continue;
        const eco = ecos.get(ex.id);
        const cols = Object.keys(ex.campos).filter((k) => ex.campos[k] != null);
        if (!eco) {
          await cli.query(
            `insert into "CPContratoEconomia" ("contratoId","companyId",${cols.map((c) => `"${c}"`).join(',')},"baja","origen") values ($1,$2,${cols.map((_, i) => `$${i + 3}`).join(',')},$${cols.length + 3},$${cols.length + 4}) on conflict ("contratoId") do nothing`,
            [ex.id, empresaId, ...cols.map((c) => ex.campos[c]), /DAR DE BAJA|BAJA/.test(sinTildes(o.estadoExcel ?? '')), ORIGEN],
          );
        } else {
          for (const k of cols) if (eco[k] == null) await cli.query(`update "CPContratoEconomia" set "${k}"=$1, "updatedAt"=now() where "contratoId"=$2`, [ex.campos[k], ex.id]);
        }
      }
      // Contratos nuevos
      for (const o of ordenes) {
        const nu = (o as any)._nueva;
        if (!nu) continue;
        const asg = asignada.get(o)!;
        const ent = entidadPorNombre.get(sinTildes(asg.nombre))!;
        const inicio = nu.tieneFechas ? o.inicio : '2026-07-01';
        const fin = nu.tieneFechas ? o.fin : '2026-10-01';
        const estado = nu.baja || (nu.tieneFechas && o.fin! < hoy) ? 'FINALIZADO' : 'ACTIVO';
        const objeto = nu.tieneFechas ? (o.descripcion ?? 'Servicio de vigilancia y seguridad privada') : `${o.descripcion ?? 'Servicio de vigilancia y seguridad privada'} (datos del contrato por completar; fechas provisionales)`;
        const r = await cli.query(
          `insert into "CPContrato" ("companyId","entidadId",numero,objeto,"fechaInicio","fechaFin","valorTotal",estado,"tipoCompra","plazoDias","createdBy","updatedAt")
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()) returning id`,
          [empresaId, ent.id, o.numero, objeto, inicio, fin, o.valorTotal != null ? r2(o.valorTotal) : null, estado, o.numero.startsWith('CE-') ? 'Catálogo electrónico' : null, nu.tieneFechas ? diasEntre(o.inicio!, o.fin!) : null, usuarioCreador],
        );
        await cli.query(
          `insert into "CPContratoEconomia" ("contratoId","companyId","lugarServicio","provincia","region","puestosContratados","horasServicio","armamento","supervisor","duracionMeses","curDevengado","observacion","baja","origen",
             "armaLetal","armaMovil","armaFogueo","armaTraumatica","sinArma","decomiso","facturaMensualArea","variacionEmisionCur","variacionDesembolso","estadoArea")
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
          [r.rows[0].id, empresaId, o.lugar, nu.provincia, nu.region, o.puestos, nu.horas, nu.armamento, o.supervisor, o.duracion != null ? Math.round(o.duracion) : null, o.curDevengado != null ? Math.round(o.curDevengado) : null, o.observacion, nu.baja, ORIGEN,
            nu.v2.armaLetal, nu.v2.armaMovil, nu.v2.armaFogueo, nu.v2.armaTraumatica, nu.v2.sinArma, nu.v2.decomiso, nu.v2.facturaMensualArea, nu.v2.variacionEmisionCur, nu.v2.variacionDesembolso, nu.v2.estadoArea],
        );
      }
      for (const f of fotosNuevas)
        await cli.query(`insert into "CPFotoMensual" ("companyId",mes,tipo,datos) values ($1,$2,'FACTURADO_AREA',$3) on conflict ("companyId",mes,tipo) do nothing`, [empresaId, f.mes, JSON.stringify({ valor: f.valor, fuente: 'Excel del área (Histórico de ventas Ene–Nov 2026)' })]);
      await cli.query(`insert into "MigracionDatos" (clave) values ($1) on conflict (clave) do nothing`, [CLAVE_MIGRACION]);
      await cli.query('COMMIT');
    } else {
      await cli.query('ROLLBACK');
    }

    const salida = {
      modo: APLICAR ? 'aplicado' : 'simulacion', base: dbActual, resumen,
      entidadesNuevas: [...entidadesNuevas.values()].map((e) => ({ nombre: e.nombre, provincia: e.provincias.size === 1 ? [...e.provincias][0] : null, nota: [...e.notas].join(' ') })),
      mapaEntidades, contratosNuevos, contratosExistentes, cambiosEnExistentes: cambios, fotosNuevas, conflictos, correccionesDelExcel: correcciones, preguntas, rellenosSinVincular: rellenos,
    };
    const jsonRuta = opt('--json');
    if (jsonRuta) fs.writeFileSync(jsonRuta, JSON.stringify(salida, null, 2));
    console.log(JSON.stringify(resumen, null, 2));
    console.log(`Conflictos: ${conflictos.length}; correcciones al Excel: ${correcciones.length}; preguntas: ${preguntas.length}`);
    if (!jsonRuta) console.log('(usa --json <archivo> para guardar el detalle)');
  } catch (e) {
    try { await cli.query('ROLLBACK'); } catch { /* ya cerrada */ }
    console.error('Falló y no se cambió nada:', (e as Error).message);
    process.exitCode = 1;
  } finally {
    cli.release();
    await pool.end();
  }
})();

