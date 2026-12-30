import ExcelJS from 'exceljs';
import { diaEcuador } from '../../common/utils/viaje-fechas.util';
import { avisoDePersona, avisoDelPeriodo } from './nomina-aviso.util';

/** Qué contenido se exporta; el PDF y el Excel de cada uno traen las MISMAS columnas, en el mismo orden. */
export type DocumentoNomina = 'resumen' | 'persona' | 'detalle' | 'cronologica';

const dia = (d: unknown): string => {
  if (!d) return '';
  const [y, m, dd] = diaEcuador(new Date(d as string)).split('-');
  return `${dd}/${m}/${y}`;
};
const diaTexto = (iso: string): string => iso.split('-').reverse().join('/');

const negrita = { bold: true };
const encabezado = (ws: ExcelJS.Worksheet) => {
  ws.getRow(1).font = negrita;
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
};
const NARANJA = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFE4B5' } };
/** K1: la celda de un viaje sin tarifa dice «SIN TARIFA» (como el PDF) en vez de 0,00; el total no cambia (cuenta $0). */
const SIN_TARIFA = 'SIN TARIFA';
/** M5: marca la celda de un monto que salió $0 por falta de tarifa. */
const marcarSinTarifa = (cell: ExcelJS.Cell) => {
  cell.fill = NARANJA;
  cell.alignment = { horizontal: 'right' };
  cell.note = 'Sin tarifa definida: este viaje salió con $0.00';
};
/**
 * Textos de arriba de cada hoja, ocupando todo el ancho: el aviso de viajes sin tarifa (M5, en rojo) y las empresas que
 * abarca el documento. El encabezado de la tabla baja debajo de ellos.
 */
function ponerTextos(ws: ExcelJS.Worksheet, aviso: string | null, empresas: string | null) {
  const cols = Math.max(ws.columnCount, 2);
  const lineas: { texto: string; rojo: boolean }[] = [];
  if (aviso) lineas.push({ texto: aviso, rojo: true });
  if (empresas) lineas.push({ texto: empresas, rojo: false });
  if (!lineas.length) return;
  ws.spliceRows(1, 0, ...lineas.map((l) => [l.texto]));
  lineas.forEach((l, i) => {
    ws.mergeCells(i + 1, 1, i + 1, cols);
    const fila = ws.getRow(i + 1);
    if (l.rojo) {
      fila.height = 34;
      fila.font = { bold: true, color: { argb: 'FFB91C1C' } };
      fila.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      fila.alignment = { wrapText: true, vertical: 'middle' };
    } else {
      fila.font = { bold: true, color: { argb: 'FF1E3A5F' } };
    }
  });
  ws.views = [{ state: 'frozen', ySplit: lineas.length + 1 }];
}
const suma = (xs: any[], f: (e: any) => number) => xs.reduce((s, e) => s + (f(e) ?? 0), 0);

/** «Resumen» / matriz de todo el personal: una fila por persona. Mismas columnas que el PDF. */
function hojaResumen(wb: ExcelJS.Workbook, empleados: any[]) {
  const ws = wb.addWorksheet('Resumen');
  ws.columns = [
    { header: 'Persona', key: 'nombre', width: 32 },
    { header: 'Cédula', key: 'cedula', width: 14 },
    { header: 'Viajes', key: 'viajes', width: 9 },
    { header: 'Hacienda (USD)', key: 'hac', width: 15 },
    { header: 'Contenedores (USD)', key: 'pue', width: 13 },
    { header: 'VIP (USD)', key: 'vip', width: 11 },
    { header: 'Subtotal viajes (USD)', key: 'sub', width: 20 },
    { header: 'Ajustes (USD)', key: 'aj', width: 14 },
    { header: 'Total neto (USD)', key: 'total', width: 17 },
  ];
  encabezado(ws);
  for (const e of empleados) {
    ws.addRow({
      nombre: e.nombre,
      cedula: e.cedula,
      viajes: e.total_viajes,
      hac: e.subtotales?.HACIENDA ?? 0,
      pue: e.subtotales?.PUERTO ?? 0,
      vip: e.subtotales?.VIP ?? 0,
      sub: e.subtotal_viajes_usd ?? 0,
      aj: e.ajustes_usd ?? 0,
      total: e.total_usd ?? 0,
    });
  }
  ws.addRow({
    nombre: 'TOTAL',
    viajes: suma(empleados, (e) => e.total_viajes),
    hac: suma(empleados, (e) => e.subtotales?.HACIENDA),
    pue: suma(empleados, (e) => e.subtotales?.PUERTO),
    vip: suma(empleados, (e) => e.subtotales?.VIP),
    sub: suma(empleados, (e) => e.subtotal_viajes_usd),
    aj: suma(empleados, (e) => e.ajustes_usd),
    total: suma(empleados, (e) => e.total_usd),
  }).font = negrita;
  for (const k of ['hac', 'pue', 'vip', 'sub', 'aj', 'total']) ws.getColumn(k).numFmt = '#,##0.00';
}

/** «Detalle»: una fila por persona y viaje. Mismas columnas que el PDF «Detalle de viajes». */
function hojaDetalle(wb: ExcelJS.Workbook, empleados: any[], varias: boolean) {
  const ws = wb.addWorksheet('Detalle');
  ws.columns = [
    { header: 'Persona', key: 'nombre', width: 32 },
    { header: 'Cédula', key: 'cedula', width: 14 },
    { header: 'Fecha', key: 'fecha', width: 12 },
    { header: 'Guía', key: 'guia', width: 14 },
    { header: 'Rol', key: 'rol', width: 12 },
    { header: 'Tipo', key: 'tipo', width: 11 },
    { header: 'Cliente', key: 'cliente', width: 26 },
    { header: 'Placa', key: 'placa', width: 11 },
    ...(varias ? [{ header: 'Empresa', key: 'empresa', width: 16 }] : []),
    { header: 'Monto (USD)', key: 'monto', width: 13 },
  ];
  encabezado(ws);
  let total = 0;
  for (const e of empleados) {
    for (const v of e.detalle ?? []) {
      total += v.monto ?? 0;
      const fila = ws.addRow({
        nombre: e.nombre,
        cedula: e.cedula,
        fecha: dia(v.fecha_hora_salida ?? v.fecha_registro),
        guia: v.numero_guia,
        rol: v.rol,
        tipo: v.tipo_custodia,
        cliente: v.cliente,
        placa: v.placa,
        empresa: v.empresa || 'Por asignar',
        monto: v.sin_tarifa ? SIN_TARIFA : (v.monto ?? 0),
      });
      if (v.sin_tarifa) marcarSinTarifa(fila.getCell('monto'));
    }
    // Extras y descuentos de la persona (2026-12-29): así el total es el neto a pagar, igual que el resumen.
    for (const a of e.ajustes ?? []) {
      const monto = a.tipo === 'DESCUENTO' ? -a.monto : a.monto;
      total += monto;
      ws.addRow({
        nombre: e.nombre,
        cedula: e.cedula,
        fecha: diaTexto(a.fecha),
        guia: a.numeroGuia ?? '',
        rol: a.tipo === 'DESCUENTO' ? 'Descuento' : 'Extra',
        tipo: '',
        cliente: a.concepto,
        placa: '',
        empresa: a.emisorNombre ?? '',
        monto,
      });
    }
  }
  ws.addRow({ nombre: 'TOTAL NETO', monto: total }).font = negrita;
  ws.getColumn('monto').numFmt = '#,##0.00';
}

/** «Ajustes»: extras y descuentos del período (con signo, el descuento resta). */
function hojaAjustes(wb: ExcelJS.Workbook, empleados: any[], varias: boolean) {
  const ws = wb.addWorksheet('Ajustes');
  ws.columns = [
    { header: 'Persona', key: 'nombre', width: 32 },
    { header: 'Cédula', key: 'cedula', width: 14 },
    { header: 'Fecha', key: 'fecha', width: 12 },
    { header: 'Tipo', key: 'tipo', width: 12 },
    { header: 'Monto (USD)', key: 'monto', width: 13 },
    { header: 'Motivo', key: 'motivo', width: 40 },
    { header: 'Viaje', key: 'viaje', width: 14 },
    ...(varias ? [{ header: 'Empresa', key: 'empresa', width: 16 }] : []),
  ];
  encabezado(ws);
  for (const e of empleados) {
    for (const a of e.ajustes ?? []) {
      ws.addRow({
        nombre: e.nombre,
        cedula: e.cedula,
        fecha: diaTexto(a.fecha),
        tipo: a.tipo === 'DESCUENTO' ? 'Descuento' : 'Extra',
        monto: a.tipo === 'DESCUENTO' ? -a.monto : a.monto,
        motivo: a.concepto,
        viaje: a.numeroGuia ?? '',
        empresa: a.emisorNombre ?? '',
      });
    }
  }
  ws.getColumn('monto').numFmt = '#,##0.00';
}

/** «Rol de pago» de UNA persona: sus viajes, luego subtotal, cada extra o descuento y el total neto. Igual que el PDF. */
function hojaRol(wb: ExcelJS.Workbook, emp: any, varias: boolean) {
  const ws = wb.addWorksheet('Rol de pago');
  ws.columns = [
    { header: 'Fecha', key: 'fecha', width: 12 },
    { header: 'Guía', key: 'guia', width: 14 },
    { header: 'Rol', key: 'rol', width: 12 },
    { header: 'Tipo', key: 'tipo', width: 11 },
    { header: 'Cliente', key: 'cliente', width: 28 },
    { header: 'Placa', key: 'placa', width: 11 },
    ...(varias ? [{ header: 'Empresa', key: 'empresa', width: 16 }] : []),
    { header: 'Monto (USD)', key: 'monto', width: 14 },
  ];
  encabezado(ws);
  for (const v of emp.detalle ?? []) {
    const fila = ws.addRow({
      fecha: dia(v.fecha_hora_salida ?? v.fecha_registro),
      guia: v.numero_guia,
      rol: v.rol,
      tipo: v.tipo_custodia,
      cliente: v.cliente,
      placa: v.placa,
      empresa: v.empresa || 'Por asignar',
      monto: v.sin_tarifa ? SIN_TARIFA : (v.monto ?? 0),
    });
    if (v.sin_tarifa) marcarSinTarifa(fila.getCell('monto'));
  }
  ws.addRow({});
  ws.addRow({ cliente: 'Subtotal de viajes', monto: emp.subtotal_viajes_usd ?? emp.total_usd ?? 0 }).font = negrita;
  for (const a of emp.ajustes ?? []) {
    ws.addRow({
      fecha: diaTexto(a.fecha),
      guia: a.numeroGuia ?? '',
      rol: a.tipo === 'DESCUENTO' ? 'Descuento' : 'Extra',
      cliente: a.concepto,
      empresa: a.emisorNombre ?? '',
      monto: a.tipo === 'DESCUENTO' ? -a.monto : a.monto,
    });
  }
  ws.addRow({ cliente: 'TOTAL NETO A PAGAR', monto: emp.total_usd ?? 0 }).font = negrita;
  ws.getColumn('monto').numFmt = '#,##0.00';
}

/**
 * «Matriz»: una fila por viaje y una columna por persona con lo que cobra en ese viaje (tarifa + su extra o descuento
 * de ese viaje; la nota de la celda lo desglosa). Los ajustes que no son de un viaje van en la fila «Extras y
 * descuentos» antes del total, así el total de cada persona es su neto (igual que el PDF y el resumen).
 */
function hojaMatriz(wb: ExcelJS.Workbook, matriz: any) {
  const ws = wb.addWorksheet('Matriz');
  const personas: string[] = matriz?.columnas_trabajadores ?? [];
  ws.columns = [
    { header: 'Fecha', key: 'fecha', width: 12 },
    { header: 'Guía', key: 'guia', width: 14 },
    ...personas.map((p, i) => ({ header: p, key: `p${i}`, width: 16 })),
    { header: 'Total', key: 'total', width: 13 },
  ];
  encabezado(ws);
  const totalDe = (c: any) => Number(c?.total ?? c?.monto ?? 0);
  for (const f of matriz?.filas ?? []) {
    const fila: Record<string, unknown> = { fecha: f.fecha, guia: f.numero_guia };
    let totalFila = 0;
    personas.forEach((p, i) => {
      const c = f.celdas?.[p];
      if (!c) return;
      totalFila += totalDe(c);
      fila[`p${i}`] = c.sin_tarifa && !c.ajuste ? SIN_TARIFA : totalDe(c);
    });
    fila.total = totalFila;
    const r = ws.addRow(fila);
    personas.forEach((p, i) => {
      const c = f.celdas?.[p];
      if (c?.sin_tarifa) marcarSinTarifa(r.getCell(`p${i}`));
      if (c?.ajuste) {
        const partes = (c.ajustes_detalle ?? []).map((a: any) => `${a.tipo === 'DESCUENTO' ? 'Descuento' : 'Extra'} ${a.tipo === 'DESCUENTO' ? '-' : '+'}${Number(a.monto).toFixed(2)}: ${a.concepto}`);
        r.getCell(`p${i}`).note = [`Tarifa ${Number(c.monto ?? 0).toFixed(2)}`, ...partes].join('\n');
      }
    });
  }
  const sueltos: Record<string, number> = matriz?.ajustes_sueltos ?? {};
  if (Object.values(sueltos).some((v) => v)) {
    const fila: Record<string, unknown> = { fecha: 'Extras y descuentos' };
    let t = 0;
    personas.forEach((p, i) => { if (sueltos[p]) { fila[`p${i}`] = sueltos[p]; t += sueltos[p]; } });
    fila.total = t;
    ws.addRow(fila).font = { italic: true };
  }
  const total: Record<string, unknown> = { fecha: 'TOTAL', total: matriz?.gran_total ?? 0 };
  personas.forEach((p, i) => { total[`p${i}`] = matriz?.totales_por_trabajador?.[p] ?? 0; });
  ws.addRow(total).font = negrita;
  personas.forEach((_, i) => { ws.getColumn(`p${i}`).numFmt = '#,##0.00'; });
  ws.getColumn('total').numFmt = '#,##0.00';
}

/**
 * Nómina de un período en Excel (2026-11-16). La PRIMERA hoja es siempre lo que se pidió y trae las mismas columnas y el
 * mismo orden que el PDF de ese contenido; después van, como hojas extra, las otras vistas (detalle, ajustes) para
 * filtrar y sumar. Contenidos: `resumen` (una fila por persona), `persona` (rol de pago de una cédula), `detalle`
 * (una fila por persona y viaje) y `cronologica` (viaje por viaje, una columna por persona).
 */
export async function generarExcelNomina(
  nomina: any,
  opciones: { documento?: DocumentoNomina; clave?: string } | string = {},
): Promise<Buffer> {
  const op = typeof opciones === 'string' ? { clave: opciones } : opciones;
  const documento: DocumentoNomina = op.clave ? 'persona' : (op.documento ?? 'resumen');
  const todos: any[] = nomina.empleados_detalle ?? [];
  const empleados = op.clave ? todos.filter((e) => e.clave === op.clave) : todos;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'GEMESEG';
  // Con más de una empresa marcada, cada pago y cada ajuste lleva su empresa (columna igual a la del PDF).
  const varias = !!nomina.empresas?.varias;

  if (documento === 'persona') {
    if (empleados[0]) hojaRol(wb, empleados[0], varias);
    hojaAjustes(wb, empleados, varias);
  } else if (documento === 'detalle') {
    hojaDetalle(wb, empleados, varias);
    hojaResumen(wb, empleados);
    hojaAjustes(wb, empleados, varias);
  } else if (documento === 'cronologica') {
    hojaMatriz(wb, nomina.matriz);
    hojaResumen(wb, empleados);
  } else {
    hojaResumen(wb, empleados);
    hojaDetalle(wb, empleados, varias);
    hojaAjustes(wb, empleados, varias);
  }

  // M5: con viajes sin tarifa, las hojas con importes llevan el aviso arriba (la de ajustes no lleva tarifas).
  // Todas las hojas dicen qué empresas abarcan («Todas las empresas» / «Empresas: Megamont, Adasmeg»).
  const aviso = documento === 'persona' ? avisoDePersona(empleados[0]) : avisoDelPeriodo(nomina);
  const empresas: string | null = nomina.empresas?.texto ?? null;
  wb.eachSheet((ws) => ponerTextos(ws, ws.name !== 'Ajustes' ? aviso : null, empresas));

  return Buffer.from(await wb.xlsx.writeBuffer());
}
