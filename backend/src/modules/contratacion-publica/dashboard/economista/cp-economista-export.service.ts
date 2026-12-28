import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { etiquetaRegion } from './cp-region.util';
import { mesCorto, nombreMes } from './cp-economista.util';

/**
 * «Descargar informe» del Dashboard de Contratación Pública (v3, 2026-12-15), con las MISMAS cifras que la pantalla:
 *  - PDF de 4 páginas: portada, facturación, cartera y CUR, puestos/regiones/entidades. Fuera del PDF: el listado de órdenes, el
 *    detalle de datos por completar, Entregas, la Tabla dinámica, el inventario de armas y las líneas de evolución (van al Excel o
 *    se quedan en pantalla).
 *  - Excel con una hoja por tema (nombres de las pestañas) y una tabla por hoja, más la conciliación con el área y el listado.
 * Meses cerrados = lo facturado de verdad («sin dato» si no está cargado; con filtros (salvo «solo públicas»), el cálculo con las órdenes). El mes en curso
 * es una PROYECCIÓN con las órdenes: se rotula así y no se suma al acumulado del año (decisión de la dueña, 2026-12-16).
 */

const TINTA = '#100F31';
const GRIS = '#64748b';
const LINEA = '#e2e8f0';
const AZUL = '#2b6cb0', AMBAR = '#b7791f', ROJO = '#c53030', VERDE = '#2f855a';
const COLOR_REGION: Record<string, string> = { COSTA: '#2b6cb0', SIERRA: '#2f855a', AMAZONIA: '#805ad5', INSULAR: '#b83280', SIN_REGION: '#a0aec0' };
const usd = (n: number | null | undefined) => (n == null ? '' : `${Number(n) < 0 ? '-' : ''}$${Math.abs(Number(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const usdK = (n: number) => { const a = Math.abs(n); const s = a >= 1_000_000 ? `$${(a / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M` : a >= 10_000 ? `$${Math.round(a / 1000)}k` : a >= 1000 ? `$${(a / 1000).toFixed(1).replace('.0', '')}k` : `$${Math.round(a)}`; return n < 0 ? `-${s}` : s; };
const ESTADOS: Record<string, string> = { VIGENTE: 'Vigente', FINALIZADO: 'Finalizado', PROXIMO_A_INICIAR: 'Próximo a iniciar', POR_COMPLETAR: 'Por completar', BAJA: 'Baja por mutuo acuerdo' };
const ARMAMENTO: Record<string, string> = { LETAL: 'Con arma letal', FOGUEO: 'Con arma de fogueo', TRAUMATICO: 'Con arma traumática', SIN_ARMA: 'Sin arma', MOVIL: 'Arma móvil' };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesMin = (m: string) => MESES[+m.slice(5, 7) - 1];
const mesEje = (m: string, anio: string) => `${MESES[+m.slice(5, 7) - 1].slice(0, 3).replace(/^./, (c) => c.toUpperCase())}${m.slice(0, 4) !== anio ? ` ${m.slice(2, 4)}` : ''}`;
const dia = (s: string | null | undefined) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');
const diaMes = (s: string) => dia(s).slice(0, 5);
const plural = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
/** Nota corta de cómo se obtiene la proyección del mes en curso (la misma en pantalla). */
const NOTA_PROYECCION = 'calculada con las órdenes: valor mensual de cada una por los días con servicio del mes';
/** Meses detenidos en factura, CUR o pago: el mismo cálculo del Dashboard «CUR y cobros» (cobros.pendientes). */
const AREAS: Record<string, string> = { CONTABILIDAD: 'Contabilidad', CONTRATACION_PUBLICA: 'Contratación Pública' };
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesCobro = (m: string) => `${MESES_LARGOS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const diasCobro = (x: any) => (x.dias == null ? 'Sin fecha' : `${x.dias} (plazo ${x.plazo})`);
const ORIGEN_TXT: Record<string, string> = { real: 'Facturado', calculado: 'Calculado con las órdenes (con filtros)', sin_dato: 'Sin dato cargado' };

export type DatosExport = { informe: any; evolucion?: any; tablero?: any };

function describirFiltros(f: any): string {
  const tipo = f?.tipo ? (f.tipo === 'PUBLICA' ? 'solo entidades públicas' : 'solo entidades privadas') : 'públicas y privadas';
  return f?.region ? `${tipo} · región ${etiquetaRegion(f.region)}` : tipo;
}

@Injectable()
export class CPEconomistaExportService {
  /** Excel: una hoja por tema, con los nombres de las pestañas, y una tabla por hoja para poder filtrar. */
  async excel({ informe: inf, tablero: tb }: DatosExport): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Gemeseg';
    const MONEDA = '"$"#,##0.00';
    const k = inf.kpis;
    const corte = dia(inf.corte);
    const hoja = (nombre: string, cols: { t: string; w: number; usd?: boolean; pct?: boolean }[], filas: any[][], opts: { titulo?: string; total?: any[] } = {}) => {
      const ws = wb.addWorksheet(nombre.slice(0, 31));
      let fila0 = 1;
      if (opts.titulo) { ws.addRow([opts.titulo]).font = { bold: true, size: 12 }; ws.addRow([]); fila0 = 3; }
      const h = ws.addRow(cols.map((c) => c.t));
      h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF100F31' } };
      h.alignment = { vertical: 'middle', wrapText: true };
      filas.forEach((f) => ws.addRow(f));
      if (opts.total) ws.addRow(opts.total).font = { bold: true };
      cols.forEach((c, i) => { const col = ws.getColumn(i + 1); col.width = c.w; if (c.usd) col.numFmt = MONEDA; if (c.pct) col.numFmt = '0.0%'; });
      ws.views = [{ state: 'frozen', ySplit: fila0 }];
      if (filas.length) ws.autoFilter = { from: { row: fila0, column: 1 }, to: { row: fila0, column: cols.length } };
      return ws;
    };

    // 1. Resumen (la portada)
    const va = k.ventasAnio;
    hoja('Resumen', [{ t: 'Indicador', w: 52 }, { t: 'Valor', w: 22 }, { t: 'Detalle', w: 72 }], [
      [`${k.mes.estimado ? 'Proyección' : 'Facturación'} de ${mesMin(inf.mes)}`, k.mes.facturado ?? 'Sin dato', `${k.mes.estimado ? `${NOTA_PROYECCION} · ` : ''}${k.mes.variacionPct == null ? '' : `${k.mes.variacionPct}% frente al mes anterior`}`],
      [`Acumulado ${inf.mes.slice(0, 4)} (${va.desde ? mesMin(va.desde) : ''}–${va.hasta ? mesMin(va.hasta) : ''}, meses cerrados)`, va.total, `Promedio ${usd(va.promedio)} al mes · mejor mes ${va.pico?.mes ?? ''} ${usd(va.pico?.valor)}${va.estimado ? ` · proyección de ${mesMin(va.estimado.mes)} ${usd(va.estimado.valor)} (no sumada)` : ''}${va.sinDato?.length ? ` · sin dato: ${va.sinDato.map(mesMin).join(', ')}` : ''}`],
      [`Órdenes vigentes al ${corte}`, k.vigencia.vigentes.ordenes, `${k.vigencia.vigentes.puestos} puestos · ${usd(k.vigencia.vigentes.mensual)} al mes`],
      ['Órdenes por iniciar', k.vigencia.porIniciar.ordenes, `${k.vigencia.porIniciar.puestos} puestos · ${usd(k.vigencia.porIniciar.mensual)} al mes`],
      ['Órdenes vigentes que vencen en 30 días', k.vigencia.vencenEn30.ordenes, `${usd(k.vigencia.vencenEn30.mensual)} al mes`],
      ['Órdenes vigentes que vencen en 90 días', inf.vencimientos.en90.ordenes, `de ${inf.vencimientos.en90.de} vigentes · ${usd(inf.vencimientos.en90.mensual)} al mes`],
      ['Cobros detenidos: valor por cobrar', k.cobrosDetenidos.valor, `${k.cobrosDetenidos.casos} meses detenidos en factura, CUR o pago`],
      ['Contratos por completar (sin fechas reales)', inf.datosFaltantes.porCompletar, 'No cuentan en ningún mes hasta completarlos'],
    ], { titulo: `Informe mensual de Contratación Pública · ${inf.etiquetaMes} · ${describirFiltros(inf.filtros)} · corte al ${corte} · valores sin IVA` })
      .getRows(4, 8)?.forEach((r, i) => { if ([0, 1, 6].includes(i)) r.getCell(2).numFmt = MONEDA; });

    // 2. Facturación mes a mes
    hoja('Facturación', [{ t: 'Mes', w: 18 }, { t: 'Facturación', w: 18, usd: true }, { t: 'Origen', w: 40 }],
      inf.ventasMes.map((x: any) => [nombreMes(x.mes), x.valor, x.origen === 'estimado' ? `Proyección al ${corte}, ${NOTA_PROYECCION} (no se suma)` : ORIGEN_TXT[x.origen] ?? 'Cerrado']),
      { total: [`Acumulado (meses cerrados)`, va.total, `Promedio ${usd(va.promedio)}`] });

    // 3. Conciliación con el área
    hoja('Conciliación', [{ t: 'Mes', w: 18 }, { t: 'Calculado', w: 26, usd: true }, { t: 'Facturado registrado', w: 24, usd: true }, { t: 'Diferencia', w: 16, usd: true }],
      inf.serie.filter((p: any) => p.facturadoArea != null).map((p: any) => [nombreMes(p.mes), p.prorrateado, p.facturadoArea, Math.round((p.prorrateado - p.facturadoArea) * 100) / 100]),
      inf.conciliacion ? { total: ['Total', inf.conciliacion.plataforma, inf.conciliacion.area, inf.conciliacion.diferencia] } : {});

    // 4. Matriz anual
    hoja('Matriz anual', [{ t: 'Entidad', w: 52 }, { t: 'Región', w: 12 }, ...inf.matriz.meses.map((m: string) => ({ t: `${mesCorto(m)}${m >= new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 7) ? ' (proy.)' : ''}`, w: 12, usd: true })), { t: 'Total', w: 16, usd: true }],
      inf.matriz.filas.map((f: any) => [f.entidad, etiquetaRegion(f.region), ...inf.matriz.meses.map((m: string) => f.celdas[m]?.monto ?? null), f.total]));

    // 5. Órdenes del mes
    hoja('Órdenes del mes', [{ t: 'Región', w: 12 }, { t: 'Lugar', w: 16 }, { t: 'Entidad', w: 52 }, { t: 'Orden', w: 22 }, { t: 'Puestos', w: 9 }, { t: 'Servicio', w: 11 }, { t: 'Días del mes', w: 11 }, { t: 'Mes completo', w: 16, usd: true }, { t: '$ del mes', w: 16, usd: true }, { t: '% del mes', w: 10, pct: true }, { t: `Estado al ${corte}`, w: 18 }],
      inf.resumenMes.activos.map((x: any) => [etiquetaRegion(x.region), x.lugar, x.entidad, x.numero, x.puestos, x.horas ? `${x.horas} horas` : '', `${x.dias}/${x.diasMes}`, x.mensual, x.prorrateado, x.pct / 100, ESTADOS[x.estado] ?? x.estado]),
      { total: ['Total', '', '', '', null, '', '', inf.resumenMes.mensual, inf.resumenMes.prorrateado, 1, ''] });

    // 6. Cartera y órdenes
    hoja('Cartera y órdenes', [{ t: 'Vencen en', w: 18 }, { t: 'Órdenes', w: 10 }, { t: 'Puestos', w: 10 }, { t: 'Valor mensual', w: 18, usd: true }],
      inf.vencimientos.meses.map((m: any) => [nombreMes(m.mes), m.ordenes, m.puestos, m.mensual]),
      { titulo: `Al ${corte}: ${k.vigencia.vigentes.ordenes} vigentes (${k.vigencia.vigentes.puestos} puestos, ${usd(k.vigencia.vigentes.mensual)}/mes) · ${k.vigencia.porIniciar.ordenes} por iniciar · después de los 6 meses: ${inf.vencimientos.despues} órdenes` });
    hoja('Vencen en 90 días', [{ t: 'Entidad', w: 52 }, { t: 'Orden', w: 22 }, { t: 'Fin', w: 12 }, { t: 'Días', w: 8 }, { t: 'Puestos', w: 9 }, { t: 'Valor mensual', w: 16, usd: true }],
      inf.vencimientos.lista.map((x: any) => [x.entidad, x.numero, dia(x.fin), x.dias, x.puestos, x.mensual]));
    hoja('Órdenes mes a mes', [{ t: 'Mes', w: 18 }, { t: 'Vigentes al cierre', w: 16 }, { t: 'Puestos vigentes', w: 16 }, { t: 'Inician', w: 10 }, { t: 'Terminan', w: 10 }, { t: 'Entidades con servicio', w: 20 }],
      inf.serie.map((p: any, i: number) => [nombreMes(p.mes), inf.serieVigentes[i]?.ordenes, inf.serieVigentes[i]?.puestos, p.nuevos, p.finalizan, p.entidades]));


    // 8. CUR y cobros
    hoja('CUR y cobros', [{ t: 'Entidad', w: 52 }, { t: 'Orden', w: 22 }, { t: 'Mes', w: 18 }, { t: 'Paso', w: 18 }, { t: 'Le toca a', w: 22 }, { t: 'Días en el paso', w: 16 }, { t: 'Plazo (días)', w: 12 }, { t: 'Factura', w: 22 }, { t: 'CUR', w: 18 }, { t: 'Valor', w: 16, usd: true }],
      inf.cobros.map((x: any) => [x.entidad, x.numero, mesCobro(x.mes), x.etiquetaPaso, AREAS[x.area] ?? x.area, x.dias ?? 'Sin fecha', x.plazo, (x.facturas ?? []).join(', '), x.curNumero ?? '', x.valor]),
      { total: ['Total', '', '', '', '', null, null, '', '', k.cobrosDetenidos.valor] });

    // 9. Puestos y regiones (vigentes al corte)
    const s = inf.servicio;
    hoja('Puestos y regiones', [{ t: 'Región', w: 16 }, { t: `Órdenes vigentes al ${corte}`, w: 20 }, { t: 'Puestos', w: 10 }, { t: 'Valor mensual', w: 16, usd: true }, { t: `$ del mes de ${mesMin(inf.mes)}`, w: 18, usd: true }, { t: '% del mes', w: 10, pct: true }],
      s.porRegion.map((r: any) => [r.etiqueta, r.ordenes, r.puestos, r.mensual, r.prorrateado, r.pct / 100]),
      { total: ['Total', s.ordenes, s.puestos, s.mensual, s.prorrateadoMes, 1] });
    hoja('Puestos por horas', [{ t: 'Horas del servicio', w: 18 }, { t: 'Órdenes', w: 10 }, { t: 'Puestos', w: 10 }], s.porHoras.map((h: any) => [h.etiqueta, h.ordenes, h.puestos]), { total: ['Total', s.ordenes, s.puestos] });
    hoja('Puestos por provincia', [{ t: 'Provincia', w: 24 }, { t: 'Órdenes', w: 10 }, { t: 'Puestos', w: 10 }], s.porProvincia.map((p: any) => [p.provincia, p.ordenes, p.puestos]), { total: ['Total', s.ordenes, s.puestos] });
    hoja('Armas de órdenes vigentes', [{ t: 'Tipo', w: 20 }, { t: 'Armas', w: 10 }, { t: 'Órdenes', w: 10 }], s.armas.map((a: any) => [a.etiqueta, a.total, a.ordenes]));
    const regs = ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'].filter((r) => inf.serie.some((p: any) => (p.porRegion?.[r]?.prorrateado ?? 0) > 0));
    hoja('Región mes a mes', [{ t: 'Mes', w: 18 }, ...regs.map((r) => ({ t: `${etiquetaRegion(r)} $`, w: 16, usd: true })), { t: 'Total $', w: 16, usd: true }],
      inf.serie.map((p: any) => [nombreMes(p.mes), ...regs.map((r) => p.porRegion?.[r]?.prorrateado ?? 0), p.prorrateado]));

    // 10. Entidades
    const c = inf.concentracion;
    hoja('Entidades', [{ t: 'Entidad', w: 52 }, { t: 'Tipo', w: 10 }, { t: `$ facturado ${c.desde ? mesMin(c.desde) : ''}–${c.hasta ? mesMin(c.hasta) : ''}`, w: 20, usd: true }, { t: '%', w: 8, pct: true }, { t: '% acumulado', w: 12, pct: true }],
      c.filas.map((e: any) => [e.entidad, e.tipo === 'PRIVADA' ? 'Privada' : 'Pública', e.valor, e.pct / 100, e.acumulado / 100]), { total: ['Total', '', c.total, 1, null] });
    if (tb) {
      hoja('Entidades por sector', [{ t: 'Sector', w: 40 }, { t: 'Entidades', w: 12 }, { t: 'Con contrato vigente', w: 18 }], tb.porSector.map((x: any) => [x.sector, x.entidades, x.contratosVigentes]));
      hoja('Datos por completar', [{ t: 'Entidad', w: 52 }, { t: 'Tipo', w: 10 }, { t: 'Le falta', w: 80 }], tb.datosPorCompletar.map((x: any) => [x.nombre, x.tipo === 'PRIVADA' ? 'Privada' : 'Pública', x.faltan.join(', ')]));
      const en = tb.entregas;
      const op = tb.operaciones;
      // Entregas solo si el mes tiene algo (una hoja vacía no aporta).
      if (en.total > 0 || (op && (op.bitacoras.total > 0 || op.faltas.total > 0))) {
        hoja('Entregas', [{ t: 'Entidad', w: 52 }, { t: 'Documentos', w: 12 }, { t: 'A tiempo', w: 10 }, { t: 'Atrasados', w: 10 }, { t: 'Rechazados', w: 11 }, { t: 'Pendientes', w: 11 }],
          en.porEntidad.map((x: any) => [x.nombre, x.total, x.aTiempo, x.atrasadas, x.rechazadas, x.pendientes]));
      }
    }

    // 11. Listado de órdenes (anexo)
    hoja('Listado de órdenes', [{ t: 'Entidad', w: 52 }, { t: 'Orden', w: 22 }, { t: 'Región', w: 12 }, { t: 'Lugar', w: 16 }, { t: 'Puestos', w: 9 }, { t: 'Servicio', w: 11 }, { t: 'Armamento', w: 18 }, { t: 'Arma letal', w: 9 }, { t: 'Arma móvil', w: 9 }, { t: 'Arma fogueo', w: 9 }, { t: 'Arma traumática', w: 10 }, { t: 'Monto total sin IVA', w: 18, usd: true }, { t: 'Valor mensual', w: 16, usd: true }, { t: 'Factura mensual registrada', w: 18, usd: true }, { t: 'Inicio', w: 12 }, { t: 'Fin', w: 12 }, { t: 'Duración (meses)', w: 10 }, { t: 'CUR devengados', w: 10 }, { t: 'CUR pendientes', w: 10 }, { t: 'Variación emisión CUR', w: 11 }, { t: 'Variación desembolso', w: 11 }, { t: `Estado al ${corte}`, w: 18 }, { t: 'Estado anotado', w: 22 }, { t: 'Supervisor', w: 14 }, { t: 'Observación', w: 50 }],
      inf.ordenes.map((x: any) => {
        const ap = x.armasPorTipo ?? {};
        return [x.entidad, x.numero, etiquetaRegion(x.region), x.lugar, x.puestos, x.horas ? `${x.horas} horas` : '', x.armamento ? ARMAMENTO[x.armamento] ?? x.armamento : '', ap.letal, ap.movil, ap.fogueo, ap.traumatica,
          x.valorTotal, x.valorMensual, x.facturaMensualArea, dia(x.inicio), dia(x.fin), x.duracionMeses, x.curDevengado, x.curPendiente, x.variacionEmisionCur, x.variacionDesembolso, ESTADOS[x.estado] ?? x.estado, x.estadoArea, x.supervisor, x.observacion];
      }));

    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /** PDF apaisado de 4 páginas con las cifras de la pantalla. */
  async pdf({ informe: inf, tablero: tb }: DatosExport): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc: any = new (PDFDocument as any)({ margin: 30, size: 'A4', layout: 'landscape', bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      const X0 = 30;
      const W = doc.page.width - 60;
      const k = inf.kpis;
      const va = k.ventasAnio;
      const corte = diaMes(inf.corte);
      const anio = inf.mes.slice(0, 4);

      // Una sola línea: si no cabe en el ancho, se corta con «…» (pdfkit partiría la línea y pisaría la fila de abajo).
      const txt = (t: string, x: number, y: number, o: { w?: number; size?: number; color?: string; bold?: boolean; align?: 'left' | 'right' | 'center' } = {}) => {
        doc.fillColor(o.color ?? TINTA).font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size ?? 8);
        let v = t;
        if (o.w && doc.widthOfString(v) > o.w) {
          while (v.length > 1 && doc.widthOfString(v + '…') > o.w) v = v.slice(0, -1);
          v = v.trimEnd() + '…';
        }
        return doc.text(v, x, y, { width: o.w, align: o.align ?? 'left', lineBreak: false });
      };
      const encabezado = (titulo: string, frase: string) => {
        doc.rect(X0, 30, 4, 18).fill('#EE3B1B');
        txt(titulo, X0 + 12, 30, { size: 16, bold: true });
        txt(frase, X0 + 12, 50, { size: 9, color: GRIS });
        return 72;
      };
      const tituloBloque = (t: string, x: number, y: number, w: number, nota?: string) => {
        txt(t, x, y, { w, size: 10, bold: true });
        if (nota) txt(nota, x, y + 13, { w, size: 7.5, color: GRIS });
        return y + (nota ? 26 : 16);
      };
      const tarjetas = (items: { t: string; v: string; d: string; color?: string }[], y: number) => {
        const tw = (W - (items.length - 1) * 8) / items.length;
        items.forEach((it, i) => {
          const x = X0 + i * (tw + 8);
          doc.roundedRect(x, y, tw, 54, 5).lineWidth(0.6).strokeColor('#cbd5e0').stroke();
          txt(it.t, x + 8, y + 7, { w: tw - 16, size: 7.5, color: GRIS });
          txt(it.v, x + 8, y + 19, { w: tw - 16, size: 15, bold: true, color: it.color ?? TINTA });
          txt(it.d, x + 8, y + 39, { w: tw - 16, size: 7, color: GRIS });
        });
        return y + 62;
      };
      type Col = { t: string; w: number; a?: 'right' };
      const tabla = (x: number, y: number, cols: Col[], filas: (string | number | null | undefined)[][], opts: { total?: (string | number)[]; max?: number; puntos?: (string | null)[] } = {}) => {
        const ancho = cols.reduce((a, c) => a + c.w, 0);
        let cx = x;
        cols.forEach((c) => { txt(c.t, cx + 3, y, { w: c.w - 6, size: 7, color: GRIS, bold: true, align: c.a }); cx += c.w; });
        y += 11;
        doc.moveTo(x, y).lineTo(x + ancho, y).lineWidth(0.6).strokeColor('#cbd5e0').stroke();
        y += 3;
        const vis = opts.max ? filas.slice(0, opts.max) : filas;
        if (!vis.length) { txt('Sin datos.', x + 3, y + 1, { size: 7.5, color: GRIS }); y += 13; }
        vis.forEach((f, i) => {
          cx = x;
          f.forEach((v, j) => {
            if (j === 0 && opts.puntos?.[i]) { doc.roundedRect(cx + 3, y + 2.5, 6, 6, 1.5).fill(opts.puntos[i]); txt(String(v ?? ''), cx + 13, y + 1, { w: cols[j].w - 16, size: 7.8 }); }
            else txt(String(v ?? ''), cx + 3, y + 1, { w: cols[j].w - 6, size: 7.8, align: cols[j].a });
            cx += cols[j].w;
          });
          y += 12.5;
          doc.moveTo(x, y - 1).lineTo(x + ancho, y - 1).lineWidth(0.3).strokeColor(LINEA).stroke();
        });
        if (opts.total) {
          cx = x;
          doc.moveTo(x, y - 1).lineTo(x + ancho, y - 1).lineWidth(0.6).strokeColor('#94a3b8').stroke();
          opts.total.forEach((v, j) => { txt(String(v ?? ''), cx + 3, y + 1, { w: cols[j].w - 6, size: 7.8, bold: true, align: cols[j].a }); cx += cols[j].w; });
          y += 13;
        }
        return y + 4;
      };
      /** Columnas con el valor encima; `estimado` se pinta rayado. */
      const columnas = (x: number, y: number, w: number, h: number, datos: { e: string; v: number; est?: boolean; nota?: string; sinDato?: boolean }[], color: string, prom?: number, num = false) => {
        const pl = num ? 20 : 34, pb = datos.some((d) => d.nota) ? 22 : 12, pt = 12, pr = prom ? 46 : 4;
        const max0 = Math.max(1, ...datos.map((d) => d.v), prom ?? 0);
        const base = 10 ** Math.floor(Math.log10(max0 / 4));
        const paso = [1, 2, 2.5, 5, 10].map((m) => m * base).find((u) => max0 / u <= 4) ?? base * 10;
        const tope = Math.ceil(max0 / paso) * paso;
        const gy = (v: number) => y + pt + (1 - v / tope) * (h - pt - pb);
        for (let g = 0; g <= tope + 1e-9; g += paso) {
          doc.moveTo(x + pl, gy(g)).lineTo(x + w - pr, gy(g)).lineWidth(g === 0 ? 0.7 : 0.4);
          if (g > 0) doc.dash(2, { space: 2 });
          doc.strokeColor(g === 0 ? '#cbd5e0' : LINEA).stroke().undash();
          txt(num ? String(Math.round(g)) : usdK(g), x, gy(g) - 3, { w: pl - 4, size: 6.5, color: '#94a3b8', align: 'right' });
        }
        if (prom) {
          doc.moveTo(x + pl, gy(prom)).lineTo(x + w - pr + 4, gy(prom)).lineWidth(0.8).dash(4, { space: 3 }).strokeColor(TINTA).strokeOpacity(0.6).stroke().undash().strokeOpacity(1);
          txt('Promedio', x + w - pr + 7, gy(prom) - 8, { size: 6.5, bold: true });
          txt(usdK(prom), x + w - pr + 7, gy(prom) + 1, { size: 6.5, color: GRIS });
        }
        const banda = (w - pl - pr) / Math.max(1, datos.length);
        const bw = Math.min(30, banda * 0.62);
        datos.forEach((d, i) => {
          const cxm = x + pl + banda * (i + 0.5);
          const hh = Math.max(d.v > 0 ? 1.5 : 0, gy(0) - gy(d.v));
          if (d.est) {
            doc.save();
            doc.rect(cxm - bw / 2, gy(0) - hh, bw, hh).fillOpacity(0.18).fill(color);
            doc.restore();
            doc.save();
            doc.rect(cxm - bw / 2, gy(0) - hh, bw, hh).clip();
            for (let q = -hh; q < bw; q += 5) doc.moveTo(cxm - bw / 2 + q, gy(0)).lineTo(cxm - bw / 2 + q + hh, gy(0) - hh).lineWidth(0.8).strokeOpacity(0.5).strokeColor(color).stroke();
            doc.restore();
            doc.rect(cxm - bw / 2, gy(0) - hh, bw, hh).lineWidth(0.8).dash(3, { space: 2 }).strokeColor(color).stroke().undash();
          } else doc.rect(cxm - bw / 2, gy(0) - hh, bw, hh).fill(color);
          const etq = d.sinDato ? 'sin dato' : num ? String(d.v) : usdK(d.v);
          doc.font('Helvetica-Bold').fontSize(7.5);
          const ew = doc.widthOfString(etq) + 4;
          doc.rect(cxm - ew / 2, gy(d.v) - 11, ew, 10).fill('#ffffff');
          txt(etq, cxm - banda / 2, gy(d.v) - 10, { w: banda, size: 7.5, bold: true, align: 'center' });
          txt(d.e, cxm - banda / 2, y + h - pb + 3, { w: banda, size: 7, color: GRIS, align: 'center' });
          if (d.nota) txt(d.nota, cxm - banda / 2, y + h - pb + 12, { w: banda, size: 6.5, color: d.est ? '#975a16' : GRIS, bold: d.est, align: 'center' });
        });
        return y + h;
      };
      const ranking = (x: number, y: number, w: number, filas: { e: string; v: number; t: string; p?: string }[], color: string) => {
        const max = Math.max(1, ...filas.map((f) => f.v));
        filas.forEach((f) => {
          txt(f.e, x, y, { w: w - 110, size: 7.8 });
          txt(f.t, x + w - 108, y, { w: 70, size: 7.8, bold: true, align: 'right' });
          if (f.p) txt(f.p, x + w - 36, y, { w: 36, size: 7, color: GRIS, align: 'right' });
          doc.roundedRect(x, y + 11, w, 3.5, 1.7).fill('#eef1f5');
          doc.roundedRect(x, y + 11, Math.max(2, (f.v / max) * w), 3.5, 1.7).fill(color);
          y += 21;
        });
        return y;
      };

      // ---------------------------------------------------------------- 1. Portada
      let y = encabezado(`Informe de Contratación Pública · ${inf.etiquetaMes}`, `${describirFiltros(inf.filtros)} · corte al ${dia(inf.corte)} · valores sin IVA${inf.enCurso ? ` · ${mesMin(inf.mes)} es una proyección al ${corte}` : ''}`);
      y = tarjetas([
        { t: `${k.mes.estimado ? 'Proyección' : 'Facturación'} de ${mesMin(inf.mes)}`, v: k.mes.facturado == null ? 'Sin dato' : usd(k.mes.facturado), d: `${k.mes.estimado ? `Con las órdenes al ${corte} · ` : ''}${k.mes.variacionPct == null ? '' : `${k.mes.variacionPct > 0 ? '+' : ''}${k.mes.variacionPct}% vs. mes anterior`}` },
        { t: `Acumulado ${anio}${va.desde ? ` (${mesMin(va.desde).slice(0, 3)}–${mesMin(va.hasta).slice(0, 3)}.)` : ''}`, v: usd(va.total), d: `Promedio ${usd(va.promedio)} al mes` },
        { t: `Órdenes con servicio en ${mesMin(inf.mes)}`, v: String(inf.resumenMes.contratos), d: `${inf.resumenMes.puestos} puestos · ${plural(inf.resumenMes.entidades, 'entidad', 'entidades')} · ${k.vigencia.vigentes.ordenes} vigentes al ${corte}` },
        { t: 'Cobros detenidos por cobrar', v: usd(k.cobrosDetenidos.valor), d: k.cobrosDetenidos.casos ? `${plural(k.cobrosDetenidos.casos, 'mes detenido', 'meses detenidos')} en factura, CUR o pago` : 'Todo al día', color: k.cobrosDetenidos.casos ? ROJO : TINTA },
      ], y);
      const avisos: string[] = [];
      if (inf.vencimientos.en90.ordenes) avisos.push(`${inf.vencimientos.en90.ordenes} de ${inf.vencimientos.en90.de} órdenes vigentes vencen en 90 días (${usd(inf.vencimientos.en90.mensual)}/mes).`);
      if (inf.datosFaltantes.porCompletar) avisos.push(`${inf.datosFaltantes.porCompletar} contratos por completar (sin fechas reales): no cuentan en los meses.`);
      avisos.forEach((a, i) => { doc.circle(X0 + 4, y + 4 + i * 12, 2.2).fill(AMBAR); txt(a, X0 + 12, y + i * 12, { w: W - 12, size: 8 }); });
      y += avisos.length * 12 + 8;
      const cw = W * 0.64;
      tituloBloque(`Facturación mes a mes · ${anio}`, X0, y, cw, va.estimado ? `${inf.ventasMes.filter((v: any) => v.origen === 'estimado').map((v: any) => mesMin(v.mes)).join(' y ').replace(/^./, (c: string) => c.toUpperCase())}: proyección ${NOTA_PROYECCION}; no se suma al acumulado.` : undefined);
      columnas(X0, y + 28, cw, 190, inf.ventasMes.map((v: any) => ({ e: mesEje(v.mes, anio), v: v.valor ?? 0, sinDato: v.valor == null, est: v.origen === 'estimado', nota: v.origen === 'estimado' ? (inf.ventasMes.length > 12 ? 'proy.' : 'proyección') : undefined })), AZUL, va.meses > 1 ? va.promedio : undefined);
      const rx = X0 + cw + 20, rw = W - cw - 20;
      let ry = tituloBloque(`Principales entidades de ${mesMin(inf.mes)}`, rx, y, rw, inf.concentracion.filas.length >= 3 ? `Las 3 primeras de ${mesMin(inf.mes)} suman el ${inf.entidadesMes.slice(0, 3).reduce((s: number, x: any) => s + Math.round(x.pct * 10) / 10, 0).toFixed(1)}%. En todo el año: ${inf.concentracion.top3Pct}%.` : undefined);
      ry = ranking(rx, ry + 2, rw, inf.entidadesMes.slice(0, 5).map((e: any) => ({ e: e.entidad, v: e.prorrateado, t: usd(e.prorrateado), p: `${e.pct}%` })), AZUL);
      y = Math.max(y + 28 + 190, ry) + 10;
      const sv = inf.servicio;
      // Igual que «Dónde se factura» del Resumen: órdenes con servicio en el mes, repartidas con el cálculo por días de servicio.
      const rm = inf.resumenMes;
      const regMes = rm.porRegion.filter((r: any) => r.contratos > 0);
      const antDe = (reg: string) => inf.anterior.porRegion.find((a: any) => a.region === reg)?.prorrateado ?? 0;
      const varTxt = (a: number, b: number) => (b ? `${a >= b ? '+' : '-'}${Math.abs(((a - b) / b) * 100).toFixed(1)}%` : a ? 'nuevo' : '');
      const yReg = tituloBloque(`Dónde se factura · ${mesMin(inf.mes)}`, X0, y, W, 'Reparto calculado con las órdenes por días de servicio.');
      tabla(X0, yReg, [{ t: 'Región', w: 160 }, { t: 'Órdenes', w: 70, a: 'right' }, { t: 'Puestos', w: 70, a: 'right' }, { t: '$ del mes', w: 110, a: 'right' }, { t: '%', w: 60, a: 'right' }, { t: `vs. ${mesMin(inf.anterior.mes).slice(0, 3)}.`, w: 70, a: 'right' }],
        regMes.map((r: any) => [r.etiqueta, r.contratos, r.puestos, usd(r.prorrateado), `${r.pct}%`, varTxt(r.prorrateado, antDe(r.region))]),
        { total: ['Total', rm.contratos, rm.puestos, usd(rm.prorrateado), '100%', varTxt(rm.prorrateado, inf.anterior.prorrateado)], puntos: regMes.map((r: any) => COLOR_REGION[r.region]) });

      // ---------------------------------------------------------------- 2. Facturación
      doc.addPage();
      y = encabezado('Facturación', `$ de cada entidad, mes a mes · ${anio}`);
      txt(`Acumulado ${va.desde ? `${mesMin(va.desde)}–${mesMin(va.hasta)}` : ''}: ${usd(va.total)} · promedio ${usd(va.promedio)}${va.pico ? ` · mejor mes ${va.pico.mes} ${usd(va.pico.valor)}` : ''}${va.estimado ? ` · proyección de ${mesMin(va.estimado.mes)} ${usd(va.estimado.valor)} (no sumada)` : ''}.`, X0, y, { w: W, size: 8.5 });
      y += 18;
      const mm = inf.matriz.meses as string[];
      // Con el mes que viene de otro año (13 columnas) la entidad y los meses se angostan para que «Total» quepa.
      const [we, wm] = mm.length > 12 ? [160, 37] : [190, 40];
      y = tabla(X0, y, [{ t: 'Entidad', w: we }, { t: 'Región', w: 52 }, ...mm.map((m) => ({ t: mesEje(m, anio), w: wm, a: 'right' as const })), { t: 'Total', w: W - we - 52 - wm * mm.length, a: 'right' as const }],
        inf.matriz.filas.slice(0, 16).map((f: any) => [f.entidad, etiquetaRegion(f.region), ...mm.map((m) => (f.celdas[m] ? `${usdK(f.celdas[m].monto)}${f.celdas[m].parcial ? '*' : ''}` : '')), usd(f.total)]),
        { total: ['Total', '', ...mm.map((m) => usdK(inf.matriz.filas.reduce((s: number, f: any) => s + (f.celdas[m]?.monto ?? 0), 0))), usd(inf.matriz.filas.reduce((s: number, f: any) => s + f.total, 0))] });
      txt(`Reparto calculado con las órdenes por días de servicio; * la orden empezó o terminó a mitad de mes.${inf.matriz.filas.length > 16 ? ` Se muestran las 16 entidades de mayor valor de ${inf.matriz.filas.length}; todas en la hoja de cálculo.` : ''}${inf.enCurso ? ` ${mm.length > 12 ? `Las columnas de ${mesMin(inf.mes)} y ${mesMin(mm[12])} son proyecciones al ${corte}; ${mesMin(mm[12])} no suma al total.` : `La columna de ${mesMin(inf.mes)} y las siguientes son proyecciones al ${corte}.`}` : ''}`, X0, y, { w: W, size: 7.5, color: GRIS });
      y += 16;
      const regs = ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'].filter((r) => inf.serie.some((p: any) => (p.porRegion?.[r]?.prorrateado ?? 0) > 0));
      tituloBloque('$ del mes por región', X0, y, W);
      y = tabla(X0, y + 17, [{ t: 'Región', w: 112 }, ...inf.serie.map((p: any) => ({ t: mesEje(p.mes, anio), w: (W - 112) / inf.serie.length, a: 'right' as const }))],
        regs.map((r) => [etiquetaRegion(r), ...inf.serie.map((p: any) => usdK(p.porRegion?.[r]?.prorrateado ?? 0))]),
        { total: ['Total', ...inf.serie.map((p: any) => usdK(p.prorrateado))], puntos: regs.map((r) => COLOR_REGION[r]) });

      // ---------------------------------------------------------------- 3. Cartera y CUR
      doc.addPage();
      y = encabezado('Cartera, vencimientos y CUR', `Órdenes al ${corte} y comprobantes pendientes para cobrar`);
      const v = k.vigencia;
      y = tarjetas([
        { t: `Vigentes al ${corte}`, v: String(v.vigentes.ordenes), d: `${v.vigentes.puestos} puestos · ${usd(v.vigentes.mensual)}/mes` },
        { t: 'Por iniciar', v: String(v.porIniciar.ordenes), d: `${v.porIniciar.puestos} puestos · ${usd(v.porIniciar.mensual)}/mes` },
        { t: 'Vencen en 30 días', v: String(v.vencenEn30.ordenes), d: `${usd(v.vencenEn30.mensual)}/mes · en 90 días: ${inf.vencimientos.en90.ordenes}`, color: v.vencenEn30.ordenes ? AMBAR : TINTA },
      ], y);
      const lw = W * 0.42;
      tituloBloque('Vencimientos por mes', X0, y, lw, 'Valor mensual que se deja de facturar en cada mes (mes completo).');
      columnas(X0, y + 30, lw, 170, inf.vencimientos.meses.map((m: any) => ({ e: mesEje(m.mes, anio), v: m.mensual, nota: plural(m.ordenes, 'orden', 'órdenes') })), AMBAR);
      const tx = X0 + lw + 20, tw2 = W - lw - 20;
      tituloBloque(`Vencen en 90 días: ${inf.vencimientos.en90.ordenes} de ${inf.vencimientos.en90.de}`, tx, y, tw2);
      const finVencen = tabla(tx, y + 17, [{ t: 'Entidad', w: tw2 - 230 }, { t: 'Orden', w: 90 }, { t: 'Fin', w: 50 }, { t: 'Valor mensual', w: 90, a: 'right' }],
        inf.vencimientos.lista.map((x: any) => [x.entidad, x.numero, dia(x.fin).slice(0, 5), usd(x.mensual)]), { max: 16 });
      // La lista de «Vencen en 90 días» puede bajar más que el gráfico: el bloque de CUR va debajo de lo que termine más abajo.
      y = Math.max(y + 30 + 170 + 14, finVencen + 12);
      const cur = inf.cobros;
      tituloBloque(`Cobros detenidos: ${plural(cur.length, 'mes', 'meses')} · ${usd(k.cobrosDetenidos.valor)} por cobrar`, X0, y, W, 'Meses que pasaron el plazo en su paso: sin factura (Contabilidad), sin CUR (Contratación Pública) o sin pago (Contabilidad). Situación de hoy.');
      tabla(X0, y + 28, [{ t: 'Entidad', w: 190 }, { t: 'Orden', w: 100 }, { t: 'Mes', w: 90 }, { t: 'Paso', w: 100 }, { t: 'Días (plazo)', w: 90 }, { t: 'Valor', w: W - 570, a: 'right' }],
        cur.map((x: any) => [x.entidad, x.numero, mesCobro(x.mes), x.etiquetaPaso, diasCobro(x), usd(x.valor)]),
        { total: ['Total', '', '', '', '', usd(k.cobrosDetenidos.valor)], max: 8 });

      // ---------------------------------------------------------------- 4. Puestos, regiones y entidades
      doc.addPage();
      y = encabezado('Puestos, regiones y entidades', `${sv.puestos} puestos en ${sv.ordenes} órdenes vigentes al ${corte}`);
      const c3 = (W - 40) / 3;
      const xa = X0, xb = X0 + c3 + 20, xc = X0 + 2 * (c3 + 20);
      let ya = tituloBloque('Por horas del servicio', xa, y, c3, '24 horas = día y noche, todos los días.');
      ya = tabla(xa, ya, [{ t: 'Servicio', w: c3 - 120 }, { t: 'Órdenes', w: 60, a: 'right' }, { t: 'Puestos', w: 60, a: 'right' }], sv.porHoras.map((h: any) => [h.etiqueta, h.ordenes, h.puestos]), { total: ['Total', sv.ordenes, sv.puestos] });
      ya = tituloBloque('Armas de las órdenes vigentes', xa, ya + 4, c3);
      ya = tabla(xa, ya, [{ t: 'Tipo', w: c3 - 120 }, { t: 'Armas', w: 60, a: 'right' }, { t: 'Órdenes', w: 60, a: 'right' }], sv.armas.map((a: any) => [a.etiqueta, a.total, a.ordenes]));
      const yb = tituloBloque('Puestos por provincia', xb, y, c3);
      const yb2 = tabla(xb, yb, [{ t: 'Provincia', w: c3 - 120 }, { t: 'Órdenes', w: 60, a: 'right' }, { t: 'Puestos', w: 60, a: 'right' }], sv.porProvincia.map((p: any) => [p.provincia, p.ordenes, p.puestos]), { total: ['Total', sv.ordenes, sv.puestos], max: 16 });
      const conc = inf.concentracion;
      let yc = tituloBloque('Concentración de clientes', xc, y, c3, conc.filas.length >= 3 ? `Las 3 primeras suman el ${conc.top3Pct}% (${conc.desde ? mesMin(conc.desde).slice(0, 3) : ''}–${conc.hasta ? mesMin(conc.hasta).slice(0, 3) : ''}.).` : undefined);
      yc = ranking(xc, yc + 2, c3, conc.filas.slice(0, 8).map((e: any) => ({ e: e.entidad, v: e.valor, t: usdK(e.valor), p: `${e.pct}%` })), AZUL);
      if (tb) {
        const kk = tb.kpis;
        txt(`${kk.entidades} entidades: ${kk.publicas} públicas y ${kk.privadas} privadas · ${kk.conContratoVigente} con contrato vigente hoy.`, xc, yc + 4, { w: c3, size: 7.5, color: GRIS });
      }
      // Puestos vigentes al cierre de cada mes, abajo a lo ancho
      const yv = Math.min(Math.max(ya, yb2, yc + 16) + 18, 372);
      tituloBloque('Puestos vigentes al cierre de cada mes', X0, yv, W, `${mesMin(inf.mes).replace(/^./, (q) => q.toUpperCase())}: al ${corte}.`);
      columnas(X0, yv + 26, W, 130, inf.serieVigentes.map((s: any) => ({ e: mesEje(s.mes, anio), v: s.puestos, nota: plural(s.ordenes, 'orden', 'órdenes') })), VERDE, undefined, true);

      // Pie de página con número
      const rango = doc.bufferedPageRange();
      for (let i = 0; i < rango.count; i++) {
        doc.switchToPage(rango.start + i);
        doc.page.margins.bottom = 0; // sin esto, escribir en el pie crea una página nueva
        txt(`Informe de Contratación Pública · ${inf.etiquetaMes} · página ${i + 1} de ${rango.count} · el listado de órdenes y los datos por completar están en la hoja de cálculo`, X0, doc.page.height - 22, { w: W, size: 7, color: GRIS, align: 'center' });
      }
      doc.end();
    });
  }
}
