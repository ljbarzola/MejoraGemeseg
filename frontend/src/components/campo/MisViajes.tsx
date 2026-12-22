import { ChevronRight, ListChecks } from 'lucide-react';
import type { ViajeDelDia } from '../../types/custodiaCampo';
import { etiquetaEstadoViaje } from '../../utils/estadoViaje';
import { fechaHoraEC, horaEC } from '../../utils/formatoCampo';
import Hoja from './Hoja';

/** Lo que el celular necesita para mostrar y cambiar entre los viajes del día de la persona. */
export interface MisViajesDatos {
  viajes: ViajeDelDia[];
  /** Viaje que se está viendo. */
  actualId: number;
  /** Cuántos registros de ESTE viaje siguen sin subir: mientras haya, no se puede pasar a otro. */
  porSubir: number;
  /** Texto de un error al cambiar (se muestra dentro de la hoja). */
  error?: string;
  cambiando: boolean;
  onCambiar: (id: number) => void;
}

/** Texto corto de dónde está cada viaje: «En camino», «Terminado a las 14:20 · sin firma del cliente», «Sale 10:00»… */
function resumenDe(v: ViajeDelDia): { etiqueta: string; detalle: string; clase: string } {
  if (v.estado === 'EN_CAMINO') return { etiqueta: 'En camino', detalle: v.fechaHoraSalida ? `Salió a las ${horaEC(v.fechaHoraSalida)}` : '', clase: 'cp-chip' };
  if (v.estado === 'LLEGO') {
    return {
      etiqueta: 'Terminado',
      detalle: `${v.fechaHoraLlegada ? `Llegó a las ${horaEC(v.fechaHoraLlegada)}` : ''}${v.cerradoSinFirma ? ' · se cerró sin firma del cliente' : ''}`.replace(/^ · /, ''),
      clase: 'cp-chip cp-chip--ok',
    };
  }
  if (v.verDesdeEnSegundos > 0) return { etiqueta: 'Programado', detalle: 'El detalle se verá cuando se acerque la salida', clase: 'cp-chip cp-chip--aviso' };
  const e = etiquetaEstadoViaje(v.estado, v.fechaHoraSalida);
  return { etiqueta: e.corto, detalle: v.fechaHoraSalida ? `Sale ${fechaHoraEC(v.fechaHoraSalida)}` : '', clase: e.clave === 'PROGRAMADO' ? 'cp-chip cp-chip--aviso' : 'cp-chip' };
}

function FilaViaje({ v, actual, deshabilitada, onElegir }: { v: ViajeDelDia; actual: boolean; deshabilitada: boolean; onElegir: () => void }) {
  const r = resumenDe(v);
  return (
    <button type="button" className="cp-fila" disabled={deshabilitada && !actual} onClick={actual ? undefined : onElegir} aria-current={actual ? 'true' : undefined}>
      <div className="cp-fila-info">
        <strong>{v.numeroGuia}</strong>
        <small>{v.cliente || 'Sin cliente'}</small>
        <span className={r.clase}>{r.etiqueta}</span>
        {r.detalle && <small>{r.detalle}</small>}
      </div>
      {actual ? <span className="cp-chip cp-chip--ok">Estás aquí</span> : <ChevronRight size={22} aria-hidden />}
    </button>
  );
}

/** «Mis viajes de hoy»: lista con el estado de cada viaje; tocar uno pasa a verlo. */
export function HojaMisViajes({ datos, onClose }: { datos: MisViajesDatos; onClose: () => void }) {
  const bloqueado = datos.porSubir > 0 || datos.cambiando;
  return (
    <Hoja titulo="Mis viajes de hoy" onClose={onClose} bloqueada={datos.cambiando}>
      {datos.porSubir > 0 && (
        <div className="cp-msg cp-msg--aviso" role="status">
          Todavía hay {datos.porSubir} {datos.porSubir === 1 ? 'registro' : 'registros'} de este viaje por subir. Cuando termine de enviarse con señal podrás pasar a otro viaje.
        </div>
      )}
      {datos.error && <div className="cp-msg cp-msg--error" role="alert">{datos.error}</div>}
      <div className="cp-lista">
        {datos.viajes.map((v) => (
          <FilaViaje key={v.id} v={v} actual={v.id === datos.actualId} deshabilitada={bloqueado} onElegir={() => datos.onCambiar(v.id)} />
        ))}
      </div>
    </Hoja>
  );
}

/** El siguiente viaje del día: el primero que no está terminado y es distinto del actual. */
export function siguienteViaje(viajes: ViajeDelDia[], actualId: number): ViajeDelDia | null {
  const otros = viajes.filter((v) => v.id !== actualId && v.estado !== 'LLEGO' && v.estado !== 'ANULADO');
  return otros.find((v) => v.estado === 'EN_CAMINO') ?? otros[0] ?? null;
}

/** Tarjeta del resumen «Viaje terminado»: invita a pasar al viaje que sigue. */
export function TarjetaSiguienteViaje({ datos, siguiente }: { datos: MisViajesDatos; siguiente: ViajeDelDia }) {
  const r = resumenDe(siguiente);
  const bloqueado = datos.porSubir > 0 || datos.cambiando;
  return (
    <section className="cp-card" aria-label="Tu siguiente viaje">
      <h2><ListChecks size={20} aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />Tu siguiente viaje</h2>
      <div className="cp-dato"><small>{siguiente.cliente || 'Sin cliente'}</small><span>{siguiente.numeroGuia}</span></div>
      <p className="cp-texto">{[r.etiqueta, r.detalle].filter(Boolean).join(' · ')}</p>
      {datos.porSubir > 0 && <div className="cp-msg cp-msg--aviso" role="status">Primero se envían los {datos.porSubir} registros de este viaje; luego podrás pasar al siguiente.</div>}
      {datos.error && <div className="cp-msg cp-msg--error" role="alert">{datos.error}</div>}
      <button type="button" className="cp-btn cp-btn--primario" disabled={bloqueado} onClick={() => datos.onCambiar(siguiente.id)}>
        {datos.cambiando ? 'Pasando...' : `Pasar a ${siguiente.numeroGuia}`}
      </button>
    </section>
  );
}
