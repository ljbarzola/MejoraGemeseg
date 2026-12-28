import type { EstadoPermiso, SituacionMantenimiento } from '../../../types/inventario';
import { SITUACION_MANTENIMIENTO_LABEL } from '../../../types/inventario';
import { COLOR_PERMISO, COLOR_SITUACION, formatoFecha, textoPermiso } from './inventarioUi';

/** Permiso según su fecha de caducidad: Vigente, Vence en N días (90 o menos), Vencido o Sin fecha. */
export function InsigniaPermiso({ permiso, dias, vence }: { permiso: EstadoPermiso; dias: number | null; vence?: string | null }) {
  return (
    <span style={{ display: 'inline-block' }}>
      <span className="status-badge" style={{ background: COLOR_PERMISO[permiso].bg, color: COLOR_PERMISO[permiso].fg, whiteSpace: 'nowrap' }}>{textoPermiso(permiso, dias)}</span>
      {vence && <span style={{ display: 'block', fontSize: '0.75rem', color: '#4a5568', marginTop: 2 }}>{formatoFecha(vence)}</span>}
    </span>
  );
}

export function InsigniaMantenimiento({ situacion }: { situacion: SituacionMantenimiento }) {
  return <span className="status-badge" style={{ background: COLOR_SITUACION[situacion].bg, color: COLOR_SITUACION[situacion].fg }}>{SITUACION_MANTENIMIENTO_LABEL[situacion]}</span>;
}
