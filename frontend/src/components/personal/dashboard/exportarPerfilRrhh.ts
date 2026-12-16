import type { PerfilRrhh } from '../../../services/padron.service';
import { mesesLegibles } from '../padron/fechas';
import { ETIQUETA_ESTADO, estadoCoincide, pctDe, TARJETAS_MULTIPLES, type FilaLista } from './perfil';
import { dia, fechaHora, mesLegible } from './util';

/**
 * Excel de los reportes de RRHH (Fase 2, 2026-12-15). Se arma en el navegador con exceljs, que se carga solo al exportar.
 *  - `exportarPerfilRrhh`: hojas Resumen (filtros, cifras y cada tarjeta), Personas (la lista completa del filtro) y Altas y salidas
 *    (mes a mes y cada movimiento del año).
 *  - `exportarListaExcel`: la lista que se abre al pulsar una cifra.
 */

const COLOR_CABECERA = 'FF12375F';
type Celda = string | number | null;

async function nuevoLibro() {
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
  const titulo = (fila: ReturnType<Hoja['getRow']>) => { fila.font = { bold: true, size: 12, color: { argb: COLOR_CABECERA } }; };
  const anchos = (hoja: Hoja, filas: Celda[][], minimos: number[] = []) => {
    const n = Math.max(0, ...filas.map((f) => f.length));
    for (let c = 0; c < n; c++) {
      const largo = Math.max(minimos[c] ?? 10, ...filas.slice(0, 400).map((f) => String(f[c] ?? '').length + 2));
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
  const descargar = async (nombre: string) => {
    const buffer = await libro.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(url);
  };
  return { libro, cabecera, titulo, anchos, tabla, descargar };
}

const antig = (m: number | null) => (m === null ? '' : mesesLegibles(m));
const estadoTexto = (activo: boolean) => (activo ? 'En servicio' : 'Ya salió');

const ENCABEZADOS_PERSONA = ['Nombre', 'Cédula', 'Cargo', 'Área', 'Sexo', 'Edad (años)', 'Estado civil', 'Antigüedad', 'Fecha de ingreso', 'Fecha de salida', 'Motivo de salida', 'Provincia de trabajo', 'Lugar de residencia', 'Entidad', 'Puesto', 'Público o privado', 'Entrenamiento', 'Vence el entrenamiento', 'Periodos laborales', 'Estado'];
const filaPersona = (p: FilaLista | PerfilRrhh['personas'][number]): Celda[] => [
  p.nombre, p.cedula, p.cargo, p.area, p.sexo, p.edad, p.estadoCivil, antig(p.antiguedadMeses), p.fechaIngreso ? dia(p.fechaIngreso) : '',
  p.fechaSalida ? dia(p.fechaSalida) : '', p.motivoSalida, p.provincia, p.residencia, p.entidad, p.puesto, p.tipo, p.entrenamiento,
  p.entrenamientoVence ? dia(p.entrenamientoVence) : '', p.periodos, estadoTexto(p.activo),
];

/** La lista que se abre al pulsar una cifra (con la fecha y el motivo si es un movimiento). */
export async function exportarListaExcel(nombreArchivo: string, titulo: string, filas: FilaLista[], modo: 'perfil' | 'alta' | 'salida'): Promise<void> {
  const { libro, tabla, descargar } = await nuevoLibro();
  const hoja = libro.addWorksheet('Personas');
  const extra = modo === 'perfil' ? [] : modo === 'alta' ? ['Fecha del alta', '¿Reingreso?'] : ['Fecha de la salida', 'Motivo', '¿Cuenta para la rotación?'];
  const extraFila = (f: FilaLista): Celda[] => (modo === 'perfil' ? [] : modo === 'alta'
    ? [f.fechaEvento ? dia(f.fechaEvento) : '', f.reingresoEvento ? 'Sí' : 'No']
    : [f.fechaEvento ? dia(f.fechaEvento) : '', f.motivoEvento ?? '', f.cuentaEvento === null || f.cuentaEvento === undefined ? '' : f.cuentaEvento ? 'Sí' : 'No']);
  tabla(hoja, [...extra, ...ENCABEZADOS_PERSONA], filas.map((f) => [...extraFila(f), ...filaPersona(f)]));
  libro.title = titulo;
  await descargar(nombreArchivo);
}

export async function exportarPerfilRrhh(d: PerfilRrhh): Promise<void> {
  const { libro, cabecera, titulo, anchos, tabla, descargar } = await nuevoLibro();
  const estado = d.filtros.estado;
  const base = d.personas.filter((p) => estadoCoincide(p, estado));
  const r = d.resumen;

  // ───── Resumen ─────
  const resumen = libro.addWorksheet('Resumen');
  const filas: Celda[][] = [];
  const agregar = (...c: Celda[]) => { filas.push(c); resumen.addRow(c); };
  titulo(resumen.addRow(['Reportes de Recursos Humanos — perfil del personal']));
  filas.push(['Reportes de Recursos Humanos — perfil del personal']);
  agregar('Generado', fechaHora(d.generadoEn));
  agregar('Estado', ETIQUETA_ESTADO[estado]);
  agregar('Entidad', d.filtros.entidad ?? 'Todas');
  agregar('Provincia', d.filtros.provincia ?? 'Todas');
  resumen.addRow([]);
  cabecera(resumen.addRow(['Indicador', 'Valor']));
  agregar('Personas', r.personas);
  agregar('Edad promedio (años)', r.edadPromedio ?? 'Sin dato');
  agregar('Con fecha de nacimiento', r.conEdad);
  agregar('Antigüedad promedio', r.antiguedadPromedioMeses === null ? 'Sin dato' : mesesLegibles(Math.round(r.antiguedadPromedioMeses)));
  agregar('Mujeres', r.mujeres);
  agregar('Hombres', r.hombres);
  agregar('56 años o más', r.mayores56);
  agregar('18 a 25 años', r.jovenes18a25);
  agregar('Entrenamiento vencido', r.entrenamientoVencido);
  agregar('Entrenamiento por vencer', r.entrenamientoPorVencer);
  for (const t of d.tarjetas) {
    resumen.addRow([]);
    filas.push([]);
    cabecera(resumen.addRow([t.titulo, 'Personas', TARJETAS_MULTIPLES.has(t.clave) ? '' : '% del total']));
    for (const f of t.filas) agregar(f.etiqueta, f.cantidad, TARJETAS_MULTIPLES.has(t.clave) ? '' : pctDe(f.cantidad, t.total));
  }
  anchos(resumen, filas, [38, 14, 14]);

  // ───── Personas ─────
  tabla(libro.addWorksheet('Personas'), ENCABEZADOS_PERSONA, base.map(filaPersona));

  // ───── Altas y salidas ─────
  const m = d.movimientos;
  const hojaMov = libro.addWorksheet(`Altas y salidas ${m.anio}`);
  const motivos = m.motivos.map((x) => x.nombre);
  const mesAMes: Celda[][] = m.meses.map((x) => [mesLegible(x.mes), x.activosCierre, x.altas, x.reingresos, x.salidas, x.salidasQueCuentan, x.rotacionBruta === null ? '' : `${x.rotacionBruta}%`, x.rotacionNeta === null ? '' : `${x.rotacionNeta}%`, ...motivos.map((n) => x.porMotivo[n] ?? 0)]);
  tabla(hojaMov, ['Mes', 'Activos al cierre', 'Altas', 'De ellas, reingresos', 'Salidas', 'Salidas que cuentan', 'Rotación bruta', 'Rotación neta', ...motivos], mesAMes);
  hojaMov.addRow([]);
  titulo(hojaMov.addRow([`Año ${m.anio}: ${m.anual.altas} altas, ${m.anual.salidas} salidas (${m.anual.salidasQueCuentan} cuentan), rotación neta ${m.anual.rotacionNeta === null ? 'sin dato' : `${m.anual.rotacionNeta}%`}`]));
  hojaMov.addRow([]);
  const porId = new Map(d.personas.map((p) => [p.id, p]));
  const detalle: Celda[][] = m.eventos
    .slice().sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((e) => {
      const p = porId.get(e.personaId);
      return [dia(e.fecha), e.tipo === 'alta' ? (e.reingreso ? 'Alta (reingreso)' : 'Alta') : 'Salida', p?.nombre ?? '', p?.cedula ?? '', p?.cargo ?? '', p?.sexo ?? '', p?.provincia ?? '', p?.entidad ?? '', e.motivo, e.cuentaRotacion === null ? '' : e.cuentaRotacion ? 'Sí' : 'No'];
    });
  cabecera(hojaMov.addRow(['Fecha', 'Movimiento', 'Nombre', 'Cédula', 'Cargo', 'Sexo', 'Provincia de trabajo', 'Entidad', 'Motivo de salida', '¿Cuenta para la rotación?']));
  detalle.forEach((f) => hojaMov.addRow(f));
  anchos(hojaMov, [...mesAMes, ...detalle]);

  await descargar(`Reportes-RRHH-${d.hoy}.xlsx`);
}
