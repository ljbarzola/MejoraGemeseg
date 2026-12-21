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
  tipoVence: f.tipoVence ?? true,
  primeraVez: !!f.primeraVez,
  documentoId: f.documentoId ?? null,
  motivoRechazo: f.motivoRechazo,
  entregadoPorNombre: f.entregadoPorNombre ?? null,
  entregadoAt: f.entregadoAt ?? null,
  revisadoPorNombre: f.revisadoPorNombre ?? null,
  revisadoAt: f.revisadoAt ?? null,
});

/** «Para mí»: lo atrasado primero, luego lo rechazado (hay que volver a entregarlo) y el resto, por fecha límite. */
export const prioridad = (f: CPDocumentoBandeja) =>
  (f.vencida ? 0 : f.estado === 'RECHAZADO' ? 1 : 2) * 1e13 + Date.parse(f.fechaLimite);

// ── Documentos unificado (2026-12-18, maqueta v4) ──

/** «A qué aplica» de un pedido. Los pedidos viejos no lo guardaron: salen como Entidad, Proceso o General según su solicitud. */
export const aplicaDe = (f: CPDocumentoBandeja): { clase: string; cual: string } => {
  if (f.alcance === 'PROVINCIA') return { clase: 'Provincia', cual: f.provincia ?? '' };
  if (f.alcance === 'ARMA') return { clase: 'Arma', cual: f.armaSerie ? `Serie ${f.armaSerie}` : '' };
  if (f.alcance === 'ENTIDAD' || (!f.alcance && f.tipoPedido === 'ENTIDAD')) return { clase: 'Entidad', cual: f.entidadNombre };
  if (f.tipoPedido === 'PROCESO') return { clase: 'Proceso', cual: f.entidadNombre };
  return { clase: 'General', cual: '' };
};
export const textoAplica = (f: CPDocumentoBandeja) => { const a = aplicaDe(f); return a.cual ? `${a.clase}: ${a.cual}` : a.clase; };

/** «Cada mes», «Cada 3 meses», «Cada año»… */
export const textoRepite = (n: number | null | undefined): string | null =>
  !n ? null : n === 1 ? 'Cada mes' : n === 12 ? 'Cada año' : n % 12 === 0 ? `Cada ${n / 12} años` : `Cada ${n} meses`;

/** Días desde hoy (local) hasta una fecha AAAA-MM-DD: negativo si ya pasó. */
export const diasDesdeHoy = (iso: string): number => {
  const h = new Date();
  const hoy = Date.UTC(h.getFullYear(), h.getMonth(), h.getDate());
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - hoy) / 86_400_000);
};

/** Debajo de la fecha límite: «Hace 13 días» (rojo) o «Mañana» / «En 5 días» (ámbar) si falta una semana o menos. */
export const avisoFecha = (iso: string, abierto: boolean): { texto: string; tono: 'rojo' | 'ambar' } | null => {
  if (!abierto) return null;
  const d = diasDesdeHoy(iso);
  if (d < 0) return { texto: d === -1 ? 'Ayer' : `Hace ${-d} días`, tono: 'rojo' };
  if (d === 0) return { texto: 'Hoy', tono: 'ambar' };
  if (d <= 7) return { texto: d === 1 ? 'Mañana' : `En ${d} días`, tono: 'ambar' };
  return null;
};

/** «hoy, 09:12», «ayer, 17:40» o «16/12». */
export const cuandoCorto = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const f = new Date(iso);
  const d = -diasDesdeHoy(`${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`);
  const hora = `${String(f.getHours()).padStart(2, '0')}:${String(f.getMinutes()).padStart(2, '0')}`;
  if (d === 0) return `hoy, ${hora}`;
  if (d === 1) return `ayer, ${hora}`;
  return `${String(f.getDate()).padStart(2, '0')}/${String(f.getMonth() + 1).padStart(2, '0')}`;
};

/** Días que lleva un pedido sin entregarse (para «Pedido hace N días»). */
export const diasPedido = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const f = new Date(iso);
  return -diasDesdeHoy(`${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`);
};
