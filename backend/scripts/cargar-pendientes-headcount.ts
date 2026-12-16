/**
 * Registra los AVISOS DE DATOS PENDIENTES que dejó la carga del Excel de RRHH (2026-12-16): personas con datos que solo puede
 * completar un área (Operaciones: su puesto; RRHH: si siguen activas o cuándo salieron). No adivina nada: guarda un aviso por
 * persona (tabla `DatoPendiente`, ver `src/modules/datos-pendientes/`) con lo que decía el Excel, y no cambia asignaciones,
 * personas ni puestos.
 *
 * El repositorio es PÚBLICO: aquí no hay cédulas ni nombres. Se leen de DOS archivos que quedan FUERA del repo:
 *   --excel=<ruta del headcount.xlsx>   (hoja HEADCOUNT, cabecera en la fila 2)
 *   --casos=<ruta de un JSON>           lista de casos:  [{ "tipo": "...", "buscar": "<cédula o parte del nombre>", "entidad": "<solo PUESTO_SIN_DEFINIR>" }]
 * Tipos de PERSONA: PUESTO_SIN_DEFINIR (Operaciones; «entidad» es el nombre de la entidad en Operaciones), PUESTO_A_CONFIRMAR (Operaciones;
 * la persona ya tiene puesto y el Excel dice otra cosa), ESTADO_POR_CONFIRMAR y SALIDA_POR_CONFIRMAR (RRHH; la persona NO está en la plataforma).
 * «buscar»: 10 dígitos = cédula; si no, todas las palabras (sin tildes) deben estar en el nombre del Excel. Debe dar UNA sola persona.
 * Tipos de CONTRATO (llevan «numero» = el número de orden, tal como está en la plataforma; sin Excel): ORDEN_REPETIDA (Contratación Pública;
 * un aviso por cada contrato que lleva ese número), ORDEN_SIN_FECHAS (Contratación Pública; fechas provisionales) y PUESTOS_POR_REVISAR
 * (Operaciones; lleva «esperados» = los puestos que dice el Excel; avisa si la plataforma tiene menos). «nota» opcional se añade al texto.
 * Además, --avisos=<json> carga avisos ya armados por otro proceso: [{ area, tipo, cedula, nombre, detalle, datosExcel, destino? }].
 *
 * Por defecto SIMULA (no escribe nada). Aplicar:  ... --aplicar --confirmar-bd=<nombre de la BD>
 * Idempotente: un aviso ya registrado no se repite. Una persona que ya no necesita el aviso (RRHH: ya está en la plataforma;
 * puesto sin definir: ya tiene puesto) se omite y se lista.
 *
 * Uso (desde backend/):
 *   npx ts-node --transpile-only scripts/cargar-pendientes-headcount.ts --excel="<xlsx>" --casos="<json>" [--empresa=1] [--aplicar --confirmar-bd=<bd>]
 */
import 'reflect-metadata';
import 'dotenv/config'; // toma backend/.env solo si DATABASE_URL no viene ya en el entorno (no pisa lo exportado)
import * as fs from 'fs';
import { createHash } from 'crypto';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../src/prisma/prisma.service';
import { AREAS_PENDIENTE, AreaPendiente, DatosPendientesService, TIPOS_PENDIENTE } from '../src/modules/datos-pendientes/datos-pendientes.service';
import { separarNombreAproximado } from '../src/modules/personal/utils/separar-nombre.util';

const args = new Map<string, string>();
{
  const crudos = process.argv.slice(2);
  for (let i = 0; i < crudos.length; i++) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(crudos[i]);
    if (!m) continue;
    // Acepta «--excel ruta» además de «--excel=ruta».
    if (m[2] === undefined && crudos[i + 1] && !crudos[i + 1].startsWith('--')) args.set(m[1], crudos[++i]);
    else args.set(m[1], m[2] ?? 'true');
  }
}
const APLICAR = args.has('aplicar');
const RUTA_EXCEL = args.get('excel') ?? '';
const RUTA_CASOS = args.get('casos') ?? '';
const EMPRESA = Number(args.get('empresa') ?? 1);
const CONFIRMAR_BD = args.get('confirmar-bd') ?? '';
const RUTA_AVISOS = args.get('avisos') ?? '';

interface Caso {
  tipo: string;
  buscar?: string;
  entidad?: string;
  numero?: string;
  esperados?: number;
  nota?: string;
}
interface AvisoListo {
  area: string;
  tipo: string;
  cedula?: string | null;
  nombre?: string;
  detalle: string;
  datosExcel?: Record<string, unknown>;
  destino?: string | null;
}
/** Texto con el que se muestra un aviso de `--avisos`: dice qué dato está inconsistente y qué hay que confirmar, sin hablar de hojas, filas ni fórmulas (esos datos de origen quedan guardados, no se muestran). */
function textoAviso(tipo: string, a: AvisoListo): string {
  const d = (a.datosExcel ?? {}) as Record<string, unknown>;
  const original = limpio(a.detalle);
  const fechas = original.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  const entre = (t: string) => Array.from(t.matchAll(/«([^»]+)»/g)).map((m) => m[1]);
  const texto = (v: unknown) => (typeof v === 'string' ? v : Array.isArray(v) ? v.join(' ') : '');
  switch (tipo) {
    case 'NOMBRE_DISTINTO_ENTRE_HOJAS': {
      const n = Array.from(new Set(entre(texto(d['filas']))));
      return n.length >= 2 ? `El nombre figura escrito de dos formas («${n[0]}» y «${n[1]}»): confirmar la grafía correcta.` : 'El nombre figura escrito de formas distintas: confirmar la grafía correcta.';
    }
    case 'CORREO_INVALIDO': return original.replace(/^correo:\s*/i, 'El correo parece mal escrito: ').replace(/\.$/, '') + '. Confirmar el correo correcto.';
    case 'SALIDA_SIN_REGISTRAR_EN_SALIDAS': {
      const sal = limpio(d['salidaHeadcount']) || fechas[0] || '';
      return /escrito a mano/.test(original)
        ? `Figura como activo aunque ya salió el ${sal}: confirmar su estado y dejar registrada la salida.`
        : `Tiene salida el ${sal} pero no está registrada con su motivo: registrar la salida (fecha y motivo).`;
    }
    case 'FECHA_INGRESO_SOSPECHOSA': return `La fecha de ingreso ${fechas[0] ?? ''} es anterior a 2015 y probablemente no es real: confirmar la fecha de ingreso.`;
    case 'CEDULA_CON_OTRA_PERSONA': {
      const n = entre(texto(d['filas']));
      return `La misma cédula figura también con el nombre de otra persona${n[1] ? ` («${n[1]}»)` : ''}: confirmar la cédula correcta.`;
    }
    case 'SALIDA_NO_COINCIDE_HEADCOUNT': return `Tiene dos fechas de salida distintas (${fechas[0] ?? ''} y ${fechas[1] ?? ''}): confirmar la correcta.`;
    case 'SALIDA_ANTES_DE_INGRESO': return `La fecha de salida (${fechas[0] ?? ''}) es anterior a la de ingreso (${fechas[1] ?? ''}): confirmar ambas fechas; por eso no se pudo dar de alta en la plataforma.`;
    case 'CONTRADICCION_ENTRE_HOJAS': {
      if (/Entrenamiento/i.test(original)) return `Entrenamiento: figura «sin reentrenamiento» pero también con la fecha ${fechas[0] ?? ''}: confirmar cuál es correcto.`;
      if (/Nivel (I|II)/i.test(original)) return `${/Nivel (I+)/i.exec(original)?.[0] ?? 'Nivel'}: figura como «sí» y como «no» (la plataforma tiene «sí»): confirmar cuál es correcto.`;
      const campo = /Fecha de ingreso/i.test(original) ? 'Fecha de ingreso' : 'Dato';
      return `${campo}: figuran dos valores distintos${fechas.length > 1 ? ` (${fechas[0]} y ${fechas[1]})` : ''}: confirmar el correcto.`;
    }
    case 'NOMBRE_INCOMPLETO': {
      const n = entre(original);
      return `El nombre figura más corto («${n[0] ?? ''}») que el registrado en la plataforma («${n[1] ?? ''}»): confirmar el nombre completo.`;
    }
    case 'CARGO_VACIO': return 'No se tiene el cargo de la persona: indicarlo.';
    case 'NOMBRE_ORDEN': {
      const n = entre(original);
      return `El nombre figura en otro orden («${n[0] ?? ''}») que el registrado («${n[1] ?? ''}»): confirmar el orden correcto de apellidos y nombres.`;
    }
    case 'PROYECTO_SIN_PUESTO_CONCRETO': return original.replace(/no dice el puesto concreto/, 'no indica el puesto concreto').replace(/la plataforma no lo tiene en ningún puesto/, 'la persona no está en ningún puesto');
    case 'FILA_HEADCOUNT_DESALINEADA': return 'Los datos de ingreso de esta persona pueden estar mezclados con los de otra: confirmar su proyecto, fecha de ingreso y nacimiento.';
    case 'TIPO_PROYECTO_INCOHERENTE': {
      const n = entre(original);
      return `Figura en un proyecto público pero «${n[1] ?? n[0] ?? ''}» es de una entidad privada: confirmar el tipo de proyecto.`;
    }
    case 'SIN_FECHA_INGRESO': return 'No se tiene la fecha de ingreso: indicarla.';
    case 'ESTADO_VACIO': return 'No se sabe si está activo o inactivo (ni su fecha de salida), por eso no se dio de alta en la plataforma: confirmar su estado.';
    case 'FALTA_EN_HEADCOUNT': return `Tiene ingreso el ${fechas[0] ?? ''} pero no cuenta entre el personal activo de los reportes: confirmar que está activo.`;
    case 'SOLO_EN_PUBLICO': return `Figura trabajando${d['proyecto'] ? ` en el proyecto «${String(d['proyecto'])}»` : ''} pero sin fecha de ingreso, estado ni cargo: completar sus datos.`;
    case 'ACTIVO_EN_PLATAFORMA_SIN_HEADCOUNT': {
      const m = /\(puesto ([^)]+)\), con (\d+) turnos hasta (\d{4}-\d{2}-\d{2})/.exec(original);
      const sinCedula = /no tiene cédula/.test(original) ? ' y no tiene cédula' : '';
      return m ? `Está activo en la plataforma (puesto ${m[1]}), con ${m[2]} turnos hasta ${m[3]}, pero no figura en el listado de personal${sinCedula}: indicar si sigue trabajando o su fecha de salida.` : 'Está activo en la plataforma pero no figura en el listado de personal: indicar si sigue trabajando o su fecha de salida.';
    }
    case 'ESTADO_HEADCOUNT_FORMULA': return `Figura como inactivo aunque reingresó el ${limpio(d['ingreso']) || fechas[1] || ''} (salida anterior el ${limpio(d['salidaAnterior']) || fechas[0] || ''}) y otra fuente lo da activo: confirmar su estado actual.`;
    case 'PUBLICO_DESACTUALIZADA': return `Hay ${/(\d+) fechas/.exec(original)?.[1] ?? 'varias'} fechas de reentrenamiento desactualizadas: confirmar las fechas vigentes de esas personas.`;
    case 'FORMULA_CON_ERROR': return `Hay ${/(\d+) celdas/.exec(original)?.[1] ?? 'varios'} datos con valores inválidos (estado documental, observaciones y similares): revisarlos y corregirlos.`;
    case 'FILA_SIN_CEDULA': return 'Falta la cédula de esta persona y no se encuentra por nombre: indicarla.';
    case 'PROYECTO_POR_CONFIRMAR': {
      const n = entre(original);
      const cuantas = /\((\d+) fila/.exec(original)?.[1];
      return `«${n[0] ?? ''}»${cuantas ? ` (${cuantas} personas)` : ''} se cargó como el cliente «${n[1] ?? ''}»: confirmar que es el mismo cliente.`;
    }
    case 'COLUMNAS_SIN_SIGNIFICADO': return 'Hay campos de reentrenamiento y licencia cuyo significado no está claro: indicar qué significan o descartarlos.';
    case 'HOJA_NO_UTILIZABLE': return 'Los datos de nivel y reentrenamiento del personal de proyectos privados parecen copiados de los públicos: confirmar los valores reales.';
    default: return original;
  }
}

const NOMBRE_TIPO: Record<string, string> = {
  NOMBRE_DISTINTO_ENTRE_HOJAS: 'NOMBRE_ESCRITO_DISTINTO',
  SALIDA_SIN_REGISTRAR_EN_SALIDAS: 'SALIDA_SIN_REGISTRAR',
  SALIDA_NO_COINCIDE_HEADCOUNT: 'SALIDA_NO_COINCIDE',
  CONTRADICCION_ENTRE_HOJAS: 'DATOS_CONTRADICTORIOS',
  FILA_HEADCOUNT_DESALINEADA: 'DATOS_POSIBLEMENTE_MEZCLADOS',
  FALTA_EN_HEADCOUNT: 'FALTA_EN_REPORTES',
  SOLO_EN_PUBLICO: 'DATOS_INCOMPLETOS',
  ACTIVO_EN_PLATAFORMA_SIN_HEADCOUNT: 'ACTIVO_SIN_LISTADO',
  ESTADO_HEADCOUNT_FORMULA: 'ESTADO_INCORRECTO',
  PUBLICO_DESACTUALIZADA: 'REENTRENAMIENTO_DESACTUALIZADO',
  FORMULA_CON_ERROR: 'DATOS_INVALIDOS',
  FILA_SIN_CEDULA: 'FALTA_CEDULA',
  COLUMNAS_SIN_SIGNIFICADO: 'CAMPOS_POCO_CLAROS',
  HOJA_NO_UTILIZABLE: 'DATOS_COPIADOS',
};

const TIPOS_CONTRATO = ['ORDEN_REPETIDA', 'ORDEN_SIN_FECHAS', 'PUESTOS_POR_REVISAR'];
const RUTA_CP = '/contratacion-publica/contratos';
const RUTA_OP = '/operaciones/contratos';

const limpio = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function valorCelda(c: unknown): unknown {
  if (c === null || c === undefined) return null;
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : c.toISOString().slice(0, 10);
  if (typeof c === 'object') {
    const o = c as Record<string, unknown>;
    if ('result' in o) return valorCelda(o.result);
    if (typeof o.text === 'string') return o.text;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    return null;
  }
  if (typeof c === 'string') {
    const t = c.trim();
    return !t || /^#[A-Z0-9/]+[!?]?$/.test(t) ? null : t;
  }
  return c;
}

type Fila = Record<string, unknown> & { _fila: number };

async function leerHeadcount(ruta: string): Promise<Fila[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ruta);
  const ws = wb.getWorksheet('HEADCOUNT');
  if (!ws) throw new Error('El Excel no tiene la hoja «HEADCOUNT».');
  const cab = (ws.getRow(2).values as unknown[]).slice(1).map((v) => {
    const x = valorCelda(v);
    return typeof x === 'string' ? x.trim() : null;
  });
  const filas: Fila[] = [];
  ws.eachRow((row, i) => {
    if (i <= 2) return;
    const vals = (row.values as unknown[]).slice(1);
    const o: Fila = { _fila: i };
    cab.forEach((k, j) => {
      if (k) o[k] = valorCelda(vals[j]);
    });
    filas.push(o);
  });
  return filas;
}

const cedulaDe = (v: unknown) => {
  const t = limpio(v).replace(/\s+/g, '');
  return /^\d{1,10}$/.test(t) ? t.padStart(10, '0') : null;
};

/** Las filas del Excel que corresponden a «buscar»; todas deben ser de la misma cédula (si no, es ambiguo). */
function buscarEnExcel(filas: Fila[], buscar: string): { filas: Fila[]; error?: string } {
  const q = limpio(buscar);
  let r: Fila[];
  if (/^\d{9,10}$/.test(q)) r = filas.filter((f) => cedulaDe(f['Cedula']) === q.padStart(10, '0'));
  else {
    const toks = sinTildes(q).split(' ').filter(Boolean);
    r = filas.filter((f) => {
      const n = sinTildes(limpio(f['Colaborador']));
      return toks.length > 0 && toks.every((t) => n.includes(t));
    });
  }
  if (r.length === 0) return { filas: [], error: 'no está en la hoja HEADCOUNT' };
  const personas = new Set(r.map((f) => cedulaDe(f['Cedula']) ?? limpio(f['Colaborador'])));
  if (personas.size > 1) return { filas: [], error: `la búsqueda da ${personas.size} personas distintas; usa la cédula` };
  return { filas: r };
}

const CAMPOS_EXCEL = [
  'Cedula', 'Colaborador', 'Contacto', 'Correo', 'Sexo', 'Fecha de nacimiento', 'Lugar de residencia', 'Cargo',
  'Lugar de trabajo (Provincia)', 'Lugar de trabajo (Ciudad)', 'GRUPO', 'Proyecto', 'Tipo de proyecto', 'Fecha Ingreso',
  'Fecha Salida', 'Estado', 'Último entrenamiento', 'Vencimiento entrenamiento', 'Nivel 1', 'Nivel 2',
];

async function main() {
  if (!RUTA_CASOS && !RUTA_AVISOS) throw new Error('Falta --casos="<ruta del json>" y/o --avisos="<ruta del json>".');
  if (RUTA_CASOS && !fs.existsSync(RUTA_CASOS)) throw new Error('El archivo de --casos no existe.');
  if (RUTA_AVISOS && !fs.existsSync(RUTA_AVISOS)) throw new Error('El archivo de --avisos no existe.');
  const casos = RUTA_CASOS ? (JSON.parse(fs.readFileSync(RUTA_CASOS, 'utf8')) as Caso[]) : [];
  const avisos = RUTA_AVISOS ? (JSON.parse(fs.readFileSync(RUTA_AVISOS, 'utf8')) as AvisoListo[]) : [];
  if (!Array.isArray(casos) || !Array.isArray(avisos)) throw new Error('Los JSON deben ser una lista.');
  if (casos.length + avisos.length === 0) throw new Error('No hay casos ni avisos para cargar.');
  for (const c of casos) {
    if (!TIPOS_PENDIENTE[c.tipo]) throw new Error(`Tipo de aviso no válido en los casos: «${c.tipo}».`);
    if (TIPOS_CONTRATO.includes(c.tipo) ? !limpio(c.numero) : !limpio(c.buscar)) throw new Error(`Un caso ${c.tipo} no trae ${TIPOS_CONTRATO.includes(c.tipo) ? '«numero»' : '«buscar»'}.`);
  }
  const hayPersonas = casos.some((c) => !TIPOS_CONTRATO.includes(c.tipo));
  if (hayPersonas && (!RUTA_EXCEL || !fs.existsSync(RUTA_EXCEL))) throw new Error('Falta --excel="<ruta del xlsx>" (o el archivo no existe).');

  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const bd = (await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0].db;
    console.log(`Base de datos: ${bd} · empresa ${EMPRESA} · modo ${APLICAR ? 'APLICAR' : 'SIMULACIÓN (no escribe nada)'}`);
    if (APLICAR && CONFIRMAR_BD !== bd) throw new Error(`Para aplicar hay que pasar --confirmar-bd=${bd} (el nombre de la base a la que se está conectando).`);

    const servicio = new DatosPendientesService(prisma);
    if (APLICAR) await servicio.asegurarEsquema();
    const hayTabla = (await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name = 'DatoPendiente'`)[0].n > 0;

    const excel = hayPersonas ? await leerHeadcount(RUTA_EXCEL) : [];
    let nuevos = 0, yaEstaban = 0, omitidos = 0, errores = 0;

    /** Registra (o simula) un aviso; no repite uno que ya está. */
    const guardar = async (a: { area: AreaPendiente; tipo: string; cedula: string | null; clave?: string; nombre: string; detalle: string; datos: Record<string, unknown>; destino: string | null }) => {
      const clave = a.clave ?? a.cedula ?? a.nombre;
      const existe = hayTabla
        ? (await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "DatoPendiente" WHERE "companyId" = ${EMPRESA} AND "tipo" = ${a.tipo} AND "clave" = ${clave}`)[0].n > 0
        : false;
      if (existe) {
        console.log(`ya estaba [${a.tipo}] ${a.nombre}`);
        yaEstaban++;
        return;
      }
      if (APLICAR) {
        const creado = await servicio.registrar({ companyId: EMPRESA, ...a });
        if (creado) nuevos++;
        else yaEstaban++;
        console.log(`${creado ? 'registrado' : 'ya estaba'} [${a.tipo}] ${a.nombre}: ${a.detalle}`);
      } else {
        nuevos++;
        console.log(`registraría [${a.tipo}] (${a.area}) ${a.nombre}: ${a.detalle}`);
      }
    };

    for (const caso of casos) {
      const etiqueta = `[${caso.tipo}]`;
      const area = TIPOS_PENDIENTE[caso.tipo];
      if (TIPOS_CONTRATO.includes(caso.tipo)) {
        const num = limpio(caso.numero);
        const cts = await prisma.$queryRaw<{ id: number; numero: string; entidad: string; estado: string; fechaInicio: Date; fechaFin: Date; puestos: number }[]>`
          SELECT ct."id", ct."numero", e."nombre" AS "entidad", ct."estado", ct."fechaInicio", ct."fechaFin",
                 (SELECT count(*)::int FROM "CPPuestoServicio" ps WHERE ps."contratoId" = ct."id") AS "puestos"
            FROM "CPContrato" ct JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
           WHERE ct."companyId" = ${EMPRESA} AND ct."numero" ILIKE ${'%' + num + '%'} ORDER BY ct."id"`;
        if (cts.length === 0) {
          console.log(`ERROR ${etiqueta} ${num}: no hay ningún contrato con ese número en la plataforma.`);
          errores++;
          continue;
        }
        const nota = limpio(caso.nota) ? ` ${limpio(caso.nota)}` : '';
        if (caso.tipo === 'ORDEN_REPETIDA' && cts.length < 2) {
          console.log(`omitido ${etiqueta} ${num}: solo hay un contrato con ese número (ya no está repetido).`);
          omitidos++;
          continue;
        }
        if (caso.tipo === 'PUESTOS_POR_REVISAR') {
          const esperados = Number(caso.esperados);
          if (!Number.isInteger(esperados) || esperados < 1) {
            console.log(`ERROR ${etiqueta} ${num}: falta «esperados».`);
            errores++;
            continue;
          }
          if (cts.length !== 1) {
            console.log(`ERROR ${etiqueta} ${num}: da ${cts.length} contratos; usa el número completo.`);
            errores++;
            continue;
          }
          if (cts[0].puestos >= esperados) {
            console.log(`omitido ${etiqueta} ${num}: la plataforma ya tiene ${cts[0].puestos} puestos (el Excel dice ${esperados}).`);
            omitidos++;
            continue;
          }
        }
        for (const ct of cts) {
          const base = { area, tipo: caso.tipo, cedula: null, clave: String(ct.id), nombre: `${ct.numero} · ${ct.entidad}` } as const;
          const datos: Record<string, unknown> = { contratoId: ct.id, numero: ct.numero, entidad: ct.entidad, estado: ct.estado, puestosEnPlataforma: ct.puestos };
          if (caso.tipo === 'ORDEN_REPETIDA') {
            await guardar({ ...base, datos: { ...datos, contratosConEseNumero: cts.length }, destino: `${RUTA_CP}/${ct.id}?editar=1`,
              detalle: `La orden ${num} está en ${cts.length} contratos (${cts.map((c) => c.entidad).join(' y ')}): confirmar cuál es el número correcto de este.${nota}` });
          } else if (caso.tipo === 'ORDEN_SIN_FECHAS') {
            await guardar({ ...base, datos, destino: `${RUTA_CP}/${ct.id}?datosOrden=1`,
              detalle: `No se tienen las fechas de esta orden: se cargó con fechas provisionales. Completar las fechas reales.${nota}` });
          } else {
            const esperados = Number(caso.esperados);
            await guardar({ ...base, datos: { ...datos, puestosSegunExcel: esperados }, destino: `${RUTA_OP}/${ct.id}`,
              detalle: `Se indicaron ${esperados} puestos contratados y hay ${ct.puestos} cargados: revisar si falta un puesto.${nota}` });
          }
        }
        continue;
      }
      const { filas, error } = buscarEnExcel(excel, limpio(caso.buscar));
      if (error) {
        console.log(`ERROR ${etiqueta} «${caso.buscar}»: ${error}.`);
        errores++;
        continue;
      }
      // Una persona puede tener varias filas (periodos de trabajo): la última por fecha de ingreso es la vigente.
      const orden = [...filas].sort((a, b) => limpio(a['Fecha Ingreso']).localeCompare(limpio(b['Fecha Ingreso'])));
      const f = orden[orden.length - 1];
      const nombre = limpio(orden.map((x) => x['Colaborador']).find((n) => limpio(n)) ?? '');
      const cedula = cedulaDe(orden.map((x) => x['Cedula']).find((c) => cedulaDe(c)));
      if (!cedula) {
        console.log(`ERROR ${etiqueta} ${nombre}: la fila del Excel no tiene una cédula válida.`);
        errores++;
        continue;
      }
      const datos: Record<string, unknown> = { fuente: 'headcount.xlsx · hoja HEADCOUNT', filaExcel: f._fila, filasConEstaCedula: filas.length };
      // Los datos de la persona: de la primera a la última fila, lo que la fila vigente trae vacío se conserva de las anteriores.
      for (const x of orden) {
        for (const k of CAMPOS_EXCEL) {
          const v = x[k];
          if (v !== null && v !== undefined && limpio(v) !== '') datos[k] = typeof v === 'string' ? limpio(v) : v;
        }
      }
      if (orden.length > 1) {
        datos.periodosExcel = orden.map((x) => ({ fila: x._fila, ingreso: limpio(x['Fecha Ingreso']) || null, salida: limpio(x['Fecha Salida']) || null, estado: limpio(x['Estado']) || null }));
        // Lo vigente es la última fila: su estado y su salida mandan sobre los de periodos anteriores.
        for (const k of ['Estado', 'Fecha Salida', 'Fecha Ingreso']) {
          if (limpio(f[k]) === '') delete datos[k];
          else datos[k] = typeof f[k] === 'string' ? limpio(f[k]) : f[k];
        }
      }
      const sep = separarNombreAproximado(nombre);
      datos.apellidos = sep.apellidos;
      datos.nombres = sep.nombres;

      // ¿Está la persona en la plataforma?
      const persona = (
        await prisma.$queryRaw<{ id: number; activo: boolean }[]>`
          SELECT g."id", g."activo" FROM "OpGuardia" g WHERE g."companyId" = ${EMPRESA} AND (g."cedula" = ${cedula} OR g."claveRrhh" = ${cedula}) ORDER BY g."id" LIMIT 1`
      )[0];
      const puestos = persona
        ? await prisma.$queryRaw<{ puesto: string; entidad: string }[]>`
            SELECT ps."nombre" AS "puesto", e."nombre" AS "entidad"
              FROM "CPPuestoGuardia" pg JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
              JOIN "CPContrato" ct ON ct."id" = ps."contratoId" JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
             WHERE ps."companyId" = ${EMPRESA} AND pg."cedula" = ${cedula} ORDER BY pg."id"`
        : [];

      let detalle = '';
      if (area === 'RRHH') {
        if (persona) {
          console.log(`omitido ${etiqueta} ${nombre}: ya está en la plataforma (no hace falta el aviso).`);
          omitidos++;
          continue;
        }
        const estado = limpio(f['Estado']);
        const salida = limpio(f['Fecha Salida']);
        if (caso.tipo === 'ESTADO_POR_CONFIRMAR') {
          if (estado) console.log(`  aviso: el Excel SÍ trae estado («${estado}») en la fila vigente de ${nombre}; se registra igual porque lo pediste.`);
          const previa = orden.length > 1 ? orden[orden.length - 2] : null;
          detalle = previa && limpio(previa['Fecha Salida'])
            ? `Figura con salida el ${limpio(previa['Fecha Salida'])} y un nuevo ingreso el ${limpio(f['Fecha Ingreso']) || '(sin fecha)'} sin estado: confirmar si está activo y desde cuándo.`
            : 'No tiene su estado actual registrado: confirmar si está activo y desde cuándo.';
        } else {
          if (!/inactivo/i.test(estado) || salida) console.log(`  aviso: el Excel de ${nombre} no cumple «inactivo sin fecha de salida» (estado «${estado}», salida «${salida}»); se registra igual porque lo pediste.`);
          detalle = 'Figura como inactivo sin fecha de salida: confirmar la fecha de salida o si sigue trabajando.';
        }
      } else {
        if (!persona) {
          console.log(`ERROR ${etiqueta} ${nombre}: no está en la plataforma; un aviso de puesto necesita a la persona registrada.`);
          errores++;
          continue;
        }
        if (caso.tipo === 'PUESTO_SIN_DEFINIR') {
          if (puestos.length > 0) {
            console.log(`omitido ${etiqueta} ${nombre}: ya tiene puesto (${puestos.map((p) => p.puesto).join(' / ')}).`);
            omitidos++;
            continue;
          }
          const nombreEntidad = limpio(caso.entidad);
          if (!nombreEntidad) {
            console.log(`ERROR ${etiqueta} ${nombre}: falta «entidad» en el caso.`);
            errores++;
            continue;
          }
          const ents = await prisma.$queryRaw<{ id: number; nombre: string }[]>`
            SELECT "id", "nombre" FROM "CPEntidadPublica" WHERE "companyId" = ${EMPRESA} AND lower("nombre") = lower(${nombreEntidad})`;
          if (ents.length !== 1) {
            console.log(`ERROR ${etiqueta} ${nombre}: la entidad «${nombreEntidad}» da ${ents.length} resultados en Operaciones.`);
            errores++;
            continue;
          }
          datos.entidadId = ents[0].id;
          datos.entidad = ents[0].nombre;
          detalle = `Está en ${ents[0].nombre}, pero no se sabe en qué edificio: falta asignarle el puesto.`;
        } else {
          const excelDice = limpio(f['Proyecto']);
          if (!excelDice) {
            console.log(`ERROR ${etiqueta} ${nombre}: el Excel no trae proyecto.`);
            errores++;
            continue;
          }
          datos.puestosActuales = puestos.map((p) => `${p.puesto} (${p.entidad})`);
          detalle = `Figura en «${excelDice}»${puestos.length ? ` y hoy está asignado a «${puestos.map((p) => p.puesto).join(' / ')}»` : ' y hoy no tiene puesto asignado'}: confirmar cuál es su puesto actual (o si cubre ambos).`;
        }
      }

      await guardar({ area, tipo: caso.tipo, cedula, nombre, detalle, datos, destino: null });
    }

    // Avisos ya armados por otro proceso (--avisos): se registran tal cual; los de RRHH de personas que ya están en la plataforma se omiten.
    for (const a of avisos) {
      const area = String(a.area ?? '') as AreaPendiente;
      const cedula = a.cedula ? limpio(a.cedula) : null;
      const nombre = limpio(a.nombre) || (cedula ?? '');
      // El tipo viene como texto libre («nombre-distinto-entre-hojas»): se normaliza a NOMBRE_DISTINTO_ENTRE_HOJAS.
      const tipoOrigen = sinTildes(String(a.tipo ?? '')).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
      // El nombre del tipo también se ve en pantalla (como título del grupo): sin hablar de hojas, filas, fórmulas ni del origen.
      const tipo = NOMBRE_TIPO[tipoOrigen] ?? tipoOrigen;
      if (!AREAS_PENDIENTE.includes(area) || !/^[A-Z][A-Z0-9_]{2,40}$/.test(tipo) || !limpio(a.detalle)) {
        console.log(`ERROR [avisos] un aviso no tiene área, tipo o detalle válidos (${a.tipo ?? '?'}).`);
        errores++;
        continue;
      }
      if (area === 'RRHH' && cedula) {
        // Solo se omiten los avisos que hablan de una persona que NO está (alta pendiente); los demás tipos son de personas que sí están.
        const ya = (await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "OpGuardia" WHERE "companyId" = ${EMPRESA} AND ("cedula" = ${cedula} OR "claveRrhh" = ${cedula})`)[0].n;
        if (ya > 0 && /ESTADO|SALIDA|ALTA|NO_ESTA/.test(tipo)) {
          console.log(`omitido [${tipo}] ${nombre}: ya está en la plataforma.`);
          omitidos++;
          continue;
        }
      }
      const datos: Record<string, unknown> = { fuente: 'avisos json', ...(a.datosExcel ?? {}) };
      if (typeof datos['Colaborador'] === 'string' && !datos['apellidos']) {
        const sep = separarNombreAproximado(String(datos['Colaborador']));
        datos.apellidos = sep.apellidos;
        datos.nombres = sep.nombres;
      }
      // Varios avisos del mismo tipo para una misma persona (o sin cédula) se distinguen por su texto; sigue siendo idempotente.
      const clave = `${cedula ?? nombre}#${createHash('sha1').update(limpio(a.detalle)).digest('hex').slice(0, 8)}`; // el hash va sobre el texto original: la clave no cambia aunque cambie la redacción
      await guardar({ area, tipo, cedula, clave, nombre, detalle: textoAviso(tipoOrigen, a), datos, destino: a.destino ? limpio(a.destino) : null });
    }
    console.log(`\nResumen: ${APLICAR ? 'registrados' : 'por registrar'} ${nuevos} · ya estaban ${yaEstaban} · omitidos ${omitidos} · con error ${errores}.`);
    if (errores > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  // Nunca se muestra la URL de la base: solo el mensaje corto.
  console.error(`No se pudo completar: ${String((err as Error)?.message ?? err).split('\n')[0].replace(/postgres(ql)?:\/\/\S+/g, '[base de datos]')}`);
  process.exit(1);
});
