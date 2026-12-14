import type { CPHorarioMensual } from '../../types/contratacion-publica';

/** «dd/mm/aaaa hh:mm» en hora de Ecuador (la misma en que trabaja la oficina). */
export function fechaHoraDMA(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const partes = new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? '';
  return `${p('day')}/${p('month')}/${p('year')} ${p('hour')}:${p('minute')}`;
}

type Horario = Pick<CPHorarioMensual, 'estado' | 'enviadoAt' | 'aprobadoAt' | 'enviadoPor' | 'aprobadoPor'>;

/**
 * «Aprobado por <nombre> el dd/mm/aaaa hh:mm». Los horarios aprobados antes de que se guardara quién
 * aprobó no tienen el nombre: solo dicen «Aprobado» (con la fecha, si existe). Vacío si no está aprobado.
 */
export function textoAprobadoPor(h: Horario): string {
  if (h.estado !== 'APROBADO') return '';
  const cuando = fechaHoraDMA(h.aprobadoAt);
  if (!h.aprobadoPor) return cuando ? `Aprobado el ${cuando}` : 'Aprobado';
  return `Aprobado por ${h.aprobadoPor.nombre}${cuando ? ` el ${cuando}` : ''}`;
}

/** «Enviado por <nombre> el dd/mm/aaaa hh:mm»; vacío si no se sabe quién (o si volvió a borrador). */
export function textoEnviadoPor(h: Horario): string {
  if (h.estado === 'BORRADOR' || h.estado === 'RECHAZADO' || !h.enviadoPor) return '';
  const cuando = fechaHoraDMA(h.enviadoAt);
  return `Enviado por ${h.enviadoPor.nombre}${cuando ? ` el ${cuando}` : ''}`;
}
