import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import type { DocumentoRevisable } from '../contratacion-publica/RevisionPanel';
import { tituloMes } from '../../utils/entregasCp';

/** Qué se muestra en la columna «Para»: la entidad, el proceso o, en un pedido general, «Documento general». */
export const paraDe = (f: CPDocumentoBandeja): string =>
  f.tipoPedido === 'GENERAL' ? 'General' : f.entidadNombre;

/** Quién pidió el documento: la persona y su área («Contratación Pública» si no hay otra). */
export const pidioDe = (f: CPDocumentoBandeja): string => {
  // «Sin área» (quien pidió no tiene área asignada) no se muestra.
  const area = f.areaPide === 'Sin área' ? '' : f.areaPide || 'Contratación Pública';
  if (!area) return f.pedidoPorNombre ?? '—';
  return f.pedidoPorNombre ? `${f.pedidoPorNombre} · ${area}` : area;
};

/** Para abrir el panel de revisión / vista del documento entregado. */
export const aRevisable = (f: CPDocumentoBandeja): DocumentoRevisable => ({
  id: f.id,
  nombre: f.nombre,
  descripcion: f.descripcion,
  entidadNombre: paraDe(f),
  periodo: tituloMes(f.anio, f.mes, f.periodoCiclo),
  estado: f.estado,
  fechaLimite: f.fechaLimite,
  vencida: f.vencida,
  origen: f.origen ?? null,
  url: f.url ?? null,
  nota: f.notaEntrega ?? null,
  renovacion: !!f.renovacion,
  motivoRechazo: f.motivoRechazo,
  entregadoPorNombre: f.entregadoPorNombre ?? null,
  entregadoAt: f.entregadoAt ?? null,
  revisadoPorNombre: f.revisadoPorNombre ?? null,
  revisadoAt: f.revisadoAt ?? null,
});

/** Rechazados primero, luego vencidos, luego el resto por fecha límite. */
export const prioridad = (f: CPDocumentoBandeja) =>
  (f.estado === 'RECHAZADO' ? 0 : f.vencida ? 1 : 2) * 1e13 + Date.parse(f.fechaLimite);
