/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return -- PDFKit sin tipos útiles: igual que pdf.service.ts */
// Generador del Reporte de trazabilidad de una custodia (2026-12-03, Fase D). Recibe los datos ya armados (el servicio
// los lee de la base) y devuelve el PDF. Estructura del reporte modelo (cabecera, tres cifras, detalle, recursos,
// custodios, bitácora de trayecto, anexo fotográfico y mapa), con la marca de la empresa que lo genera: ningún texto ni
// color de una empresa va fijo aquí.
//
// El mapa NO baja teselas de OpenStreetMap (su política no lo permite desde un servidor): se dibuja un esquema vectorial
// del recorrido proyectado de latitud/longitud, con leyenda, escala y norte, y un enlace al mapa interactivo.

import type { LineaPunto } from './custodias-direcciones.util';
import PDFDocument from 'pdfkit';
import { etiquetaEstadoViaje } from './custodias-estado-etiqueta.util';
import {
  COLORES_MAPA,
  distanciaRecorridaM,
  duracionTexto,
  enlaceOsmPunto,
  enlaceOsmRecorrido,
  etiquetaDistancia,
  fechaHoraMinutos,
  fechaHoraSegundos,
  grupoColor,
  horaDeBitacora,
  horaSegundos,
  cajaDe,
  pasoAgradable,
  proyectar,
  type CheckBitacora,
  type FilaBitacora,
  type GrupoColorMapa,
} from './custodias-trazabilidad.util';
import type { ClasePuntoMapa } from './custodias-seguimiento.util';
import type { MapaBaseDescargado } from './custodias-mapa-base.descarga';
import { TESELA_PX, metrosPorPx, mundoPx } from './custodias-mapa-base.util';

export interface DatosTrazabilidad {
  empresa: {
    nombre: string;
    /** PNG o JPEG; null = se imprime el nombre. */
    logo: Buffer | null;
    colorPrimario: string;
    colorAcento: string;
  };
  /** «Código: FOR-SC-119 · Versión 02 · Vigente desde 01/03/2026» o null. */
  control: string | null;
  /** Solo el código (para el pie). */
  codigoDocumento: string | null;
  generadoEn: Date;
  viaje: {
    numeroGuia: string;
    cliente: string;
    /** «RUC: …», «Cédula: …» o «RUC: no registrado»; va debajo del nombre del cliente. */
    clienteIdentificacion: string;
    /** El número de pedido o guía del propio cliente. */
    numeroPedido: string;
    estado: string;
    creadoEn: Date;
    salidaEn: Date | null;
    llegadaEn: Date | null;
    iniciadoPor: string;
    finalizadoPor: string;
    patrulla: string;
    aCargo: string;
    placa: string;
    custodios: string[];
    /** Dirección de salida escrita y sus coordenadas (punto fijado y dónde marcó el celular). Sin nada, no sale la fila. */
    salida?: { direccion: string; puntos: LineaPunto[] };
  };
  duracionMs: number;
  /** El servicio sigue en camino: la duración es hasta ahora. */
  enCurso: boolean;
  marcacionesCumplidas: number;
  /** Solo si se pidió incluir las no realizadas: cuántas tocaban. */
  marcacionesEsperadas: number | null;
  incluirNoRealizadas: boolean;
  filas: FilaBitacora[];
  fotos: {
    buffer: Buffer;
    tomadaEn: Date;
    detalle: string;
    lat: number | null;
    lng: number | null;
  }[];
  totalFotos: number;
  mapa: {
    puntos: { clase: ClasePuntoMapa; lat: number; lng: number }[];
    /** Teselas de OpenStreetMap ya descargadas (calles de fondo). Sin ellas el mapa sale sobre una cuadrícula. */
    base?: MapaBaseDescargado | null;
  };
}

const W = 612;
const H = 792;
const M = 40;
const ANCHO = W - 2 * M;
/** Tamaño (en puntos) del recuadro del mapa de marcaciones; el servicio lo usa para pedir las teselas justas. */
export const ANCHO_MAPA_PDF = ANCHO;
export const ALTO_MAPA_PDF = 440;
/** Espacio libre abajo para el pie. */
const PIE = 52;
/** Dónde empieza el contenido en las hojas que continúan (debajo de la cabecera pequeña). */
const TOPE = 62;

const TEXTO = '#1f2937';
const GRIS = '#6b7280';
const GRIS_CLARO = '#9ca3af';
const LINEA = '#d1d5db';
const FONDO = '#f3f4f6';
const AZUL_ENLACE = '#1d4ed8';

const ESTADO_ETIQUETA: Record<string, string> = {
  EN_CAMINO: 'EN CAMINO',
  LLEGO: 'CULMINADO',
};
const ESTADO_COLOR: Record<string, [string, string]> = {
  LISTO_PARA_CUSTODIAR: ['#b45309', '#fef3c7'],
  EN_CAMINO: ['#1d4ed8', '#dbeafe'],
  LLEGO: ['#047857', '#d1fae5'],
};

const esHex = (c: string | null | undefined): c is string =>
  !!c && /^#[0-9a-fA-F]{6}$/.test(c);

type Doc = any; // PDFKit no trae tipos útiles para lo que se usa aquí (igual que pdf.service.ts)

const vacio = (t: string | null | undefined) =>
  t && t.trim() ? t.trim() : '—';

/** Si lo que sigue no cabe, pasa a la hoja siguiente. Devuelve la y donde seguir. */
function asegurar(doc: Doc, y: number, alto: number): number {
  if (y + alto > H - PIE) {
    doc.addPage();
    return TOPE;
  }
  return y;
}

function seccion(
  doc: Doc,
  titulo: string,
  y: number,
  acento: string,
  primario: string,
  derecha?: string,
): number {
  y = asegurar(doc, y, 40);
  doc.rect(M, y, 3.5, 14).fill(acento);
  doc
    .fillColor(primario)
    .font('Helvetica-Bold')
    .fontSize(10)
    .text(titulo.toUpperCase(), M + 11, y + 2, { lineBreak: false });
  if (derecha) {
    doc
      .fillColor(GRIS)
      .font('Helvetica')
      .fontSize(8)
      .text(derecha, M, y + 4, {
        width: ANCHO,
        align: 'right',
        lineBreak: false,
      });
  }
  return y + 14 + 9;
}

// ───────────────────────────── Iconos de la columna «Marcación» ─────────────────────────────

const ICONO_COLOR: Record<Exclude<CheckBitacora, null>, [string, string]> = {
  OK: ['#059669', '#d1fae5'],
  TARDIA: ['#d97706', '#fef3c7'],
  ALERTA: ['#d97706', '#fef3c7'],
  NO_REALIZADA: ['#dc2626', '#fee2e2'],
};

function icono(
  doc: Doc,
  cx: number,
  cy: number,
  tipo: Exclude<CheckBitacora, null>,
  r = 8,
) {
  const [color, fondo] = ICONO_COLOR[tipo];
  const k = r / 8;
  doc.circle(cx, cy, r).fill(fondo);
  doc.save();
  doc
    .lineWidth(1.6 * k)
    .lineCap('round')
    .lineJoin('round')
    .strokeColor(color);
  if (tipo === 'OK' || tipo === 'TARDIA') {
    doc
      .moveTo(cx - 3.6 * k, cy + 0.3 * k)
      .lineTo(cx - 1.1 * k, cy + 2.9 * k)
      .lineTo(cx + 3.8 * k, cy - 2.8 * k)
      .stroke();
  } else if (tipo === 'NO_REALIZADA') {
    doc
      .moveTo(cx - 3 * k, cy - 3 * k)
      .lineTo(cx + 3 * k, cy + 3 * k)
      .stroke();
    doc
      .moveTo(cx + 3 * k, cy - 3 * k)
      .lineTo(cx - 3 * k, cy + 3 * k)
      .stroke();
  } else {
    doc
      .moveTo(cx, cy - 4 * k)
      .lineTo(cx, cy + 0.8 * k)
      .stroke();
    doc.circle(cx, cy + 3.3 * k, 0.9 * k).fill(color);
  }
  doc.restore();
}

// ───────────────────────────── Cabecera y pie ─────────────────────────────

function cabeceraPrimera(doc: Doc, d: DatosTrazabilidad, primario: string) {
  doc.rect(M, 22, ANCHO, 4).fill(primario);
  let x = M;
  if (d.empresa.logo) {
    try {
      doc.image(d.empresa.logo, M, 34, {
        fit: [120, 42],
        align: 'left',
        valign: 'center',
      });
      x = M + 134;
    } catch {
      // un logo dañado no debe impedir el reporte: se imprime el nombre
      d.empresa.logo = null;
    }
  }
  if (!d.empresa.logo) {
    doc
      .fillColor(primario)
      .font('Helvetica-Bold')
      .fontSize(13)
      .text(d.empresa.nombre.toUpperCase(), M, 44, { width: 130 });
    x = M + 140;
  }
  doc
    .fillColor(primario)
    .font('Helvetica-Bold')
    .fontSize(15)
    .text('REPORTE DE TRAZABILIDAD', x, 38, { lineBreak: false });
  doc
    .fillColor(GRIS)
    .font('Helvetica')
    .fontSize(8.5)
    .text('Custodia en ruta · Evidencia de servicio', x, 57, {
      lineBreak: false,
    });
  doc
    .fillColor(GRIS)
    .font('Helvetica')
    .fontSize(8)
    .text(`Fecha: ${fechaHoraMinutos(d.generadoEn)}`, M, 38, {
      width: ANCHO,
      align: 'right',
      lineBreak: false,
    });
  doc
    .moveTo(M, 84)
    .lineTo(M + ANCHO, 84)
    .lineWidth(0.6)
    .strokeColor(LINEA)
    .stroke();
  if (d.control) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(7.5).text(d.control, M, 89, {
      width: ANCHO,
      align: 'right',
      lineBreak: false,
    });
  }
}

function cabeceraContinuacion(
  doc: Doc,
  d: DatosTrazabilidad,
  primario: string,
) {
  doc.rect(M, 22, ANCHO, 3).fill(primario);
  doc
    .fillColor(primario)
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(d.empresa.nombre.toUpperCase(), M + 4, 33, { lineBreak: false });
  doc
    .fillColor(GRIS)
    .font('Helvetica')
    .fontSize(8)
    .text(
      `${d.viaje.numeroGuia} · ${d.viaje.cliente || ''}`.trim(),
      M + 4,
      33,
      { width: ANCHO - 100, align: 'center', lineBreak: false, ellipsis: true },
    );
  doc
    .moveTo(M, 46)
    .lineTo(M + ANCHO, 46)
    .lineWidth(0.5)
    .strokeColor(LINEA)
    .stroke();
}

function pies(doc: Doc, d: DatosTrazabilidad, primario: string) {
  const rango = doc.bufferedPageRange();
  for (let i = 0; i < rango.count; i++) {
    doc.switchToPage(rango.start + i);
    const pagina = `Página ${i + 1} / ${rango.count}`;
    if (i === 0) {
      cabeceraPrimera(doc, d, primario);
      doc.fillColor(GRIS).font('Helvetica').fontSize(8).text(pagina, M, 50, {
        width: ANCHO,
        align: 'right',
        lineBreak: false,
      });
    } else {
      cabeceraContinuacion(doc, d, primario);
      doc
        .fillColor(GRIS)
        .font('Helvetica')
        .fontSize(8)
        .text(pagina, M, 33, {
          width: ANCHO - 4,
          align: 'right',
          lineBreak: false,
        });
    }
    doc.rect(M, H - 38, ANCHO, 18).fill(FONDO);
    doc
      .fillColor(GRIS)
      .font('Helvetica')
      .fontSize(7.5)
      .text(
        [d.codigoDocumento, 'Reporte de Trazabilidad', d.empresa.nombre]
          .filter(Boolean)
          .join(' · '),
        M + 8,
        H - 32,
        { width: ANCHO - 120, lineBreak: false, ellipsis: true },
      );
    doc.text(`Página ${i + 1}`, M, H - 32, {
      width: ANCHO - 8,
      align: 'right',
      lineBreak: false,
    });
  }
}

// ───────────────────────────── Bloques de la primera hoja ─────────────────────────────

function cifras(
  doc: Doc,
  d: DatosTrazabilidad,
  y: number,
  primario: string,
): number {
  const alto = 62;
  const w = ANCHO / 3;
  doc.rect(M, y, ANCHO, alto).lineWidth(0.6).strokeColor(LINEA).stroke();
  for (let i = 1; i < 3; i++)
    doc
      .moveTo(M + i * w, y)
      .lineTo(M + i * w, y + alto)
      .lineWidth(0.6)
      .strokeColor(LINEA)
      .stroke();

  const dur = duracionTexto(d.duracionMs);
  doc
    .fillColor(primario)
    .font('Helvetica-Bold')
    .fontSize(22)
    .text(dur, M, y + 12, { width: w, align: 'center', lineBreak: false });
  doc
    .fillColor(GRIS_CLARO)
    .font('Helvetica-Bold')
    .fontSize(7)
    .text(
      d.enCurso ? 'DURACIÓN (EN CURSO)' : 'DURACIÓN DEL SERVICIO',
      M,
      y + 44,
      { width: w, align: 'center', lineBreak: false },
    );

  // Marcaciones cumplidas, con su check.
  const cx = M + w;
  const textoMarc = String(d.marcacionesCumplidas);
  doc.font('Helvetica-Bold').fontSize(22);
  const anchoTexto = doc.widthOfString(textoMarc);
  const inicio = cx + (w - (anchoTexto + 22)) / 2;
  doc
    .fillColor('#047857')
    .text(textoMarc, inicio, y + 12, { lineBreak: false });
  icono(doc, inicio + anchoTexto + 12, y + 25, 'OK', 7);
  const sub =
    d.marcacionesEsperadas !== null
      ? `marcadas de ${d.marcacionesEsperadas} esperadas`
      : 'marcadas';
  doc.font('Helvetica-Bold').fontSize(6.5);
  const anchoSub = doc.widthOfString(sub) + 14;
  doc
    .roundedRect(cx + (w - anchoSub) / 2, y + 36, anchoSub, 11, 5.5)
    .fill('#d1fae5');
  doc
    .fillColor('#047857')
    .text(sub, cx, y + 39, { width: w, align: 'center', lineBreak: false });
  doc
    .fillColor(GRIS_CLARO)
    .font('Helvetica-Bold')
    .fontSize(7)
    .text('MARCACIONES CUMPLIDAS', cx, y + 51, {
      width: w,
      align: 'center',
      lineBreak: false,
    });

  const px = M + 2 * w;
  doc
    .fillColor(primario)
    .font('Helvetica-Bold')
    .fontSize(d.viaje.numeroPedido.length > 12 ? 15 : 22);
  doc.text(vacio(d.viaje.numeroPedido), px + 6, y + 14, {
    width: w - 12,
    align: 'center',
    lineBreak: false,
    ellipsis: true,
  });
  doc
    .fillColor(GRIS_CLARO)
    .font('Helvetica-Bold')
    .fontSize(7)
    .text('NÚMERO DE PEDIDO', px, y + 44, {
      width: w,
      align: 'center',
      lineBreak: false,
    });
  return y + alto + 18;
}

function detalle(
  doc: Doc,
  d: DatosTrazabilidad,
  y: number,
  primario: string,
  acento: string,
): number {
  y = seccion(doc, 'Detalle del servicio', y, acento, primario);
  const v = d.viaje;
  const celdas: [string, string, 'estado'?][] = [
    ['Servicio', `${v.numeroGuia}${v.cliente ? ` · ${v.cliente}` : ''}`],
    ['# Pedido', vacio(v.numeroPedido)],
    ['Cliente', `${vacio(v.cliente)}\n${v.clienteIdentificacion}`],
    ['N.º de guía', v.numeroGuia],
    ['Fecha', fechaHoraSegundos(v.creadoEn)],
    ['Iniciado por', vacio(v.iniciadoPor)],
    ['Estado', v.estado === 'LISTO_PARA_CUSTODIAR'
        ? etiquetaEstadoViaje(v.estado, v.salidaEn).texto.toUpperCase()
        : (ESTADO_ETIQUETA[v.estado] ?? v.estado), 'estado'],
    ['Finalizado por', vacio(v.finalizadoPor)],
    ['Fecha de inicio', fechaHoraSegundos(v.salidaEn)],
    ['Fecha de fin', fechaHoraSegundos(v.llegadaEn)],
  ];
  const wEtiqueta = 84;
  const wValor = ANCHO / 2 - wEtiqueta;
  for (let i = 0; i < celdas.length; i += 2) {
    const par = celdas.slice(i, i + 2);
    doc.font('Helvetica').fontSize(9.5);
    const alto = Math.max(
      26,
      ...par.map(
        ([, val]) => doc.heightOfString(val, { width: wValor - 12 }) + 14,
      ),
    );
    y = asegurar(doc, y, alto);
    par.forEach(([etiqueta, valor, tipo], j) => {
      const x = M + j * (ANCHO / 2);
      doc.rect(x, y, wEtiqueta, alto).fill(FONDO);
      doc
        .fillColor(GRIS)
        .font('Helvetica-Bold')
        .fontSize(7)
        .text(etiqueta.toUpperCase(), x + 7, y + alto / 2 - 3, {
          width: wEtiqueta - 10,
          lineBreak: false,
        });
      if (tipo === 'estado') {
        const [color, fondo] = ESTADO_COLOR[v.estado] ?? [GRIS, FONDO];
        doc.font('Helvetica-Bold').fontSize(7.5);
        const wp = doc.widthOfString(valor) + 22;
        doc
          .roundedRect(x + wEtiqueta + 6, y + alto / 2 - 8, wp, 16, 8)
          .fill(fondo);
        doc.circle(x + wEtiqueta + 15, y + alto / 2, 2).fill(color);
        doc.fillColor(color).text(valor, x + wEtiqueta + 21, y + alto / 2 - 3, {
          lineBreak: false,
        });
      } else {
        doc
          .fillColor(TEXTO)
          .font('Helvetica')
          .fontSize(9.5)
          .text(valor, x + wEtiqueta + 6, y + 7, { width: wValor - 12 });
      }
      doc
        .rect(x, y, ANCHO / 2, alto)
        .lineWidth(0.5)
        .strokeColor(LINEA)
        .stroke();
    });
    y += alto;
  }
  y = filaSalida(doc, v.salida, y, wEtiqueta);
  return y + 16;
}

// Fila a todo lo ancho: la dirección escrita y, en pequeño, las coordenadas con enlace al mapa.
function filaSalida(doc: Doc, salida: DatosTrazabilidad['viaje']['salida'], y: number, wEtiqueta: number): number {
  if (!salida || (!salida.direccion && !salida.puntos.length)) return y;
  const wValor = ANCHO - wEtiqueta - 12;
  doc.font('Helvetica').fontSize(9.5);
  const altoTexto = salida.direccion ? doc.heightOfString(salida.direccion, { width: wValor }) : 0;
  const alto = Math.max(26, altoTexto + salida.puntos.length * 11 + 14);
  y = asegurar(doc, y, alto);
  doc.rect(M, y, wEtiqueta, alto).fill(FONDO);
  doc
    .fillColor(GRIS)
    .font('Helvetica-Bold')
    .fontSize(7)
    .text('DIR. DE SALIDA', M + 7, y + alto / 2 - 3, { width: wEtiqueta - 10, lineBreak: false });
  const x = M + wEtiqueta + 6;
  let yTexto = y + 7;
  if (salida.direccion) {
    doc.fillColor(TEXTO).font('Helvetica').fontSize(9.5).text(salida.direccion, x, yTexto, { width: wValor });
    yTexto += altoTexto + 2;
  }
  for (const p of salida.puntos) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(7.5).text(`${p.texto}  (ver en el mapa)`, x, yTexto, {
      width: wValor,
      lineBreak: false,
      link: enlaceOsmPunto(p.lat, p.lng),
    });
    yTexto += 11;
  }
  doc.rect(M, y, ANCHO, alto).lineWidth(0.5).strokeColor(LINEA).stroke();
  return y + alto;
}

function recursos(
  doc: Doc,
  d: DatosTrazabilidad,
  y: number,
  primario: string,
  acento: string,
): number {
  y = seccion(doc, 'Recursos asignados', y, acento, primario);
  const v = d.viaje;
  const aCargoPatrulla = [v.aCargo, v.patrulla ? `Patrulla ${v.patrulla}` : '']
    .filter(Boolean)
    .join(' · ');
  const tarjetas: [string, string][] = [
    ['A cargo / patrulla', vacio(aCargoPatrulla)],
    ['Vehículo asignado', vacio(v.placa)],
  ];
  const w = (ANCHO - 14) / 2;
  tarjetas.forEach(([etiqueta, valor], i) => {
    const x = M + i * (w + 14);
    doc.roundedRect(x, y, w, 40, 4).fill('#f9fafb');
    doc.roundedRect(x, y, w, 40, 4).lineWidth(0.6).strokeColor(LINEA).stroke();
    doc
      .fillColor(GRIS_CLARO)
      .font('Helvetica-Bold')
      .fontSize(7)
      .text(etiqueta.toUpperCase(), x + 12, y + 8, { lineBreak: false });
    doc
      .fillColor(TEXTO)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(valor.toUpperCase(), x + 12, y + 21, {
        width: w - 24,
        lineBreak: false,
        ellipsis: true,
      });
  });
  return y + 40 + 16;
}

function custodios(
  doc: Doc,
  d: DatosTrazabilidad,
  y: number,
  primario: string,
  acento: string,
): number {
  const nombres = d.viaje.custodios;
  if (nombres.length === 0) return y;
  y = seccion(doc, 'Custodios', y, acento, primario);
  const porFila = 3;
  const gap = 10;
  const w = (ANCHO - gap * (porFila - 1)) / porFila;
  for (let i = 0; i < nombres.length; i += porFila) {
    y = asegurar(doc, y, 32);
    nombres.slice(i, i + porFila).forEach((n, j) => {
      const x = M + j * (w + gap);
      doc.roundedRect(x, y, w, 28, 4).fill('#f9fafb');
      doc
        .roundedRect(x, y, w, 28, 4)
        .lineWidth(0.6)
        .strokeColor(LINEA)
        .stroke();
      doc.circle(x + 15, y + 14, 8).fill('#4b5563');
      doc
        .fillColor('#ffffff')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(String(i + j + 1), x + 7, y + 11, {
          width: 16,
          align: 'center',
          lineBreak: false,
        });
      doc
        .fillColor(TEXTO)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(n.toUpperCase(), x + 29, y + 10, {
          width: w - 36,
          lineBreak: false,
          ellipsis: true,
        });
    });
    y += 28 + 8;
  }
  return y + 8;
}

// ───────────────────────────── Bitácora de trayecto ─────────────────────────────

function bitacora(
  doc: Doc,
  d: DatosTrazabilidad,
  y: number,
  primario: string,
  acento: string,
): number {
  y = seccion(doc, 'Bitácora de trayecto', y, acento, primario);
  const cols = { n: 24, hora: 56, check: 64, gps: 118 };
  const wDetalle = ANCHO - cols.n - cols.hora - cols.check - cols.gps;
  const x0 = M;
  const xHora = x0 + cols.n;
  const xDetalle = xHora + cols.hora;
  const xCheck = xDetalle + wDetalle;
  const xGps = xCheck + cols.check;

  const encabezado = (yy: number) => {
    doc.rect(M, yy, ANCHO, 20).fill(primario);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5);
    doc.text('#', x0, yy + 7, {
      width: cols.n,
      align: 'center',
      lineBreak: false,
    });
    doc.text('HORA', xHora, yy + 7, {
      width: cols.hora,
      align: 'center',
      lineBreak: false,
    });
    doc.text('DETALLE', xDetalle + 6, yy + 7, {
      width: wDetalle - 12,
      align: 'center',
      lineBreak: false,
    });
    doc.text('MARCACIÓN', xCheck, yy + 7, {
      width: cols.check,
      align: 'center',
      lineBreak: false,
    });
    doc.text('COORDENADAS GPS', xGps, yy + 7, {
      width: cols.gps,
      align: 'center',
      lineBreak: false,
    });
    return yy + 20;
  };

  // Qué significa cada icono (va arriba de la tabla para no quedar sola en otra hoja).
  y = asegurar(doc, y, 16 + 20 + 30);
  const leyenda: [Exclude<CheckBitacora, null>, string][] = [
    ['OK', 'Marcación cumplida'],
    ['TARDIA', 'Fuera de la tolerancia'],
    ['ALERTA', 'Carga alterada'],
  ];
  if (d.incluirNoRealizadas) leyenda.push(['NO_REALIZADA', 'No realizada']);
  let lx = M;
  for (const [tipo, texto] of leyenda) {
    icono(doc, lx + 5, y + 5, tipo, 5);
    doc
      .fillColor(GRIS)
      .font('Helvetica')
      .fontSize(7.5)
      .text(texto, lx + 14, y + 2, { lineBreak: false });
    lx += 14 + doc.widthOfString(texto) + 16;
  }
  y += 18;

  y = asegurar(doc, y, 20 + 30);
  y = encabezado(y);
  if (d.filas.length === 0) {
    doc.rect(M, y, ANCHO, 30).lineWidth(0.5).strokeColor(LINEA).stroke();
    doc
      .fillColor(GRIS)
      .font('Helvetica-Oblique')
      .fontSize(9)
      .text('No hay registros en el trayecto.', M, y + 10, {
        width: ANCHO,
        align: 'center',
        lineBreak: false,
      });
    return y + 30 + 18;
  }
  const base = d.viaje.salidaEn ?? d.viaje.creadoEn;
  d.filas.forEach((f, i) => {
    doc.font('Helvetica').fontSize(8.5);
    const alto = Math.max(
      28,
      doc.heightOfString(f.detalle, { width: wDetalle - 14 }) + 14,
    );
    if (y + alto > H - PIE) {
      doc.addPage();
      y = encabezado(TOPE);
    }
    const fondo =
      f.check === 'NO_REALIZADA'
        ? '#fef2f2'
        : f.resaltar
          ? '#fffbeb'
          : i % 2 === 1
            ? '#f9fafb'
            : '#ffffff';
    doc.rect(M, y, ANCHO, alto).fill(fondo);
    doc.rect(M, y, ANCHO, alto).lineWidth(0.4).strokeColor(LINEA).stroke();
    doc
      .fillColor(f.check === 'NO_REALIZADA' ? '#b91c1c' : TEXTO)
      .font('Helvetica')
      .fontSize(8.5);
    doc.text(String(f.n), x0, y + alto / 2 - 4, {
      width: cols.n,
      align: 'center',
      lineBreak: false,
    });
    doc.text(horaDeBitacora(f.en, base), xHora, y + alto / 2 - 4, {
      width: cols.hora,
      align: 'center',
      lineBreak: false,
    });
    doc
      .fillColor(f.check === 'NO_REALIZADA' ? '#b91c1c' : TEXTO)
      .text(f.detalle, xDetalle + 7, y + 7, { width: wDetalle - 14 });
    if (f.check) icono(doc, xCheck + cols.check / 2, y + alto / 2, f.check);
    if (f.lat !== null && f.lng !== null) {
      const l1 = `${f.lat.toFixed(6)},`;
      const l2 = f.lng.toFixed(6);
      doc.fillColor(AZUL_ENLACE).font('Helvetica').fontSize(7.5);
      doc.text(l1, xGps, y + alto / 2 - 9, {
        width: cols.gps,
        align: 'center',
        lineBreak: false,
        underline: true,
      });
      doc.text(l2, xGps, y + alto / 2 + 1, {
        width: cols.gps,
        align: 'center',
        lineBreak: false,
        underline: true,
      });
      doc.link(
        xGps + 10,
        y + alto / 2 - 10,
        cols.gps - 20,
        21,
        enlaceOsmPunto(f.lat, f.lng),
      );
    } else {
      doc
        .fillColor(GRIS_CLARO)
        .font('Helvetica')
        .fontSize(8)
        .text('—', xGps, y + alto / 2 - 4, {
          width: cols.gps,
          align: 'center',
          lineBreak: false,
        });
    }
    y += alto;
  });

  return y + 14;
}

// ───────────────────────────── Anexo fotográfico ─────────────────────────────

function anexoFotografico(
  doc: Doc,
  d: DatosTrazabilidad,
  y: number,
  primario: string,
  acento: string,
): number {
  const mostradas = d.fotos.length;
  const derecha =
    d.totalFotos > mostradas
      ? `Se muestran ${mostradas} de ${d.totalFotos} fotografías · Evidencias en ruta`
      : `${mostradas} fotografía${mostradas === 1 ? '' : 's'} · Evidencias en ruta`;
  y = seccion(doc, 'Anexo fotográfico', y, acento, primario, derecha);
  if (mostradas === 0) {
    doc
      .roundedRect(M, y, ANCHO, 34, 4)
      .lineWidth(0.5)
      .strokeColor(LINEA)
      .stroke();
    doc
      .fillColor(GRIS)
      .font('Helvetica-Oblique')
      .fontSize(9)
      .text('Este servicio no tiene fotografías.', M, y + 12, {
        width: ANCHO,
        align: 'center',
        lineBreak: false,
      });
    return y + 34 + 14;
  }
  const gap = 14;
  const w = (ANCHO - gap) / 2;
  const altoImg = 150;
  const alto = altoImg + 40;
  for (let i = 0; i < mostradas; i += 2) {
    y = asegurar(doc, y, alto);
    d.fotos.slice(i, i + 2).forEach((f, j) => {
      const x = M + j * (w + gap);
      doc.roundedRect(x, y, w, alto, 4).fill('#ffffff');
      doc
        .roundedRect(x, y, w, alto, 4)
        .lineWidth(0.6)
        .strokeColor(LINEA)
        .stroke();
      doc.rect(x + 2, y + 2, w - 4, altoImg).fill('#111827');
      try {
        doc.image(f.buffer, x + 2, y + 2, {
          fit: [w - 4, altoImg],
          align: 'center',
          valign: 'center',
        });
      } catch {
        doc
          .fillColor(GRIS_CLARO)
          .font('Helvetica')
          .fontSize(8)
          .text('Foto no disponible', x + 2, y + altoImg / 2, {
            width: w - 4,
            align: 'center',
            lineBreak: false,
          });
      }
      doc
        .fillColor(TEXTO)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(
          `Foto ${i + j + 1} · ${horaSegundos(f.tomadaEn)}`,
          x + 10,
          y + altoImg + 9,
          { lineBreak: false },
        );
      if (f.lat !== null && f.lng !== null) {
        const t = 'Ver mapa';
        doc.fillColor(AZUL_ENLACE).font('Helvetica').fontSize(8.5);
        const tw = doc.widthOfString(t);
        doc.text(t, x + w - 10 - tw, y + altoImg + 9, {
          width: tw + 2,
          lineBreak: false,
          underline: true,
        });
        doc.link(
          x + w - 10 - tw,
          y + altoImg + 7,
          tw,
          12,
          enlaceOsmPunto(f.lat, f.lng),
        );
      }
      if (f.detalle) {
        doc
          .fillColor(GRIS)
          .font('Helvetica')
          .fontSize(7.5)
          .text(f.detalle, x + 10, y + altoImg + 23, {
            width: w - 20,
            lineBreak: false,
            ellipsis: true,
          });
      }
    });
    y += alto + 12;
  }
  return y;
}

// ───────────────────────────── Mapa de marcaciones GPS ─────────────────────────────

const LEYENDA: [GrupoColorMapa, string, string][] = [
  ['inicio', 'Inicio', 'azul'],
  ['automatica', 'Automáticas', 'celeste'],
  ['cumplida', 'Cumplidas', 'verde'],
  ['alerta', 'Alertas', 'amarillo'],
  ['paradaNoAutorizada', 'Paradas no autorizadas', 'coral'],
  ['fin', 'Fin', 'violeta'],
];

function paginaMapa(
  doc: Doc,
  d: DatosTrazabilidad,
  primario: string,
  acento: string,
) {
  doc.addPage();
  let y = seccion(
    doc,
    'Mapa de marcaciones GPS',
    TOPE,
    acento,
    primario,
    undefined,
  );
  const puntos = d.mapa.puntos;
  doc
    .fillColor(GRIS)
    .font('Helvetica')
    .fontSize(8)
    .text(
      `${puntos.length} ubicaciones con GPS válido · Recorrido en orden cronológico`,
      M,
      y - 19,
      { width: ANCHO, align: 'right', lineBreak: false },
    );

  const fx = M;
  const fy = y;
  const fw = ANCHO;
  const fh = ALTO_MAPA_PDF;
  doc.roundedRect(fx, fy, fw, fh, 6).fill('#f8fafc');

  if (puntos.length === 0) {
    doc
      .fillColor(GRIS)
      .font('Helvetica-Oblique')
      .fontSize(10)
      .text(
        'Este servicio no tiene ubicaciones GPS registradas.',
        fx,
        fy + fh / 2 - 6,
        { width: fw, align: 'center', lineBreak: false },
      );
  } else {
    const base = d.mapa.base ?? null;
    const latCentro = (Math.min(...puntos.map((p) => p.lat)) + Math.max(...puntos.map((p) => p.lat))) / 2;
    // Con mapa base los puntos se ubican con la proyección de las teselas (Web Mercator); sin él, la esquemática de siempre.
    const proy = base
      ? {
          xy: puntos.map((p) => {
            const w = mundoPx(p.lat, p.lng, base.z);
            return { x: (w.x - base.x0) * base.k, y: (w.y - base.y0) * base.k };
          }),
          metrosPorUnidad: metrosPorPx(latCentro, base.z) / base.k,
        }
      : proyectar(puntos, { ancho: fw, alto: fh, margen: 42 });
    const pos = proy.xy.map((p) => ({ x: fx + p.x, y: fy + p.y }));

    doc.save();
    doc.roundedRect(fx, fy, fw, fh, 6).clip();

    // Calles de OpenStreetMap de fondo.
    if (base) {
      for (const t of base.imagenes) {
        const tx = fx + (t.x * TESELA_PX - base.x0) * base.k;
        const ty = fy + (t.y * TESELA_PX - base.y0) * base.k;
        try {
          doc.image(t.img, tx, ty, { width: TESELA_PX * base.k, height: TESELA_PX * base.k });
        } catch {
          // una tesela dañada deja ese cuadro en blanco; el resto del mapa sale igual
        }
      }
    }

    // Cuadrícula (solo sin mapa base): cada «paso» metros, la misma distancia de la barra de escala.
    const paso = pasoAgradable(fw * 0.28 * proy.metrosPorUnidad);
    const pasoPx = paso / proy.metrosPorUnidad;
    const cx = fx + fw / 2;
    const cy = fy + fh / 2;
    doc.lineWidth(0.4).strokeColor('#e2e8f0');
    if (!base) for (let k = -Math.ceil(fw / pasoPx); k <= Math.ceil(fw / pasoPx); k++) {
      const x = cx + k * pasoPx;
      if (x >= fx && x <= fx + fw)
        doc
          .moveTo(x, fy)
          .lineTo(x, fy + fh)
          .stroke();
    }
    if (!base) for (let k = -Math.ceil(fh / pasoPx); k <= Math.ceil(fh / pasoPx); k++) {
      const yy = cy + k * pasoPx;
      if (yy >= fy && yy <= fy + fh)
        doc
          .moveTo(fx, yy)
          .lineTo(fx + fw, yy)
          .stroke();
    }

    // Recorrido en orden.
    if (pos.length > 1) {
      doc
        .lineWidth(2)
        .lineCap('round')
        .lineJoin('round')
        .strokeColor('#64748b')
        .opacity(0.75);
      doc.moveTo(pos[0].x, pos[0].y);
      for (let i = 1; i < pos.length; i++) doc.lineTo(pos[i].x, pos[i].y);
      doc.stroke();
      doc.opacity(1);
    }

    // Marcadores: primero los automáticos (chicos), luego lo demás, y al final inicio y fin encima de todo.
    const dibujar = (indice: number, radio: number) => {
      const p = pos[indice];
      const grupo = grupoColor(puntos[indice].clase);
      doc.circle(p.x, p.y, radio + 1.4).fill('#ffffff');
      doc.circle(p.x, p.y, radio).fill(COLORES_MAPA[grupo]);
    };
    puntos.forEach((p, i) => {
      if (p.clase === 'AUTO') dibujar(i, 2.6);
    });
    puntos.forEach((p, i) => {
      if (p.clase !== 'AUTO' && p.clase !== 'INICIO' && p.clase !== 'FIN')
        dibujar(i, 5);
    });
    puntos.forEach((p, i) => {
      if (p.clase === 'INICIO' || p.clase === 'FIN') dibujar(i, 6.5);
    });

    // Norte (arriba a la derecha) y escala (abajo a la derecha).
    const nx = fx + fw - 28;
    const ny = fy + 20;
    doc
      .polygon([nx, ny], [nx - 5, ny + 16], [nx, ny + 12], [nx + 5, ny + 16])
      .fill('#475569');
    doc
      .fillColor('#475569')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text('N', nx - 5, ny + 18, {
        width: 10,
        align: 'center',
        lineBreak: false,
      });
    const sx = fx + fw - 16 - pasoPx;
    const sy = fy + fh - 22;
    doc.lineWidth(1.4).strokeColor('#334155').lineCap('butt');
    doc
      .moveTo(sx, sy - 4)
      .lineTo(sx, sy)
      .lineTo(sx + pasoPx, sy)
      .lineTo(sx + pasoPx, sy - 4)
      .stroke();
    doc
      .fillColor('#334155')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(etiquetaDistancia(paso), sx, sy + 4, {
        width: pasoPx,
        align: 'center',
        lineBreak: false,
      });
    if (base) {
      // Atribución exigida por OpenStreetMap, sobre un fondo blanco para que se lea.
      const atrib = '© colaboradores de OpenStreetMap';
      doc.font('Helvetica').fontSize(7);
      const wa = doc.widthOfString(atrib) + 10;
      doc.rect(fx, fy + fh - 14, wa, 14).fillOpacity(0.85).fill('#ffffff').fillOpacity(1);
      doc.fillColor('#334155').text(atrib, fx + 5, fy + fh - 10.5, { lineBreak: false });
    } else {
      doc
        .fillColor(GRIS_CLARO)
        .font('Helvetica')
        .fontSize(7)
        .text(
          `Cuadrícula: ${etiquetaDistancia(paso)} · esquema sin mapa base`,
          fx + 12,
          fy + fh - 17,
          { lineBreak: false },
        );
    }
    doc.restore();
  }
  doc.roundedRect(fx, fy, fw, fh, 6).lineWidth(0.8).strokeColor(LINEA).stroke();
  y = fy + fh + 14;

  // Referencias del mapa.
  const cuenta = new Map<GrupoColorMapa, number>();
  for (const p of puntos)
    cuenta.set(grupoColor(p.clase), (cuenta.get(grupoColor(p.clase)) ?? 0) + 1);
  const leyenda = [...LEYENDA];
  const hayOtros = (cuenta.get('otro') ?? 0) > 0;
  const alto = 76;
  doc
    .roundedRect(M + 8, y, ANCHO - 16, alto, 6)
    .lineWidth(0.6)
    .strokeColor(LINEA)
    .stroke();
  doc
    .fillColor(TEXTO)
    .font('Helvetica-Bold')
    .fontSize(8)
    .text('REFERENCIAS DEL MAPA', M + 24, y + 11, { lineBreak: false });
  const km = distanciaRecorridaM(d.mapa.puntos);
  doc
    .fillColor(GRIS)
    .font('Helvetica')
    .fontSize(7.5)
    .text(
      `Los marcadores representan las coordenadas GPS registradas durante el servicio${km >= 50 ? ` (recorrido aproximado: ${etiquetaDistancia(Math.round(km / 10) * 10)})` : ''}.`,
      M + 24,
      y + 25,
      { width: ANCHO - 48, lineBreak: false },
    );
  let lx = M + 24;
  let ly = y + 44;
  const items: [GrupoColorMapa, string][] = leyenda.map(
    ([g, nombre, color]) => [g, `${nombre}: ${color}`],
  );
  if (hayOtros) items.push(['otro', 'Otros registros: gris']);
  doc.font('Helvetica').fontSize(7.5);
  for (const [grupo, texto] of items) {
    const n = cuenta.get(grupo) ?? 0;
    const etiqueta = n > 0 ? `${texto} (${n})` : texto;
    const anchoItem = 14 + doc.widthOfString(etiqueta) + 18;
    if (lx + anchoItem > M + ANCHO - 16) {
      lx = M + 24;
      ly += 14;
    }
    doc.circle(lx + 4, ly + 4, 3.5).fill(COLORES_MAPA[grupo]);
    doc.fillColor(TEXTO).text(etiqueta, lx + 12, ly + 1, { lineBreak: false });
    lx += anchoItem;
  }
  y += alto + 14;

  // Enlace al mapa interactivo (solo un enlace: el servidor no descarga mapas).
  const caja = cajaDe(puntos);
  if (caja) {
    const enlace = enlaceOsmRecorrido(caja);
    doc.fillColor(GRIS).font('Helvetica').fontSize(8);
    const prefijo = 'Ver en mapa interactivo: ';
    doc.text(prefijo, M, y, { lineBreak: false });
    const px = M + doc.widthOfString(prefijo);
    doc.fillColor(AZUL_ENLACE).text(enlace, px, y, {
      width: doc.widthOfString(enlace) + 2,
      lineBreak: false,
      underline: true,
    });
    doc.link(px, y - 1, doc.widthOfString(enlace), 11, enlace);
    y += 16;
  }
  doc
    .fillColor(GRIS_CLARO)
    .font('Helvetica')
    .fontSize(7.5)
    .text(
      'Mapa base y datos de ubicación © colaboradores de OpenStreetMap (el enlace abre el mapa interactivo).',
      M,
      y,
      { width: ANCHO, align: 'center', lineBreak: false },
    );
}

// ───────────────────────────── Documento ─────────────────────────────

export function generarPdfTrazabilidad(d: DatosTrazabilidad): Promise<Buffer> {
  const primario = esHex(d.empresa.colorPrimario)
    ? d.empresa.colorPrimario
    : '#100f31';
  const acento = esHex(d.empresa.colorAcento)
    ? d.empresa.colorAcento
    : '#ee3d1d';
  return new Promise((resolve, reject) => {
    const doc = new (PDFDocument as any)({
      size: 'LETTER',
      // Margen inferior mínimo: el pie se escribe en el borde y no debe provocar una hoja nueva.
      margins: { top: M, left: M, right: M, bottom: 8 },
      bufferPages: true,
      info: { Title: `Reporte de trazabilidad ${d.viaje.numeroGuia}` },
    });
    const trozos: Buffer[] = [];
    doc.on('data', (c: Buffer) => trozos.push(c));
    doc.on('end', () => resolve(Buffer.concat(trozos)));
    doc.on('error', reject);
    try {
      // La cabecera de la primera hoja ocupa hasta la y=100 (con la línea de control); se pinta al final junto al pie
      // porque necesita el total de hojas.
      let y = cifras(doc, d, 108, primario);
      y = detalle(doc, d, y, primario, acento);
      y = recursos(doc, d, y, primario, acento);
      y = custodios(doc, d, y, primario, acento);
      y = bitacora(doc, d, y, primario, acento);
      anexoFotografico(doc, d, y, primario, acento);
      paginaMapa(doc, d, primario, acento);
      pies(doc, d, primario);
      doc.end();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
