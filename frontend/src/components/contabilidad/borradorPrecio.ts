import type { FilaCobro, Sugerencia } from '../../services/contabilidad-cobro-viajes.service';

/** El borrador de precio que se ofrece primero (solo viajes sin precio y sin factura). */
export const borradorDe = (f: FilaCobro): Sugerencia | null =>
  f.precioBase === null && !f.facturaId ? f.sugerencias?.[0] ?? null : null;

/** Motivo que queda en la bitácora: si se confirma tal cual, de dónde salió; si se cambia, lo escrito y la referencia. */
export const motivoConBorrador = (escrito: string, s: Sugerencia, igual: boolean) =>
  (igual
    ? `Borrador confirmado${escrito ? `: ${escrito}` : ''}. ${s.texto}`
    : `${escrito} (referencia: ${s.texto})`).slice(0, 300);

/** Una sugerencia partida para mostrarla (2026-12-30): de dónde sale, qué dice y, si es de una cotización, cuál. */
export interface PartesSugerencia {
  /** Nombre corto de la fuente: «Cotización», «Último precio al cliente», «Referencia de la ruta», «Cotizador». */
  fuente: string;
  /** Lo principal: la descripción de la línea cotizada, o el resto del texto. */
  titulo: string;
  /** Lo secundario (cálculo por días, factura y fecha, datos del cotizador). */
  detalle: string;
  /** Solo de una cotización: su número y fecha, para agrupar sus líneas. */
  cotizacion?: { numero: string; fecha: string };
  /** Qué registro concreto es: «Cotización N · fecha · cliente · oportunidad» o «Precio de GEM-00xx (fecha), factura …». */
  procedencia: string;
  /** Factura de la que sale (para abrirla). */
  facturaId?: number;
}

const FUENTE: Record<Sugerencia['origen'], string> = {
  COTIZACION: 'Cotización', CLIENTE: 'Último precio al cliente', RUTA: 'Referencia de la ruta', COTIZADOR: 'Cotizador',
};

// Respaldo: el texto lo arma el servidor (`sugerencia-precio.util.ts`): «Según la cotización N del dd/mm/aaaa: descripción, $X (cálculo)»
// y «Último precio a este cliente: $X, factura F, fecha». Si cambia su forma, aquí se muestra el texto completo tal cual.
const RE_COTIZACION = /^Según la cotización (.+?) del (\d{2}\/\d{2}\/\d{4}): (.+), \$[\d.]+(?: \((.+)\))?$/;
const RE_MONTO = /^[^:]+: \$[\d.]+(?:, | \()?(.*?)\)?$/;

export function partesDe(s: Sugerencia): PartesSugerencia {
  const fuente = FUENTE[s.origen] ?? 'Sugerencia';
  // Lo que manda el servidor por separado; el texto se lee solo si no llegó (versión anterior del servidor).
  if (s.cotizacion) {
    const d = s.cotizacion.porDia;
    const porDia = d ? `${d.dias} ${d.dias === 1 ? 'día' : 'días'} × $${d.tarifa.toFixed(2)}` : '';
    const detalle = [porDia, s.cotizacion.aviso].filter(Boolean).join(' · ');
    const q = s.cotizacion;
    const procedencia = [`Cotización ${q.numero}`, q.fecha, q.cliente, q.oportunidad ? `oportunidad «${q.oportunidad.titulo}»` : ''].filter(Boolean).join(' · ');
    return { fuente, titulo: q.descripcion, detalle, cotizacion: { numero: q.numero, fecha: q.fecha }, procedencia };
  }
  if (s.factura) {
    const procedencia = `${s.viaje ? `Precio de ${s.viaje.numeroGuia}` : 'Precio facturado'} (${s.factura.fecha}), factura ${s.factura.numero}`;
    return { fuente, titulo: '', detalle: '', procedencia, facturaId: s.factura.id };
  }
  if (s.automatico) {
    const a = s.automatico;
    return { fuente: 'Calculado con el cotizador', titulo: 'Con los datos del viaje', detalle: s.detalle ?? '', procedencia: [a.fuenteKm, a.origenFuente ? `origen: ${a.origenFuente}` : ''].filter(Boolean).join(' · ') };
  }
  if (s.detalle !== undefined) return { fuente, titulo: '', detalle: s.detalle, procedencia: '' };
  const c = s.origen === 'COTIZACION' ? RE_COTIZACION.exec(s.texto) : null;
  if (c) return { fuente, titulo: c[3], detalle: c[4] ?? '', cotizacion: { numero: c[1], fecha: c[2] }, procedencia: `Cotización ${c[1]} · ${c[2]}` };
  const m = RE_MONTO.exec(s.texto);
  return m ? { fuente, titulo: '', detalle: m[1], procedencia: '' } : { fuente, titulo: s.texto, detalle: '', procedencia: '' };
}

/** Total del borrador: el viaje más sus adicionales (si los calculó el cotizador). */
export const totalBorrador = (s: Sugerencia) => Math.round((s.monto + (s.adicionales?.monto ?? 0)) * 100) / 100;

/**
 * Lo que se guarda al confirmar un borrador tal cual (2026-12-30): el viaje en el valor base y, si salió del cotizador, sus
 * adicionales en la segunda línea con su detalle, más los datos del cotizador para volver a abrirlo.
 */
export const pagoDeBorrador = (s: Sugerencia) => ({
  precioBase: s.monto,
  ...(s.origen === 'COTIZADOR' ? { precioExtras: s.adicionales?.monto ?? 0, extrasDetalle: s.adicionales?.detalle ?? '' } : {}),
  ...(s.entrada ? { cotizador: { entrada: s.entrada, precioSinIva: totalBorrador(s), extrasLibres: s.extrasLibres ?? [] } } : {}),
});
