/**
 * Plan de cuentas (2026-12-16, M-060): reglas puras, sin base de datos (se prueban en plan-cuentas.util.spec.ts).
 * Lectura de la hoja (CSV o Excel), planificación de la importación (altas, cambios y errores ANTES de aplicar) y
 * sugerencias de cuenta por categoría de gasto.
 */
import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { esZip, filasDeCsv, tamanoDescomprimidoDeclarado, valorCelda, type Celda } from './conciliacion.util';

export const TIPOS_CUENTA: Record<string, string> = {
  ACTIVO: 'Activo',
  PASIVO: 'Pasivo',
  PATRIMONIO: 'Patrimonio',
  INGRESOS: 'Ingresos',
  COSTOS_GASTOS: 'Costos y gastos',
  ORDEN: 'Cuentas de orden',
};

export const MAX_BYTES_PLAN = 3 * 1024 * 1024;
export const MAX_FILAS_PLAN = 5000;
const MAX_COLUMNAS_PLAN = 30;
const MAX_BYTES_DESCOMPRIMIDO_PLAN = 40 * 1024 * 1024;
export const MAX_CODIGO = 30;
export const MAX_NOMBRE = 160;
/** Tope de filas de cada lista de la vista previa (el resumen siempre trae el total). */
export const TOPE_LISTA_PREVIA = 300;

export const normalizar = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

const ALIAS_TIPO: Record<string, string> = {
  ACTIVO: 'ACTIVO', ACTIVOS: 'ACTIVO',
  PASIVO: 'PASIVO', PASIVOS: 'PASIVO',
  PATRIMONIO: 'PATRIMONIO',
  INGRESO: 'INGRESOS', INGRESOS: 'INGRESOS',
  COSTOS_GASTOS: 'COSTOS_GASTOS', 'COSTOS Y GASTOS': 'COSTOS_GASTOS', 'COSTOS/GASTOS': 'COSTOS_GASTOS', COSTO: 'COSTOS_GASTOS',
  COSTOS: 'COSTOS_GASTOS', GASTO: 'COSTOS_GASTOS', GASTOS: 'COSTOS_GASTOS', EGRESOS: 'COSTOS_GASTOS', EGRESO: 'COSTOS_GASTOS',
  ORDEN: 'ORDEN', 'CUENTAS DE ORDEN': 'ORDEN', 'CUENTA DE ORDEN': 'ORDEN',
};

/** Clave canónica del tipo escrito por una persona (con o sin tildes y mayúsculas), o null si no se entiende. */
export function tipoDeTexto(t: unknown): string | null {
  if (typeof t !== 'string') return null;
  return ALIAS_TIPO[normalizar(t)] ?? null;
}

/** Problema del código (para decirlo corto), o null si está bien. */
export function problemaCodigo(c: string): string | null {
  if (!c) return 'Falta el código.';
  if (c.length > MAX_CODIGO) return `El código es muy largo (máximo ${MAX_CODIGO} caracteres).`;
  if (!/^[0-9A-Za-z][0-9A-Za-z.-]*$/.test(c) || c.endsWith('.') || c.includes('..')) {
    return 'El código solo lleva números, letras, puntos y guiones (por ejemplo 5.01.02.09.02).';
  }
  return null;
}

/** Orden natural de códigos: 1.2 antes que 1.10; un código va antes que sus hijas. */
export function compararCodigos(a: string, b: string): number {
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const na = /^\d+$/.test(pa[i]);
    const nb = /^\d+$/.test(pb[i]);
    if (na && nb) {
      const d = Number(pa[i]) - Number(pb[i]);
      if (d !== 0) return d;
      if (pa[i].length !== pb[i].length) return pa[i].length - pb[i].length;
    } else {
      const d = pa[i].localeCompare(pb[i], 'es');
      if (d !== 0) return d;
    }
  }
  return 0;
}

/** Código del padre deducido quitando el último tramo («5.01.02» → «5.01»); el primero que exista en la lista. */
export function padreDeducido(codigo: string, existe: (c: string) => boolean): string | null {
  let c = codigo;
  while (c.includes('.')) {
    c = c.slice(0, c.lastIndexOf('.'));
    if (existe(c)) return c;
  }
  return null;
}

// ───────────────────────────── Lectura de la hoja ─────────────────────────────

/** Matriz de celdas de un .xlsx (primera hoja visible con datos) o de un CSV (utf-8 o Windows). */
export async function leerMatrizPlan(buffer?: Buffer): Promise<Celda[][]> {
  if (!buffer?.length) throw new BadRequestException('Elige la hoja de cálculo con el plan de cuentas.');
  if (buffer.length > MAX_BYTES_PLAN) throw new BadRequestException(`El archivo pesa demasiado: el máximo es ${MAX_BYTES_PLAN / 1024 / 1024} MB.`);
  let matriz: Celda[][] = [];
  if (esZip(buffer)) {
    if (tamanoDescomprimidoDeclarado(buffer) > MAX_BYTES_DESCOMPRIMIDO_PLAN) throw new BadRequestException('El archivo es demasiado grande una vez abierto.');
    const libro = new ExcelJS.Workbook();
    try {
      await libro.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BadRequestException('No se pudo leer el archivo. Sube una hoja de cálculo .xlsx o un archivo .csv.');
    }
    const hoja = libro.worksheets.find((h) => h.state === 'visible' && h.actualRowCount > 0);
    if (!hoja) throw new BadRequestException('El archivo no tiene ninguna hoja con datos.');
    if (hoja.actualRowCount > MAX_FILAS_PLAN + 20) throw new BadRequestException(`El archivo tiene más de ${MAX_FILAS_PLAN} cuentas. Súbelo por partes.`);
    for (let r = 1; r <= hoja.rowCount; r++) {
      const row = hoja.getRow(r);
      if (!row.hasValues) continue;
      const columnas = Math.min(Math.max(row.cellCount, row.actualCellCount), MAX_COLUMNAS_PLAN);
      const celdas: Celda[] = [];
      for (let c = 1; c <= columnas; c++) celdas.push(valorCelda(row.getCell(c).value));
      matriz.push(celdas);
    }
  } else {
    let texto: string;
    try {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      texto = new TextDecoder('latin1').decode(buffer);
    }
    matriz = filasDeCsv(texto).map((f) => f.slice(0, MAX_COLUMNAS_PLAN));
    if (matriz.length > MAX_FILAS_PLAN + 20) throw new BadRequestException(`El archivo tiene más de ${MAX_FILAS_PLAN} cuentas. Súbelo por partes.`);
  }
  matriz = matriz.filter((f) => f.some((c) => c !== null && String(c).trim() !== ''));
  if (!matriz.length) throw new BadRequestException('El archivo está vacío.');
  return matriz;
}

export interface FilaPlan {
  /** Número de fila en la hoja (la de encabezados es la 1). */
  fila: number;
  codigo: string;
  /** Si el código llegó como número con decimales (Excel suele cambiar «1.10» por «1.1»). */
  codigoNumerico: boolean;
  nombre: string;
  tipo: string;
  /** Texto de la columna padre; vacío = se deduce del código. */
  padre: string;
  esGrupo: boolean | null;
  activa: boolean | null;
  clase: string | null;
}

const CAMPOS: Record<string, string[]> = {
  codigo: ['CODIGO', 'COD', 'CUENTA', 'NUMERO DE CUENTA', 'N DE CUENTA'],
  nombre: ['NOMBRE', 'DESCRIPCION', 'NOMBRE DE LA CUENTA', 'NOMBRE CUENTA'],
  tipo: ['TIPO', 'TIPO DE CUENTA', 'TIPO CUENTA', 'CLASIFICACION'],
  padre: ['PADRE', 'CUENTA PADRE', 'CODIGO PADRE', 'PERTENECE A'],
  esGrupo: ['ES GRUPO', 'GRUPO', 'ES_GRUPO', 'AGRUPA'],
  esMovimiento: ['ES MOVIMIENTO', 'MOVIMIENTO', 'ES_MOVIMIENTO', 'DE MOVIMIENTO'],
  activa: ['ACTIVA', 'ACTIVO', 'ESTADO', 'VIGENTE'],
  clase: ['CLASE', 'CLASE CODIGO', 'CLASE_CODIGO'],
};

const clave = (s: string) => normalizar(String(s).replace(/_/g, ' ')).replace(/[^A-Z0-9 ]/g, '').trim();
const CAMPOS_NORM: Record<string, string[]> = Object.fromEntries(Object.entries(CAMPOS).map(([k, v]) => [k, v.map(clave)]));

/** true/false de «Sí», «No», «true», «1»… o null si está vacío; `undefined` si no se entiende. */
export function aBooleano(c: Celda): boolean | null | undefined {
  if (c === null || c === undefined) return null;
  const t = clave(String(c));
  if (!t) return null;
  if (['SI', 'S', 'TRUE', '1', 'X', 'YES', 'VERDADERO', 'ACTIVA', 'ACTIVO', 'VIGENTE'].includes(t)) return true;
  if (['NO', 'N', 'FALSE', '0', 'FALSO', 'INACTIVA', 'INACTIVO'].includes(t)) return false;
  return undefined;
}

/**
 * Convierte la matriz en filas del plan. Reconoce los encabezados en español («Código», «Cuenta padre», «Es grupo»…) y en
 * el formato corto (`codigo`, `padre`, `es_grupo`, `es_movimiento`). Una celda de booleano que no se entiende se avisa
 * como error de esa fila (`ilegibles`), no se adivina.
 */
export function filasDePlan(matriz: Celda[][]): { filas: FilaPlan[]; ilegibles: { fila: number; codigo: string; mensaje: string }[]; hayPadre: boolean } {
  const idxEnc = matriz.findIndex((f) => {
    const cl = f.map((c) => clave(String(c ?? '')));
    return cl.some((c) => CAMPOS_NORM.codigo.includes(c)) && cl.some((c) => CAMPOS_NORM.nombre.includes(c));
  });
  if (idxEnc < 0) throw new BadRequestException('No se encontró la fila de encabezados. La hoja necesita al menos las columnas «Código» y «Nombre».');
  const enc = matriz[idxEnc].map((c) => clave(String(c ?? '')));
  const col = (campo: string) => enc.findIndex((e) => CAMPOS_NORM[campo].includes(e));
  const iCodigo = col('codigo'), iNombre = col('nombre'), iTipo = col('tipo'), iPadre = col('padre'), iGrupo = col('esGrupo'), iMov = col('esMovimiento'),
    iActiva = col('activa'), iClase = col('clase');
  const texto = (f: Celda[], i: number) => (i < 0 ? '' : String(f[i] ?? '').trim());
  const filas: FilaPlan[] = [];
  const ilegibles: { fila: number; codigo: string; mensaje: string }[] = [];
  for (let n = idxEnc + 1; n < matriz.length; n++) {
    const f = matriz[n];
    const num = n + 1;
    const rawCodigo = iCodigo >= 0 ? f[iCodigo] : null;
    const codigoNumerico = typeof rawCodigo === 'number' && !Number.isInteger(rawCodigo);
    const codigo = rawCodigo === null || rawCodigo === undefined ? '' : String(rawCodigo).trim();
    const nombre = texto(f, iNombre);
    if (!codigo && !nombre) continue;
    // La fila de títulos repetida a mitad de la hoja (listas pegadas por bloques) no es una cuenta.
    if (CAMPOS_NORM.codigo.includes(clave(codigo)) && CAMPOS_NORM.nombre.includes(clave(nombre))) continue;
    let esGrupo: boolean | null = null;
    let activa: boolean | null = null;
    const g = iGrupo >= 0 ? aBooleano(f[iGrupo]) : null;
    const m = iMov >= 0 ? aBooleano(f[iMov]) : null;
    const a = iActiva >= 0 ? aBooleano(f[iActiva]) : null;
    if (g === undefined) ilegibles.push({ fila: num, codigo, mensaje: 'En «Es grupo» escribe Sí o No.' });
    else if (m === undefined) ilegibles.push({ fila: num, codigo, mensaje: 'En «Es movimiento» escribe Sí o No.' });
    else if (a === undefined) ilegibles.push({ fila: num, codigo, mensaje: 'En «Activa» escribe Sí o No.' });
    else {
      esGrupo = g !== null ? g : m !== null ? !m : null;
      activa = a;
    }
    if (g === undefined || m === undefined || a === undefined) continue;
    filas.push({
      fila: num, codigo, codigoNumerico, nombre, tipo: texto(f, iTipo), padre: texto(f, iPadre), esGrupo, activa,
      clase: iClase >= 0 ? (texto(f, iClase).toUpperCase().slice(0, 10) || null) : null,
    });
  }
  return { filas, ilegibles, hayPadre: iPadre >= 0 };
}

// ───────────────────────────── Planificación de la importación ─────────────────────────────

export interface CuentaExistente {
  id: number;
  codigo: string;
  nombre: string;
  tipo: string;
  padreId: number | null;
  esGrupo: boolean;
  activa: boolean;
  clase: string | null;
}

export interface Diferencia { campo: string; antes: string; despues: string }

export interface AltaPlan { fila: number; codigo: string; nombre: string; tipo: string; padre: string | null; esGrupo: boolean; activa: boolean; clase: string | null }
export interface CambioPlan { fila: number; id: number; codigo: string; nombre: string; diferencias: Diferencia[]; nuevo: { nombre: string; tipo: string; padre: string | null; esGrupo: boolean; activa: boolean; clase: string | null } }
export interface ErrorPlan { fila: number; codigo: string; mensaje: string }

export interface PlanImportacion {
  /** Altas en el orden de creación (el padre siempre antes que sus hijas). */
  altas: AltaPlan[];
  cambios: CambioPlan[];
  sinCambios: number;
  errores: ErrorPlan[];
  filas: number;
}

const si = (b: boolean) => (b ? 'Sí' : 'No');

/**
 * Cruza las filas de la hoja con lo que ya hay y dice qué se daría de alta, qué cambiaría y qué trae errores. NUNCA borra:
 * lo que no aparece en la hoja queda igual. Una fila con error se deja fuera y no frena a las demás.
 * Reglas: código único; la cuenta padre existe (en la hoja o ya cargada) y es de grupo; el tipo es el de su padre; una cuenta
 * con cuentas dentro no cambia de tipo ni deja de ser de grupo; no se desactiva un grupo con cuentas activas dentro;
 * no se mueve una cuenta dentro de sí misma.
 */
export function planificarImportacion(existentes: CuentaExistente[], filasIn: FilaPlan[], opciones: { hayPadre: boolean; ilegibles?: ErrorPlan[] } = { hayPadre: true }): PlanImportacion {
  const errores: ErrorPlan[] = [...(opciones.ilegibles ?? [])];
  const porCodigo = new Map(existentes.map((c) => [c.codigo, c]));
  const porId = new Map(existentes.map((c) => [c.id, c]));
  const hijasExistentes = new Map<number, CuentaExistente[]>();
  for (const c of existentes) if (c.padreId) hijasExistentes.set(c.padreId, [...(hijasExistentes.get(c.padreId) ?? []), c]);

  // 1. Filas válidas por sí solas (sin mirar al padre todavía).
  const vistas = new Map<string, number>();
  const candidatas: FilaPlan[] = [];
  for (const f of filasIn) {
    const falla = (mensaje: string) => errores.push({ fila: f.fila, codigo: f.codigo, mensaje });
    const pc = problemaCodigo(f.codigo);
    if (pc) { falla(pc); continue; }
    if (f.codigoNumerico) { falla(`El código se leyó como número («${f.codigo}»). Pon la columna «Código» en formato de texto para no perder los ceros finales.`); continue; }
    if (vistas.has(f.codigo)) { falla(`El código está repetido en la hoja (también en la fila ${vistas.get(f.codigo)}).`); continue; }
    vistas.set(f.codigo, f.fila);
    if (!f.nombre) { falla('Falta el nombre.'); continue; }
    if (f.nombre.length > MAX_NOMBRE) { falla(`El nombre es muy largo (máximo ${MAX_NOMBRE} caracteres).`); continue; }
    if (f.tipo && !tipoDeTexto(f.tipo)) { falla(`El tipo «${f.tipo}» no es válido. Usa Activo, Pasivo, Patrimonio, Ingresos, Costos y gastos o Cuentas de orden.`); continue; }
    candidatas.push(f);
  }
  const codigosHoja = new Set(candidatas.map((f) => f.codigo));
  const filaPorCodigo = new Map(candidatas.map((f) => [f.codigo, f]));
  const padreDeFila = (f: FilaPlan): string | null => {
    if (f.padre) return f.padre;
    return padreDeducido(f.codigo, (c) => codigosHoja.has(c) || porCodigo.has(c));
  };
  // Quién tiene hijas en la hoja (para decidir si una cuenta NUEVA es de grupo y para no desactivar un grupo con hijas activas).
  const conHijasEnHoja = new Set<string>();
  const hijasActivasEnHoja = new Set<string>();
  for (const f of candidatas) {
    const p = padreDeFila(f);
    if (p) { conHijasEnHoja.add(p); if (f.activa !== false) hijasActivasEnHoja.add(p); }
  }

  // 2. Aceptación en orden: una fila entra cuando su padre ya existe o ya fue aceptado.
  type Aceptada = { codigo: string; tipo: string; esGrupo: boolean; activa: boolean; nivel: number; padre: string | null };
  const aceptadas = new Map<string, Aceptada>();
  const estadoDe = (codigo: string): Aceptada | null => {
    const a = aceptadas.get(codigo);
    if (a) return a;
    const e = porCodigo.get(codigo);
    if (!e) return null;
    return { codigo: e.codigo, tipo: e.tipo, esGrupo: e.esGrupo, activa: e.activa, nivel: 0, padre: e.padreId ? porId.get(e.padreId)?.codigo ?? null : null };
  };
  const altas: AltaPlan[] = [];
  const cambios: CambioPlan[] = [];
  let sinCambios = 0;
  let pendientes = [...candidatas].sort((a, b) => compararCodigos(a.codigo, b.codigo));
  for (let vuelta = 0; vuelta < 60 && pendientes.length; vuelta++) {
    const siguientes: FilaPlan[] = [];
    let avance = false;
    for (const f of pendientes) {
      const falla = (mensaje: string) => { errores.push({ fila: f.fila, codigo: f.codigo, mensaje }); avance = true; };
      const existente = porCodigo.get(f.codigo) ?? null;
      const codPadre = padreDeFila(f);
      let padre: Aceptada | null = null;
      if (!codPadre && !f.padre && f.codigo.includes('.')) {
        falla(`No se encontró su cuenta padre: por el código debería estar dentro de «${f.codigo.slice(0, f.codigo.lastIndexOf('.'))}». Agrega esa cuenta a la hoja o escribe el padre.`);
        continue;
      }
      if (codPadre) {
        if (codPadre === f.codigo) { falla('Una cuenta no puede ser su propio padre.'); continue; }
        padre = estadoDe(codPadre);
        if (!padre) {
          if (codigosHoja.has(codPadre)) { siguientes.push(f); continue; } // su padre aún no se procesa o tendrá error
          falla(`La cuenta padre «${codPadre}» no existe.`);
          continue;
        }
        if (!padre.esGrupo) { falla(`La cuenta padre «${codPadre}» es de movimiento: solo un grupo puede tener cuentas dentro.`); continue; }
        // No colgarla de su propia descendencia.
        if (existente) {
          let c: Aceptada | null = padre;
          let ciclo = false;
          for (let i = 0; c && i < 80; i++) { if (c.codigo === f.codigo) { ciclo = true; break; } c = c.padre ? estadoDe(c.padre) : null; }
          if (ciclo) { falla('No se puede mover una cuenta dentro de sus propias cuentas.'); continue; }
        }
      }
      const tipoHoja = f.tipo ? tipoDeTexto(f.tipo)! : null;
      const tipo = tipoHoja ?? padre?.tipo ?? existente?.tipo ?? null;
      if (!tipo) { falla('Falta el tipo (Activo, Pasivo, Patrimonio, Ingresos, Costos y gastos o Cuentas de orden).'); continue; }
      if (padre && padre.tipo !== tipo) { falla(`Su tipo (${TIPOS_CUENTA[tipo]}) no coincide con el de su cuenta padre (${TIPOS_CUENTA[padre.tipo]}).`); continue; }
      const esGrupo = f.esGrupo ?? existente?.esGrupo ?? conHijasEnHoja.has(f.codigo);
      const activa = f.activa ?? existente?.activa ?? true;
      if (!esGrupo && conHijasEnHoja.has(f.codigo)) { falla('Es de movimiento pero la hoja le pone cuentas dentro. Márcala como grupo.'); continue; }
      if (activa && padre && !padre.activa) { falla(`Su cuenta padre «${codPadre}» está desactivada.`); continue; }
      if (!activa && hijasActivasEnHoja.has(f.codigo)) { falla('No se puede desactivar: la hoja le deja cuentas activas dentro.'); continue; }
      if (existente) {
        const hijas = hijasExistentes.get(existente.id) ?? [];
        if (tipo !== existente.tipo && hijas.some((h) => { const fh = filaPorCodigo.get(h.codigo); return !fh || (!!fh.tipo && tipoDeTexto(fh.tipo) !== tipo); })) {
          falla('Tiene cuentas dentro que no cambian de tipo con ella: no se le puede cambiar el tipo.'); continue;
        }
        if (existente.esGrupo && !esGrupo && hijas.length) { falla('Tiene cuentas dentro: no puede pasar a ser de movimiento.'); continue; }
        if (existente.activa && !activa && hijas.some((h) => h.activa && filaPorCodigo.get(h.codigo)?.activa !== false)) {
          falla('No se puede desactivar: tiene cuentas activas dentro.'); continue;
        }
        const clase = f.clase ?? existente.clase;
        const padreExistente = existente.padreId ? porId.get(existente.padreId)?.codigo ?? null : null;
        const padreNuevo = codPadre ?? null;
        const dif: Diferencia[] = [];
        if (f.nombre !== existente.nombre) dif.push({ campo: 'Nombre', antes: existente.nombre, despues: f.nombre });
        if (tipo !== existente.tipo) dif.push({ campo: 'Tipo', antes: TIPOS_CUENTA[existente.tipo] ?? existente.tipo, despues: TIPOS_CUENTA[tipo] });
        if (padreNuevo !== padreExistente) dif.push({ campo: 'Cuenta padre', antes: padreExistente ?? 'Ninguna', despues: padreNuevo ?? 'Ninguna' });
        if (esGrupo !== existente.esGrupo) dif.push({ campo: 'Es grupo', antes: si(existente.esGrupo), despues: si(esGrupo) });
        if (activa !== existente.activa) dif.push({ campo: 'Activa', antes: si(existente.activa), despues: si(activa) });
        if ((clase ?? null) !== (existente.clase ?? null)) dif.push({ campo: 'Clase', antes: existente.clase ?? '—', despues: clase ?? '—' });
        aceptadas.set(f.codigo, { codigo: f.codigo, tipo, esGrupo, activa, nivel: 0, padre: padreNuevo });
        if (dif.length) cambios.push({ fila: f.fila, id: existente.id, codigo: f.codigo, nombre: existente.nombre, diferencias: dif, nuevo: { nombre: f.nombre, tipo, padre: padreNuevo, esGrupo, activa, clase: clase ?? null } });
        else sinCambios++;
      } else {
        aceptadas.set(f.codigo, { codigo: f.codigo, tipo, esGrupo, activa, nivel: 0, padre: codPadre ?? null });
        altas.push({ fila: f.fila, codigo: f.codigo, nombre: f.nombre, tipo, padre: codPadre ?? null, esGrupo, activa, clase: f.clase });
      }
      avance = true;
    }
    pendientes = siguientes;
    if (!avance) break;
  }
  // Lo que quedó sin ubicar cuelga de una fila con error (o de un ciclo dentro de la hoja).
  for (const f of pendientes) {
    errores.push({ fila: f.fila, codigo: f.codigo, mensaje: `No se pudo ubicar: su cuenta padre «${padreDeFila(f)}» trae un error o forma un ciclo.` });
  }
  errores.sort((a, b) => a.fila - b.fila);
  return { altas, cambios, sinCambios, errores, filas: filasIn.length + (opciones.ilegibles?.length ?? 0) };
}

// ───────────────────────────── Sugerencias por categoría de gasto ─────────────────────────────

/** Palabras que identifican la cuenta «obvia» de cada categoría de gasto; se prueban en orden y gana la primera con coincidencia. */
export const PALABRAS_CATEGORIA: Record<string, string[]> = {
  ARRIENDO: ['ARRENDAMIENTO DE OFICINA', 'ARRIENDO', 'ARRENDAMIENTO'],
  SERVICIOS_BASICOS: ['ENERGIA ELECTRICA', 'AGUA POTABLE', 'SERVICIOS BASICOS'],
  COMUNICACIONES: ['SERVICIO DE INTERNET', 'SERVICIO DE TELEFONO', 'TELEFON', 'INTERNET'],
  COMBUSTIBLE: ['COMBUSTIBLES EN G. ADMIN', 'COMBUSTIBLE', 'PEAJES'],
  VEHICULOS: ['MANTENIMIENTO Y REPARACIONES EN VEHICULOS', 'MANTENIMIENTO Y REPARACIONES VEHICULOS', 'VEHICULOS'],
  UNIFORMES_EQUIPOS: ['UNIFORMES'],
  ARMAMENTO: ['MUNICION', 'ARMAMENTO'],
  SUMINISTROS: ['UTILES Y SUMINISTROS DE OFICINA', 'SUMINISTROS DE OFICINA'],
  HONORARIOS: ['HONORARIOS PROFESIONALES', 'HONORARIOS'],
  SEGUROS: ['SEGUROS Y REASEGUROS', 'SEGUROS'],
  IMPUESTOS_TASAS: ['PERMISOS, TRAMITES', 'IMPUESTOS, CONTRIBUCIONES', 'IMPUESTOS'],
  ALIMENTACION_VIATICOS: ['GASTO ALIMENTACION', 'ALIMENTACION EN VIAJES', 'VIATICOS'],
  PASAJES: ['TRANSPORTE PARA VIAJES ADMINISTRATIVOS', 'TRANSPORTE PARA VIAJES', 'PASAJES'],
  PUBLICIDAD: ['PROMOCION Y PUBLICIDAD', 'PUBLICIDAD Y PROPAGANDA', 'PUBLICIDAD'],
  OTROS: ['OTROS GASTOS ADMINISTRATIVOS', 'OTROS GASTOS'],
};

export interface CuentaSugerible { id: number; codigo: string; nombre: string; tipo: string; esGrupo: boolean; activa: boolean; padreId?: number | null }

/**
 * Cuenta de movimiento de costos y gastos más parecida a la categoría, o null. Si hay varias con el mismo nombre
 * (matriz, sucursal, ventas…) gana la que cuelga de un grupo «administrativo» y, después, la de menor código.
 * Es solo una sugerencia: la persona la confirma.
 */
export function sugerirCuenta(categoria: string, cuentas: CuentaSugerible[]): CuentaSugerible | null {
  const porId = new Map(cuentas.map((c) => [c.id, c]));
  const admin = (c: CuentaSugerible): boolean => {
    let p = c.padreId ? porId.get(c.padreId) : undefined;
    // El grupo de primer nivel no cuenta («Gastos de ventas y administrativos» cubre a todas).
    for (let i = 0; p && p.padreId && i < 20; i++) { if (normalizar(p.nombre).includes('ADMINISTRATIV')) return true; p = porId.get(p.padreId); }
    return false;
  };
  const candidatas = cuentas
    .filter((c) => c.activa && !c.esGrupo && c.tipo === 'COSTOS_GASTOS')
    .sort((a, b) => Number(admin(b)) - Number(admin(a)) || compararCodigos(a.codigo, b.codigo));
  for (const palabra of PALABRAS_CATEGORIA[categoria] ?? []) {
    const hit = candidatas.find((c) => normalizar(c.nombre).includes(palabra));
    if (hit) return hit;
  }
  return null;
}
