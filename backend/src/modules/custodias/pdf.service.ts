import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import * as path from 'path';
import type { CampoGuia, RutaConPuntos } from './custodias-config.service';
import type {
  GuiaContenedor,
  GuiaCustodia,
  GuiaEtiqueta,
  RefCustodio,
  ValorCampo,
} from './custodia-guia.types';
import type { MomentoFirmaEfectivo } from './custodias-firma-tipo.util';
import { agruparSellosPorContenedor, sellosEfectivos } from './custodias-sellos.util';
import { etiquetaEstadoViaje } from './custodias-estado-etiqueta.util';
import { recursosDelViaje } from './custodias-recursos.util';
import { personaACargo } from './custodias-dispositivos.service';
import { etiquetaACargo } from './custodias-campo-seguridad.util';
import { lineasSalida } from './custodias-direcciones.util';
import { enlaceOsmPunto } from './custodias-trazabilidad.util';
import { ETIQUETA_FASE_FOTO, FASES_FOTO, faseDeFoto } from './custodias-fotos-fase.util';

const NAVY = '#100f31';
const ORANGE = '#ee3d1d';
const TEXTO = '#1f2937';
const GRIS = '#6b7280';
const LINEA = '#d1d5db';
const FONDO = '#f3f4f6';

const ESTADO_LABELS: Record<string, string> = {
  EN_CAMINO: 'EN CAMINO',
  LLEGO: 'LLEGÓ',
};
const ESTADO_COLORES: Record<string, string> = {
  LISTO_PARA_CUSTODIAR: '#b7791f',
  EN_CAMINO: '#2b6cb0',
  LLEGO: '#2f855a',
};
const TIPO_LABELS: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };

/** Lo que el PDF necesita además del viaje (campos configurados, ruta con puntos y cuándo firma el cliente). */
export interface ContextoPdf {
  campos: CampoGuia[];
  ruta: RutaConPuntos | null;
  /** «NINGUNA» = este servicio no lleva firma del cliente. */
  firmaMomento: MomentoFirmaEfectivo | null;
  /** Lo que pasó en campo (Fase 2): el recorrido, las firmas con su imagen y las fotos (miniaturas). */
  campo?: CampoPdf | null;
  /** Control de documentos (BASC/ISO): «Código: FOR-SC-119 · Versión 02 · Vigente desde 01/03/2026». Null = no se imprime. */
  control?: string | null;
  /** «RUC: …», «Cédula: …» o «RUC: no registrado»; va debajo del nombre del cliente. */
  clienteIdentificacion?: string;
  /** Punto del mapa de la dirección de salida del viaje. */
  salidaPunto?: { lat: number | null; lng: number | null } | null;
}

export interface CampoPdf {
  eventos: {
    tipo: string;
    puntoId: number | null;
    puntoNombre: string | null;
    novedadTipo: string | null;
    texto: string | null;
    ocurridoEn: Date;
    /** GPS del momento en que se hizo el registro (si el celular lo dio). */
    lat?: number | null;
    lng?: number | null;
    /** {motivo, autorizada} en las paradas; {intacta} en las marcaciones. */
    datos?: unknown;
  }[];
  firmas: { momento: string; nombre: string; cedula: string; cargo?: string; firmadaEn: Date; imagen: Buffer | null }[];
  /** Hasta 24 miniaturas; `totalFotos` es cuántas tiene el viaje en total. */
  fotos: { momento: string; etiqueta: string | null; puntoNombre: string | null; tomadaEn: Date; miniatura: Buffer }[];
  totalFotos: number;
}

const MOMENTO_FOTO_LABELS: Record<string, string> = {
  SALIDA: 'Salida',
  PUNTO: 'Punto de control',
  LLEGADA: 'Llegada',
  NOVEDAD: 'Novedad',
  LIBRE: 'Foto',
  SELLO: 'Sello',
  MARCACION: 'Marcación',
  CARGA: 'Carga',
};
const NOVEDAD_LABELS: Record<string, string> = {
  TRAFICO: 'Tráfico',
  RETEN: 'Retén',
  DESVIO: 'Desvío',
  AVERIA: 'Avería',
  ACCIDENTE: 'Accidente',
  OTRO: 'Otra novedad',
  PARADA: 'Parada',
};
/** Cuántas fotos entran en el PDF; el resto se ve en el enlace del correo. */
export const MAX_FOTOS_PDF = 24;

// Logo de Gemeseg (versión para fondo blanco). Va dentro del código (src/assets, que Nest copia a dist al
// compilar) porque el servidor no tiene la carpeta del frontend.
const LOGO_PATH = path.join(__dirname, '..', '..', 'assets', 'logo-gemeseg.png');
function leerLogo(): Buffer | null {
  try {
    return fs.readFileSync(LOGO_PATH);
  } catch {
    return null; // sin logo la orden se arma igual, solo con el texto
  }
}

// Las fechas se guardan como instante (UTC); en la orden se imprimen en hora de Ecuador (UTC-5).
// Antes se imprimía la hora UTC y salía 5 horas adelantada.
function formatFechaHoraEC(date?: Date | string | null): string {
  if (!date) return '—';
  const d = new Date(new Date(date).getTime() - 5 * 3600 * 1000);
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${dos(d.getUTCDate())}/${dos(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}`;
}

// «24/11 14:35» en hora de Ecuador, para la columna de hora del detalle de ruta.
function formatDiaHoraCortaEC(date?: Date | string | null): string {
  if (!date) return '';
  const d = new Date(new Date(date).getTime() - 5 * 3600 * 1000);
  if (Number.isNaN(d.getTime())) return '';
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${dos(d.getUTCDate())}/${dos(d.getUTCMonth() + 1)} ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}`;
}

const M = 40; // margen
const PIE = 62; // alto reservado abajo para el pie de página

/** Si lo que sigue no cabe en la hoja, pasa a la siguiente. Devuelve la y donde seguir. */
function asegurar(doc: any, y: number, alto: number): number {
  if (y + alto > doc.page.height - PIE) {
    doc.addPage();
    return M;
  }
  return y;
}

/** Título de sección: franja gris con el nombre; devuelve la y donde empieza el contenido. */
function seccion(doc: any, titulo: string, y: number): number {
  y = asegurar(doc, y, 60);
  const w = doc.page.width - 2 * M;
  doc.rect(M, y, w, 18).fill(FONDO);
  doc.rect(M, y, 3, 18).fill(ORANGE);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text(titulo.toUpperCase(), M + 10, y + 5, { width: w - 16 });
  return y + 18 + 8;
}

/** Un dato (etiqueta chica + valor); devuelve la altura que ocupó. */
function dato(doc: any, etiqueta: string, valor: string, x: number, y: number, w: number): number {
  doc.fillColor(GRIS).font('Helvetica').fontSize(7).text(etiqueta.toUpperCase(), x, y, { width: w });
  doc.fillColor(TEXTO).font('Helvetica-Bold').fontSize(10);
  const texto = valor && valor.trim() ? valor : '—';
  doc.text(texto, x, y + 10, { width: w });
  return 10 + doc.heightOfString(texto, { width: w }) + 8;
}

/** Fila de datos en columnas iguales; devuelve la y siguiente. */
function fila(doc: any, datos: [string, string][], y: number): number {
  const w = doc.page.width - 2 * M;
  const gap = 14;
  const colW = (w - gap * (datos.length - 1)) / datos.length;
  // Se mide primero para no partir una fila entre dos hojas.
  let alto = 0;
  doc.font('Helvetica-Bold').fontSize(10);
  datos.forEach(([, v]) => {
    alto = Math.max(alto, 10 + doc.heightOfString(v && v.trim() ? v : '—', { width: colW }) + 8);
  });
  y = asegurar(doc, y, alto);
  datos.forEach(([e, v], i) => {
    dato(doc, e, v, M + i * (colW + gap), y, colW);
  });
  return y + alto;
}

/** Varias filas de datos de a `porFila` columnas. */
function datosEnFilas(doc: any, datos: [string, string][], porFila: number, y: number): number {
  for (let i = 0; i < datos.length; i += porFila) {
    y = fila(doc, datos.slice(i, i + porFila), y);
  }
  return y;
}

interface ColumnaTabla {
  titulo: string;
  ancho: number;
}

/**
 * Tabla con borde fino: encabezado gris (se repite si la tabla pasa a otra hoja) y filas de alto según su
 * contenido (`altoMinimo` para dejar espacio de escribir a mano). Devuelve la y siguiente.
 */
function tabla(
  doc: any,
  y: number,
  columnas: ColumnaTabla[],
  filas: string[][],
  opciones: { altoMinimo?: number; primeraEtiqueta?: boolean; tamano?: number } = {},
): number {
  const tamano = opciones.tamano ?? 8.5;
  const pad = 4;
  const ancho = columnas.reduce((s, c) => s + c.ancho, 0);
  const altoEncabezado = 16;

  const encabezado = (yy: number) => {
    doc.rect(M, yy, ancho, altoEncabezado).fill(FONDO);
    let x = M;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7.5);
    for (const c of columnas) {
      doc.text(c.titulo.toUpperCase(), x + pad, yy + 5, { width: c.ancho - 2 * pad, lineBreak: false, ellipsis: true });
      x += c.ancho;
    }
    doc.rect(M, yy, ancho, altoEncabezado).lineWidth(0.5).strokeColor(LINEA).stroke();
    return yy + altoEncabezado;
  };

  y = asegurar(doc, y, altoEncabezado + (opciones.altoMinimo ?? 18));
  y = encabezado(y);

  for (const celdas of filas) {
    let alto = opciones.altoMinimo ?? 18;
    columnas.forEach((c, i) => {
      doc.font(i === 0 && opciones.primeraEtiqueta ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamano);
      alto = Math.max(alto, doc.heightOfString(celdas[i] ?? '', { width: c.ancho - 2 * pad }) + 2 * pad + 1);
    });
    if (y + alto > doc.page.height - PIE) {
      doc.addPage();
      y = encabezado(M);
    }
    let x = M;
    columnas.forEach((c, i) => {
      if (i === 0 && opciones.primeraEtiqueta) doc.rect(x, y, c.ancho, alto).fill('#fafafa');
      doc
        .fillColor(i === 0 && opciones.primeraEtiqueta ? GRIS : TEXTO)
        .font(i === 0 && opciones.primeraEtiqueta ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(tamano)
        .text(celdas[i] ?? '', x + pad, y + pad, { width: c.ancho - 2 * pad });
      doc.rect(x, y, c.ancho, alto).lineWidth(0.5).strokeColor(LINEA).stroke();
      x += c.ancho;
    });
    y += alto;
  }
  return y + 10;
}

/** Valor de un campo configurable, listo para imprimir. */
function textoValor(v: ValorCampo | undefined, tipo: string): string {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (tipo === 'FECHA' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const [a, m, d] = v.slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
  }
  return String(v);
}

interface CampoImprimible {
  id: string;
  nombre: string;
  tipo: string;
  esSello: boolean;
  orden: number;
}

/**
 * Los campos de un bloque que salen en el PDF. Se usa la foto que el viaje guardó (`guia.etiquetas`) para que un
 * viaje viejo se lea igual aunque luego se renombre u oculte el campo; si el viaje no la tiene, el campo vigente.
 * Salen los campos activos que aplican al tipo (aunque estén vacíos, para llenarlos a mano) y los que el viaje ya
 * trae con valor.
 */
function camposDeBloque(
  bloque: string,
  tipo: string,
  campos: CampoGuia[],
  etiquetas: Record<string, GuiaEtiqueta>,
  conValor: Set<string>,
): CampoImprimible[] {
  const salida: CampoImprimible[] = [];
  const ids = new Set<string>();
  for (const c of campos) {
    const id = String(c.id);
    const aplica = c.bloque === bloque && (c.tipoServicio === tipo || c.tipoServicio === 'TODOS');
    if ((c.activo && aplica) || (conValor.has(id) && etiquetas[id]?.bloque === bloque)) ids.add(id);
  }
  // Un campo que el viaje usó y ya no está en la lista (no debería pasar: «borrar» solo desactiva).
  for (const id of conValor) if (etiquetas[id]?.bloque === bloque) ids.add(id);
  for (const id of ids) {
    const foto = etiquetas[id];
    const vivo = campos.find((c) => String(c.id) === id);
    const fuente = foto ?? (vivo ? { nombre: vivo.nombre, tipo: vivo.tipo, bloque: vivo.bloque, enPdf: vivo.enPdf, esSello: vivo.esSello, orden: vivo.orden } : null);
    if (!fuente || !fuente.enPdf) continue;
    salida.push({ id, nombre: fuente.nombre, tipo: fuente.tipo, esSello: fuente.esSello, orden: fuente.orden });
  }
  return salida.sort((a, b) => a.orden - b.orden || Number(a.id) - Number(b.id));
}

function clavesConValor(registros: (Record<string, ValorCampo> | undefined)[]): Set<string> {
  const s = new Set<string>();
  for (const r of registros) {
    for (const [k, v] of Object.entries(r ?? {})) {
      if (v !== null && v !== undefined && v !== '') s.add(k);
    }
  }
  return s;
}

@Injectable()
export class PdfService {
  async generarPdfOrdenCustodia(custodia: any, contexto?: Partial<ContextoPdf>): Promise<Buffer> {
    const campos = contexto?.campos ?? [];
    const ruta = contexto?.ruta ?? null;
    const firmaMomento: MomentoFirmaEfectivo = contexto?.firmaMomento ?? 'LLEGADA';
    const campoPdf = contexto?.campo ?? null;
    const guia: GuiaCustodia =
      custodia.guia && typeof custodia.guia === 'object' && !Array.isArray(custodia.guia) ? custodia.guia : {};
    const etiquetas = guia.etiquetas ?? {};
    const tipo: string = custodia.tipoCustodia;

    return new Promise((resolve, reject) => {
      const doc = new (PDFDocument as any)({
        margin: M,
        size: 'LETTER',
        bufferPages: true,
        info: { Title: `Orden de custodia ${custodia.numeroGuia}` },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const ancho = doc.page.width - 2 * M;

      // ── 1. Encabezado: logo a la izquierda; título, guía y estado a la derecha ──
      const logo = leerLogo();
      if (logo) {
        doc.image(logo, M, 36, { width: 150 });
      } else {
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(20).text('GEMESEG', M, 40);
      }
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(17).text('ORDEN DE CUSTODIA', M, 36, { width: ancho, align: 'right' });
      doc.fillColor(GRIS).font('Helvetica').fontSize(8).text('N.º DE GUÍA', M, 60, { width: ancho, align: 'right' });
      doc.fillColor(TEXTO).font('Helvetica-Bold').fontSize(13).text(String(custodia.numeroGuia || '—'), M, 69, { width: ancho, align: 'right' });

      // «Programado · sale HH:MM» o «Listo para salir» según la hora de salida (la misma etiqueta de la pantalla).
      const estado =
        custodia.estado === 'LISTO_PARA_CUSTODIAR'
          ? etiquetaEstadoViaje(custodia.estado, custodia.fechaHoraSalida).texto.toUpperCase()
          : ESTADO_LABELS[custodia.estado] || custodia.estado;
      const color = ESTADO_COLORES[custodia.estado] || GRIS;
      doc.font('Helvetica-Bold').fontSize(8);
      const pillW = doc.widthOfString(estado) + 18;
      const pillX = M + ancho - pillW;
      doc.roundedRect(pillX, 88, pillW, 16, 8).fill(color);
      doc.fillColor('#ffffff').text(estado, pillX, 93, { width: pillW, align: 'center', lineBreak: false });

      // Número de guía o pedido del propio cliente, junto al número de guía automático.
      const guiaCliente = typeof guia.numeroGuiaCliente === 'string' ? guia.numeroGuiaCliente.trim() : '';
      if (guiaCliente) {
        doc
          .fillColor(GRIS)
          .font('Helvetica-Bold')
          .fontSize(8)
          .text(`N.º DE GUÍA DEL CLIENTE: ${guiaCliente}`, M + 160, 93, {
            width: pillX - (M + 160) - 10,
            align: 'right',
            lineBreak: false,
          });
      }

      doc.moveTo(M, 112).lineTo(M + ancho, 112).lineWidth(2).strokeColor(ORANGE).stroke();

      // Código, versión y vigencia del documento (control BASC/ISO), solo si la empresa lo configuró.
      const control = (contexto?.control ?? '').trim();
      if (control) {
        doc.fillColor(GRIS).font('Helvetica').fontSize(7.5).text(control, M, 117, { width: ancho, align: 'right', lineBreak: false });
      }

      // ── 2. Datos generales ──
      let y = seccion(doc, 'Datos generales', control ? 134 : 124);
      const contacto = guia.contactoSitio;
      y = datosEnFilas(
        doc,
        [
          ['Tipo de custodia', TIPO_LABELS[tipo] || tipo],
          ['Cliente', [custodia.cliente, contexto?.clienteIdentificacion].filter(Boolean).join('\n')],
          [
            'Contacto en sitio',
            contacto ? [contacto.nombre, contacto.telefono].filter(Boolean).join(' · ') : '',
          ],
          ['Salida (fecha y hora)', formatFechaHoraEC(custodia.fechaHoraSalida)],
          ['Ciudad de salida', custodia.ciudadSalida],
          ['Dirección de salida', custodia.direccionSalida],
          ['Llegada (fecha y hora)', formatFechaHoraEC(custodia.fechaHoraLlegada)],
          // Si aún no se conoce el destino, la guía lo dice en lugar de dejar un guion.
          ['Ciudad de llegada', (custodia.ciudadLlegada ?? '').trim() || 'Por definir'],
          ['Dirección de llegada', (custodia.direccionLlegada ?? '').trim() || 'Por definir'],
          ['Ruta', ruta?.nombre ?? ''],
        ],
        3,
        y,
      );
      // Coordenadas de la salida, en pequeño y con enlace al mapa: el punto fijado y, aparte, dónde marcó el celular.
      const marcada = (campoPdf?.eventos ?? []).find((e) => e.tipo === 'SALIDA' && e.lat != null && e.lng != null);
      for (const linea of lineasSalida(custodia.direccionSalida, contexto?.salidaPunto, marcada)) {
        y = asegurar(doc, y, 12);
        doc.fillColor(GRIS).font('Helvetica').fontSize(7.5).text(`${linea.texto}  (ver en el mapa)`, M, y, {
          width: ancho,
          lineBreak: false,
          link: enlaceOsmPunto(linea.lat, linea.lng),
        });
        y += 11;
      }
      const generales = camposDeBloque('GENERAL', tipo, campos, etiquetas, clavesConValor([guia.campos]));
      if (generales.length) {
        y = datosEnFilas(
          doc,
          generales.map((c) => [c.nombre, textoValor(guia.campos?.[c.id], c.tipo)] as [string, string]),
          3,
          y,
        );
      }

      // ── 2b. Recursos asignados (M-090): arriba el chofer y el vehículo; abajo los custodios tripulantes y,
      // debajo, el custodio de cabina. Cada persona sale UNA vez (el de cabina no se repite entre los tripulantes). ──
      const recursos = recursosDelViaje(custodia, guia);
      y = seccion(doc, 'Recursos asignados', y + 4);
      y = datosEnFilas(
        doc,
        [
          ['Chofer custodio', recursos.chofer ? [recursos.chofer.nombre, recursos.chofer.cedula].filter(Boolean).join(' · ') : ''],
          ['Vehículo', recursos.vehiculo],
        ],
        3,
        y,
      );
      if (recursos.tripulantes.length) {
        y = tabla(
          doc,
          y + 2,
          [
            { titulo: 'Custodios tripulantes', ancho: 120 },
            { titulo: 'Nombre', ancho: ancho - 120 - 130 },
            { titulo: 'Cédula', ancho: 130 },
          ],
          recursos.tripulantes.map((p) => [p.rol, p.nombre, p.cedula || '—']),
          { primeraEtiqueta: true },
        );
      }
      if (recursos.cabinas.length) {
        y = tabla(
          doc,
          y + 4,
          [
            { titulo: 'Custodio de cabina', ancho: 120 },
            { titulo: 'Nombre', ancho: ancho - 120 - 90 - 110 },
            { titulo: 'Placa', ancho: 90 },
            { titulo: 'Tipo de vehículo', ancho: 110 },
          ],
          recursos.cabinas.map((c) => [
            `Contenedor ${c.contenedor}${c.numeroContenedor ? ` · ${c.numeroContenedor}` : ''}`,
            c.custodio ? [c.custodio.nombre, c.custodio.cedula].filter(Boolean).join(' · ') : '—',
            c.placa || '—',
            c.tipoVehiculo || '—',
          ]),
          { primeraEtiqueta: true },
        );
      }

      // ── 3. Contenedores (solo Puerto) ──
      const contenedores: GuiaContenedor[] = Array.isArray(guia.contenedores) ? guia.contenedores : [];
      // Los sellos van DENTRO de cada contenedor (2026-12-22). Un sello viejo sin contenedor es del único contenedor del viaje;
      // con varios queda «sin asignar» y se imprime aparte, para no perderlo.
      const sellosViaje = sellosEfectivos(guia);
      const conTablaContenedores = tipo === 'PUERTO' && contenedores.length > 0;
      if (conTablaContenedores) {
        y = seccion(doc, 'Contenedores', y + 4);
        const etiquetaW = 118;
        const colW = (ancho - etiquetaW) / contenedores.length;
        const columnas: ColumnaTabla[] = [
          { titulo: '', ancho: etiquetaW },
          ...contenedores.map((_, i) => ({ titulo: `Contenedor ${i + 1}`, ancho: colW })),
        ];
        const delCampo = (c: CampoImprimible) => contenedores.map((k) => textoValor(k.campos?.[c.id], c.tipo));
        const deContenedor = camposDeBloque('CONTENEDOR', tipo, campos, etiquetas, clavesConValor(contenedores.map((k) => k.campos)));
        // Los campos-sello que escribió la oficina salen como sellos de su contenedor (abajo), junto con los del custodio.
        const otros = deContenedor.filter((c) => !c.esSello);
        const { porContenedor: sellosDe, sinAsignar } = agruparSellosPorContenedor(sellosViaje, contenedores.length);
        const textoSello = (s: (typeof sellosViaje)[number]) => `${s.tipo}${s.numero ? ` · ${s.numero}` : ' · sin número'}${s.fotoUuid ? ' (foto)' : ''}`;
        // Una fila por «Sello n»; sin ningún sello en el viaje quedan 3 renglones por contenedor para escribirlos a mano.
        const nFilasSello = Math.max(0, ...sellosDe.map((l) => l.length)) || 3;
        const filasSello: string[][] = Array.from({ length: nFilasSello }, (_, n) => [`Sello ${n + 1}`, ...sellosDe.map((l) => (l[n] ? textoSello(l[n]) : ''))]);
        const filas: string[][] = [
          ['N.º de contenedor', ...contenedores.map((k) => k.numero)],
          ['Chofer del cabezal', ...contenedores.map((k) => k.choferNombre)],
          ['Cédula del chofer', ...contenedores.map((k) => k.choferCedula)],
          ['Placa del cabezal', ...contenedores.map((k) => k.placaCabezal)],
          ['Guía', ...contenedores.map((k) => k.guia)],
          ['Lote', ...contenedores.map((k) => k.lote)],
          ...otros.map((c) => [c.nombre, ...delCampo(c)]),
          ...filasSello,
        ];
        y = tabla(doc, y, columnas, filas, { primeraEtiqueta: true });
        if (sinAsignar.length) {
          y = tabla(
            doc, y - 4,
            [{ titulo: 'Sellos sin contenedor asignado', ancho: ancho - 90 }, { titulo: 'Foto', ancho: 90 }],
            sinAsignar.map((s) => [`${s.tipo}${s.numero ? ` · ${s.numero}` : ' · sin número'}`, s.fotoUuid ? 'Sí' : '—']),
          );
        }

        // El custodio de cabina de cada contenedor sale en «Recursos asignados» (arriba), sin repetir su nombre.
      } else if (tipo === 'PUERTO' && Array.isArray(custodia.contenedores) && custodia.contenedores.length) {
        // Viaje anterior a la guía digital: solo tiene el texto de cada contenedor.
        y = seccion(doc, 'Contenedores', y + 4);
        doc.fillColor(TEXTO).font('Helvetica').fontSize(9.5);
        for (const c of custodia.contenedores as string[]) {
          y = asegurar(doc, y, 16);
          doc.text(`•  ${c}`, M + 4, y, { width: ancho - 8 });
          y = doc.y + 3;
        }
        y += 6;
      }

      // ── 3b. Sellos de un viaje SIN tabla de contenedores (viaje anterior a la guía digital, o sellos fuera de Puerto). ──
      // Con contenedores los sellos ya salieron dentro de cada contenedor. Un viaje de Puerto sin nada deja renglones en blanco.
      if (!conTablaContenedores && (sellosViaje.length || tipo === 'PUERTO')) {
        y = seccion(doc, 'Sellos', y + 4);
        const wTipo = 160;
        const wNumero = 200;
        const columnasSellos: ColumnaTabla[] = [
          { titulo: 'Tipo', ancho: wTipo },
          { titulo: 'N.º / código', ancho: wNumero },
          { titulo: 'Foto', ancho: ancho - wTipo - wNumero },
        ];
        const filasSellos: string[][] = sellosViaje.map((s) => [s.tipo, s.numero || '—', s.fotoUuid ? 'Sí' : '—']);
        if (!filasSellos.length) for (let i = 0; i < 3; i++) filasSellos.push(['', '', '']);
        y = tabla(doc, y, columnasSellos, filasSellos, { altoMinimo: sellosViaje.length ? 18 : 22 });
      }

      // ── 4. Furgón y haciendas (solo Hacienda) ──
      if (tipo === 'HACIENDA') {
        const haciendas = Array.isArray(guia.haciendas) ? guia.haciendas : [];
        if (guia.furgon && (guia.furgon.placa || guia.furgon.choferNombre || guia.furgon.choferCedula)) {
          y = seccion(doc, 'Furgón', y + 4);
          y = fila(
            doc,
            [
              ['Placa del furgón', guia.furgon.placa],
              ['Chofer', guia.furgon.choferNombre],
              ['Cédula', guia.furgon.choferCedula],
            ],
            y,
          );
        }
        if (haciendas.length) {
          y = seccion(doc, 'Haciendas', y + 4);
          const extras = camposDeBloque('HACIENDA', tipo, campos, etiquetas, clavesConValor(haciendas.map((h) => h.campos)));
          const fijas = 30 + 70 + 52;
          const resto = ancho - fijas;
          const nombreW = extras.length ? resto * 0.4 : resto;
          const extraW = extras.length ? (resto - nombreW) / extras.length : 0;
          const columnas: ColumnaTabla[] = [
            { titulo: 'N.º', ancho: 30 },
            { titulo: 'Hacienda', ancho: nombreW },
            { titulo: 'Guía', ancho: 70 },
            { titulo: 'Sacos', ancho: 52 },
            ...extras.map((c) => ({ titulo: c.nombre, ancho: extraW })),
          ];
          y = tabla(
            doc,
            y,
            columnas,
            haciendas.map((h, i) => [
              String(i + 1),
              h.nombre,
              h.guia,
              h.sacos ? String(h.sacos) : '',
              ...extras.map((c) => textoValor(h.campos?.[c.id], c.tipo)),
            ]),
          );
        } else if (custodia.nombreHacienda || custodia.cantidadSacos) {
          // Viaje anterior a la guía digital: la hacienda vive en sus columnas de siempre.
          y = seccion(doc, 'Haciendas', y + 4);
          y = fila(
            doc,
            [
              ['Hacienda', custodia.nombreHacienda],
              ['Cantidad de sacos', custodia.cantidadSacos ? String(custodia.cantidadSacos) : ''],
            ],
            y,
          );
        }
      }

      // ── 6. Detalle de ruta: con ruta, un renglón por punto; sin ruta, 14 renglones en blanco como la hoja ──
      y = seccion(doc, 'Detalle de ruta', y + 4);
      // Lo que el custodio marcó en campo (Fase 2): la hora real de cada punto, los puntos no previstos y las novedades.
      const eventosCampo = campoPdf?.eventos ?? [];
      const marcas = new Map<number, Date>();
      for (const e of eventosCampo) if (e.tipo === 'PUNTO' && e.puntoId) marcas.set(e.puntoId, e.ocurridoEn);
      // Las marcaciones GPS y las paradas también van en el detalle, en orden y con su lugar (coordenadas) y motivo.
      const extrasCampo = eventosCampo.filter(
        (e) => (e.tipo === 'PUNTO' && !e.puntoId) || e.tipo === 'NOVEDAD' || e.tipo === 'MARCACION',
      );
      const datosEvento = (e: (typeof eventosCampo)[number]): Record<string, unknown> =>
        e.datos && typeof e.datos === 'object' && !Array.isArray(e.datos) ? (e.datos as Record<string, unknown>) : {};
      const gpsDe = (e: (typeof eventosCampo)[number]) =>
        typeof e.lat === 'number' && typeof e.lng === 'number' ? `GPS ${e.lat.toFixed(5)}, ${e.lng.toFixed(5)}` : '';
      const textoExtra = (e: (typeof eventosCampo)[number]) => {
        const d = datosEvento(e);
        let base: string;
        if (e.tipo === 'MARCACION') {
          base = `Marcación GPS${d.intacta === false ? ' – carga alterada' : ''}${e.texto ? `: ${e.texto}` : ''}`;
        } else if (e.tipo === 'NOVEDAD' && e.novedadTipo === 'PARADA') {
          const motivo = typeof d.motivo === 'string' ? d.motivo : '';
          base = `Parada${d.autorizada === false ? ' no autorizada' : ''}${motivo ? ` – ${motivo}` : ''}${e.texto ? `: ${e.texto}` : ''}`;
        } else if (e.tipo === 'NOVEDAD') {
          base = `Novedad – ${NOVEDAD_LABELS[e.novedadTipo ?? ''] ?? 'Novedad'}${e.texto ? `: ${e.texto}` : ''}`;
        } else {
          base = `Punto no previsto: ${e.puntoNombre || e.texto || ''}`;
        }
        const gps = gpsDe(e);
        return gps ? `${base} · ${gps}` : base;
      };
      if (ruta && ruta.puntos.length) {
        const w = [28, 0, 70, 80, 0];
        w[1] = (ancho - 28 - 70 - 80) * 0.45;
        w[4] = ancho - 28 - 70 - 80 - w[1];
        y = tabla(
          doc,
          y,
          [
            { titulo: 'N.º', ancho: w[0] },
            { titulo: 'Punto de control', ancho: w[1] },
            { titulo: 'Minutos', ancho: w[2] },
            { titulo: 'Hora', ancho: w[3] },
            { titulo: 'Observación', ancho: w[4] },
          ],
          [
            ...ruta.puntos.map((p, i) => [
              String(i + 1),
              p.nombre,
              p.minutosDesdeAnterior ? String(p.minutosDesdeAnterior) : '',
              formatDiaHoraCortaEC(marcas.get(p.id)),
              '',
            ]),
            ...extrasCampo.map((e) => ['+', '', '', formatDiaHoraCortaEC(e.ocurridoEn), textoExtra(e)]),
          ],
          { altoMinimo: 22 },
        );
      } else {
        const renglones: string[][] = extrasCampo.map((e) => [
          formatDiaHoraCortaEC(e.ocurridoEn).split(' ')[0] ?? '',
          formatDiaHoraCortaEC(e.ocurridoEn).split(' ')[1] ?? '',
          textoExtra(e),
        ]);
        while (renglones.length < 14) renglones.push(['', '', '']);
        y = tabla(
          doc,
          y,
          [
            { titulo: 'Fecha', ancho: 90 },
            { titulo: 'Hora', ancho: 70 },
            { titulo: 'Descripción', ancho: ancho - 160 },
          ],
          renglones,
          { altoMinimo: 20 },
        );
      }

      // Enlace al mapa con los puntos GPS del viaje (un mapa con calles se abre en el navegador; el PDF no lleva imagen de mapa).
      const puntosGps = eventosCampo
        .filter((e) => typeof e.lat === 'number' && typeof e.lng === 'number')
        .map((e) => `${e.lat},${e.lng}`);
      if (puntosGps.length) {
        const intermedios = puntosGps.slice(1, -1);
        const paso = Math.max(1, Math.ceil(intermedios.length / 9));
        const waypoints = intermedios.filter((_, i) => i % paso === 0).slice(0, 9);
        const url =
          puntosGps.length === 1
            ? `https://www.google.com/maps/search/?api=1&query=${puntosGps[0]}`
            : `https://www.google.com/maps/dir/?api=1&origin=${puntosGps[0]}&destination=${puntosGps[puntosGps.length - 1]}` +
              (waypoints.length ? `&waypoints=${waypoints.join('%7C')}` : '');
        y = asegurar(doc, y + 4, 16);
        doc.fillColor('#1d4ed8').font('Helvetica').fontSize(8.5);
        doc.text(`Ver el recorrido en el mapa (${puntosGps.length} puntos GPS)`, M, y, { link: url, underline: true, width: ancho, lineBreak: false });
        y += 14;
      }

      // ── 7. Novedades y observaciones ──
      y = seccion(doc, 'Novedades y observaciones', y + 4);
      const obs = (custodia.observaciones ?? '').trim();
      doc.font('Helvetica').fontSize(9.5);
      const altoObs = Math.max(70, obs ? doc.heightOfString(obs, { width: ancho - 16 }) + 16 : 0);
      y = asegurar(doc, y, Math.min(altoObs, 200));
      doc.rect(M, y, ancho, altoObs).lineWidth(0.5).strokeColor(LINEA).stroke();
      if (obs) doc.fillColor(TEXTO).text(obs, M + 8, y + 8, { width: ancho - 16 });
      y += altoObs + 12;

      // ── 8. Fotos del recorrido (Fase 2): miniaturas, 3 por fila; el resto en el enlace del correo. Van ANTES de las firmas (pedido de Leidy, 2026-12-18) ──
      const fotos = campoPdf?.fotos ?? [];
      if (fotos.length) {
        y = seccion(doc, 'Fotos del recorrido', y + 4);
        const celdaW = ancho / 3;
        const altoImg = 104;
        const altoCelda = altoImg + 34;
        // M-090: separadas en salida, ruta y llegada (cada tanda con su subtítulo).
        const salidaEn = (campoPdf?.eventos ?? []).find((e) => e.tipo === 'SALIDA')?.ocurridoEn ?? null;
        const llegadaEn = (campoPdf?.eventos ?? []).find((e) => e.tipo === 'LLEGADA')?.ocurridoEn ?? null;
        for (const fase of FASES_FOTO) {
          const delGrupo = fotos.filter((f) => faseDeFoto(f.momento, f.tomadaEn, salidaEn, llegadaEn) === fase);
          if (!delGrupo.length) continue;
          y = asegurar(doc, y, altoCelda + 16);
          doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text(`${ETIQUETA_FASE_FOTO[fase]} (${delGrupo.length})`, M, y, { width: ancho, lineBreak: false });
          y += 14;
        for (let i = 0; i < delGrupo.length; i += 3) {
          y = asegurar(doc, y, altoCelda);
          delGrupo.slice(i, i + 3).forEach((f, j) => {
            const x = M + j * celdaW;
            doc.rect(x + 3, y, celdaW - 6, altoImg).lineWidth(0.5).strokeColor(LINEA).stroke();
            try {
              doc.image(f.miniatura, x + 5, y + 2, { fit: [celdaW - 10, altoImg - 4], align: 'center', valign: 'center' });
            } catch {
              doc.fillColor(GRIS).font('Helvetica').fontSize(8).text('Foto no disponible', x + 6, y + altoImg / 2 - 4, { width: celdaW - 12, align: 'center' });
            }
            const detalle = [MOMENTO_FOTO_LABELS[f.momento] ?? f.momento, f.puntoNombre, f.etiqueta].filter(Boolean).join(' · ');
            doc.fillColor(TEXTO).font('Helvetica-Bold').fontSize(7.5).text(detalle, x + 5, y + altoImg + 4, { width: celdaW - 10, lineBreak: false, ellipsis: true });
            doc.fillColor(GRIS).font('Helvetica').fontSize(7).text(formatFechaHoraEC(f.tomadaEn), x + 5, y + altoImg + 15, { width: celdaW - 10, lineBreak: false });
          });
          y += altoCelda;
        }
        }
        if ((campoPdf?.totalFotos ?? 0) > fotos.length) {
          y = asegurar(doc, y, 16);
          doc.fillColor(GRIS).font('Helvetica-Oblique').fontSize(8).text(
            `Se muestran ${fotos.length} de ${campoPdf!.totalFotos} fotos. Ver todas en el enlace del correo.`,
            M,
            y,
            { width: ancho },
          );
        }
      }

      // ── 9. Firmas (al final): el custodio a cargo (firma en el celular, momento EQUIPO:<rol>) y el cliente según el momento elegido ──
      interface FirmaPdf {
        rol: string;
        nombre: string;
        cedula: string;
        /** Solo en la firma del cliente: lo que escribió quien recibe (por ejemplo «Jefe de bodega»). */
        cargo?: string;
        imagen?: Buffer | null;
        firmadaEn?: Date | null;
      }
      const firmas: FirmaPdf[] = [];
      const nombreCliente = (custodia.cliente ?? '').trim();
      // Si el cliente ya firmó en el celular, su firma real va sobre la línea, con el nombre y la cédula de quien firmó.
      const deMomento = (momento: string) => (campoPdf?.firmas ?? []).find((f) => f.momento === momento);
      // Firma de quien va a cargo (puede ser el chofer): sigue el mismo momento que la del cliente (al salir, al llegar o en
      // los dos). Su firma real, si la hizo en el celular, va sobre la línea; si no, queda en blanco. Sin firma del cliente
      // (por ejemplo Contenedores) tampoco hay línea suya.
      const aCargo = personaACargo(custodia);
      const deACargo = (cuando: 'SALIDA' | 'LLEGADA'): FirmaPdf | null => {
        if (!aCargo) return null;
        const rol = `${etiquetaACargo(aCargo.rol)} – ${cuando === 'SALIDA' ? 'al salir' : 'al llegar'}`;
        const f = deMomento(`EQUIPO:${cuando}`);
        return f
          ? { rol, nombre: f.nombre, cedula: f.cedula, imagen: f.imagen, firmadaEn: f.firmadaEn }
          : { rol, nombre: aCargo.nombre, cedula: aCargo.cedula };
      };
      const firmaDe = (rol: string, momento: string): FirmaPdf => {
        const f = deMomento(momento);
        return f
          ? { rol, nombre: f.nombre, cedula: f.cedula, cargo: f.cargo ?? '', imagen: f.imagen, firmadaEn: f.firmadaEn }
          : { rol, nombre: nombreCliente, cedula: '' };
      };
      if (firmaMomento === 'SALIDA' || firmaMomento === 'AMBOS') {
        const c = deACargo('SALIDA');
        if (c) firmas.push(c);
        firmas.push(firmaDe('Cliente – entrega en origen', 'SALIDA'));
      }
      if (firmaMomento === 'LLEGADA' || firmaMomento === 'AMBOS') {
        const c = deACargo('LLEGADA');
        if (c) firmas.push(c);
        firmas.push(firmaDe('Cliente – recepción en destino', 'LLEGADA'));
      }
      // Con las cuatro firmas (al salir y al llegar) van de a dos por fila: arriba las de salida y abajo las de llegada.
      const porFila = firmas.length === 4 ? 2 : 3;
      const colW = ancho / porFila;
      // Con el cargo de quien recibe, o con cédula y hora de la firma, la firma lleva un renglón más.
      const altoFila = firmas.some((f) => f.cargo || (f.firmadaEn && f.cedula)) ? 90 : 78;
      // Un viaje sin firma (por ejemplo Contenedores) no lleva esta sección.
      if (firmas.length) y = seccion(doc, 'Firmas de conformidad', y + 4);
      for (let i = 0; i < firmas.length; i += porFila) {
        y = asegurar(doc, y, altoFila);
        firmas.slice(i, i + porFila).forEach((f, j) => {
          const x = M + j * colW;
          if (f.imagen) {
            try {
              doc.image(f.imagen, x + 20, y + 2, { fit: [colW - 40, 31], align: 'center', valign: 'bottom' });
            } catch {
              // una imagen dañada no debe impedir el PDF: la línea queda en blanco
            }
          }
          doc
            .moveTo(x + 12, y + 34)
            .lineTo(x + colW - 12, y + 34)
            .lineWidth(0.8)
            .strokeColor('#9ca3af')
            .stroke();
          doc.fillColor(TEXTO).font('Helvetica-Bold').fontSize(8).text(f.rol, x + 6, y + 39, { width: colW - 12, align: 'center' });
          // Solo salen las líneas que tienen dato: sin nombre, cédula o cargo no se pinta la etiqueta vacía.
          doc.fillColor(GRIS).font('Helvetica').fontSize(7.5);
          let yPie = y + 50;
          if (f.nombre) {
            doc.text(f.nombre, x + 6, yPie, { width: colW - 12, align: 'center', lineBreak: false, ellipsis: true });
            yPie += 11;
          }
          if (f.cedula) {
            doc.text(`C.I. ${f.cedula}`, x + 6, yPie, { width: colW - 12, align: 'center', lineBreak: false });
            yPie += 11;
          }
          if (f.cargo) {
            doc.fontSize(7.5).text(f.cargo, x + 6, yPie, { width: colW - 12, align: 'center', lineBreak: false, ellipsis: true });
            yPie += 9;
          }
          if (f.firmadaEn) {
            doc.fontSize(6.5).text(`Firmado ${formatFechaHoraEC(f.firmadaEn)}`, x + 6, yPie, { width: colW - 12, align: 'center', lineBreak: false });
          }
        });
        y += altoFila;
      }

      // ── Pie en todas las hojas ──
      const rango = doc.bufferedPageRange();
      for (let i = 0; i < rango.count; i++) {
        doc.switchToPage(rango.start + i);
        doc.fillColor(GRIS).font('Helvetica').fontSize(7.5);
        doc.text(
          `GEMESEG Seguridad  ·  Guía ${custodia.numeroGuia}  ·  Registrado el ${formatFechaHoraEC(custodia.createdAt)} (hora de Ecuador)  ·  Hoja ${i + 1} de ${rango.count}`,
          M,
          doc.page.height - 50,
          { width: ancho, align: 'center', lineBreak: false },
        );
      }

      doc.end();
    });
  }
}
