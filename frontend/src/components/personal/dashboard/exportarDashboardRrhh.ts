import type { DashboardRrhh, FilaMovimiento, FilaReparto } from '../../../services/padron.service';
import { dia, fechaHora, mesLegible } from './util';

/**
 * Exporta el Dashboard de RRHH a Excel (2026-12-09). Se arma en el navegador con exceljs, que se carga solo al
 * exportar (no pesa al abrir la pantalla). Hojas: Resumen, Ingresos, Salidas, Reparto y Documentación.
 */

const COLOR_CABECERA = 'FF12375F';

type Celda = string | number | null;

export async function exportarDashboardRrhh(d: DashboardRrhh): Promise<void> {
  const modulo = await import('exceljs');
  const ExcelJS = (modulo as unknown as { default?: typeof modulo }).default ?? modulo;
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Gemeseg';
  libro.created = new Date();

  type Hoja = ReturnType<typeof libro.addWorksheet>;
  const cabecera = (fila: ReturnType<Hoja['getRow']>) => {
    fila.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    fila.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_CABECERA } };
    fila.alignment = { vertical: 'middle', wrapText: true };
  };
  const titulo = (fila: ReturnType<Hoja['getRow']>) => {
    fila.font = { bold: true, size: 12, color: { argb: COLOR_CABECERA } };
  };
  /** Anchos según lo más largo de cada columna (con tope). */
  const anchos = (hoja: Hoja, filas: Celda[][], minimos: number[] = []) => {
    const n = Math.max(0, ...filas.map((f) => f.length));
    for (let c = 0; c < n; c++) {
      const largo = Math.max(minimos[c] ?? 10, ...filas.slice(0, 300).map((f) => String(f[c] ?? '').length + 2));
      hoja.getColumn(c + 1).width = Math.min(60, largo);
    }
  };
  const tabla = (hoja: Hoja, encabezados: string[], filas: Celda[][]) => {
    cabecera(hoja.addRow(encabezados));
    filas.forEach((f) => hoja.addRow(f));
    anchos(hoja, [encabezados, ...filas]);
    hoja.views = [{ state: 'frozen', ySplit: 1 }];
    if (filas.length > 0) hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: encabezados.length } };
  };

  // ───── Resumen ─────
  const r = d.resumen;
  const pc = (v: number | null) => (v === null ? 'Sin dato' : `${v}%`);
  const resumen = libro.addWorksheet('Resumen');
  const filasResumen: Celda[][] = [];
  const agregar = (...c: Celda[]) => { filasResumen.push(c); resumen.addRow(c); };
  titulo(resumen.addRow([`Dashboard de Recursos Humanos — ${mesLegible(d.mes)}`]));
  filasResumen.push([`Dashboard de Recursos Humanos — ${mesLegible(d.mes)}`]);
  agregar('Del', dia(d.desde), 'al', dia(d.hasta));
  agregar('Generado', fechaHora(d.generadoEn));
  resumen.addRow([]);
  cabecera(resumen.addRow(['Indicador', 'Valor']));
  agregar('Ingresos del mes', r.ingresos);
  agregar('Salidas del mes', r.salidas);
  agregar('Salidas que cuentan para la rotación', r.salidasQueCuentan);
  agregar('Balance neto (ingresos − salidas)', r.balance);
  agregar('Activos al inicio del mes', r.activosInicio);
  agregar('Activos al cierre del mes', r.activosCierre);
  agregar('Promedio de activos', r.promedioActivos);
  agregar('Rotación bruta (todas las salidas ÷ promedio de activos)', pc(r.rotacionBruta));
  agregar('Rotación neta (solo motivos que cuentan ÷ promedio de activos)', pc(r.rotacionNeta));
  resumen.addRow([]);
  cabecera(resumen.addRow(['Salidas por motivo', 'Cantidad', '¿Cuenta para la rotación?']));
  for (const m of d.salidasPorMotivo) {
    const f: Celda[] = [m.nombre, m.cantidad, m.cuentaRotacion ? 'Sí' : 'No'];
    filasResumen.push(f);
    resumen.addRow(f);
  }
  resumen.addRow([]);
  cabecera(resumen.addRow(['Datos por completar', 'Personas']));
  const pcm: [string, number][] = [
    ['Activos sin fecha de ingreso', d.porCompletar.sinFechaIngreso],
    ['Bajas sin fecha de salida', d.porCompletar.bajasSinFechaSalida],
    ['Salidas sin motivo', d.porCompletar.salidasSinMotivo],
    ['Activos sin cargo', d.porCompletar.sinCargo],
  ];
  pcm.forEach((f) => { filasResumen.push(f); resumen.addRow(f); });
  anchos(resumen, filasResumen, [48, 14, 24, 14]);
  resumen.getColumn(1).width = Math.max(Number(resumen.getColumn(1).width) || 0, 52);

  // ───── Ingresos y salidas ─────
  const filaMov = (f: FilaMovimiento): Celda[] => [
    f.nombre, f.cedula || '', f.cargo, f.area, f.provincia, f.proyecto,
    f.fechaIngreso ? dia(f.fechaIngreso) : '', f.fechaSalida ? dia(f.fechaSalida) : '',
    f.motivo || '', f.cuentaRotacion === null ? '' : f.cuentaRotacion ? 'Sí' : 'No',
  ];
  const encMov = ['Nombre', 'Cédula', 'Cargo', 'Área', 'Provincia', 'Proyecto o contrato', 'Fecha de ingreso', 'Fecha de salida', 'Motivo', '¿Cuenta para la rotación?'];
  const hojaIngresos = libro.addWorksheet('Ingresos');
  tabla(hojaIngresos, encMov, d.detalle.ingresos.map(filaMov));
  const hojaSalidas = libro.addWorksheet('Salidas');
  tabla(hojaSalidas, encMov, d.detalle.salidas.map(filaMov));
  // La cédula va como texto para no perder el cero inicial.
  hojaIngresos.getColumn(2).numFmt = '@';
  hojaSalidas.getColumn(2).numFmt = '@';

  // ───── Reparto ─────
  const reparto = libro.addWorksheet('Reparto');
  const filasReparto: Celda[][] = [];
  const bloque = (nombre: string, filas: FilaReparto[]) => {
    titulo(reparto.addRow([nombre]));
    cabecera(reparto.addRow(['Grupo', 'Activos', `Ingresos de ${mesLegible(d.mes)}`, `Salidas de ${mesLegible(d.mes)}`]));
    filasReparto.push([nombre], ['Grupo', 'Activos', 'Ingresos', 'Salidas']);
    for (const f of filas) {
      const c: Celda[] = [f.etiqueta, f.activos, f.ingresos, f.salidas];
      filasReparto.push(c);
      reparto.addRow(c);
    }
    reparto.addRow([]);
  };
  bloque('Por área', d.porArea);
  bloque('Por provincia', d.porProvincia);
  bloque('Por proyecto o contrato (un guardia con varios contratos cuenta en cada uno)', d.porProyecto);
  bloque('Por tipo de negocio', d.porTipoNegocio);
  bloque('Por cargo', d.porCargo);
  anchos(reparto, filasReparto.map((f) => (f.length === 1 ? [] : f)), [30, 12, 20, 20]);

  // ───── Documentación ─────
  const doc = d.documentacion;
  const hojaDoc = libro.addWorksheet('Documentación');
  const filasDoc: Celda[][] = [];
  const agregarDoc = (c: Celda[]) => { filasDoc.push(c); hojaDoc.addRow(c); };
  titulo(hojaDoc.addRow(['Documentación digital (carpetas de Drive)']));
  agregarDoc([doc.leida ? `Última lectura de Drive: ${fechaHora(doc.ultimaLectura)}` : 'Aún no se ha leído Drive']);
  agregarDoc(['Personas activas', doc.activos]);
  agregarDoc(['Con carpeta', doc.conCarpeta]);
  agregarDoc(['Sin carpeta', doc.sinCarpeta]);
  agregarDoc(['% con carpeta', doc.porcentajeConCarpeta === null ? 'Sin dato' : `${doc.porcentajeConCarpeta}%`]);
  hojaDoc.addRow([]);
  cabecera(hojaDoc.addRow(['Documento clave', 'Personas con carpeta que no lo tienen']));
  for (const f of doc.faltantesPorTipo) agregarDoc([f.etiqueta, f.faltan]);
  hojaDoc.addRow([]);
  cabecera(hojaDoc.addRow(['Sin carpeta']));
  for (const p of doc.personasSinCarpeta) agregarDoc([p.nombre]);
  hojaDoc.addRow([]);
  cabecera(hojaDoc.addRow(['Con documentos faltantes', 'Qué falta']));
  for (const p of doc.personasConFaltantes) agregarDoc([p.nombre, p.faltan.join(', ')]);
  anchos(hojaDoc, filasDoc.filter((f) => f.length > 1 || String(f[0]).length < 60), [40, 36]);

  const buffer = await libro.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `Dashboard-RRHH-${d.mes}.xlsx`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(url);
}
