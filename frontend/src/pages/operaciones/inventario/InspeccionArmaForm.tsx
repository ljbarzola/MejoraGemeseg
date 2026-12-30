import { RegistroFechasContext, useFechasInvalidas } from '../../../components/common/fechasInvalidas';
import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, X } from 'lucide-react';
import { registrarInspeccionArma } from '../../../services/inventario.service';
import type { Arma, DatosInspeccion, ItemInspeccion, MomentoInspeccion } from '../../../types/inventario';
import { CLASE_ARMA_LABEL, ITEMS_INSPECCION, ITEM_INSPECCION_LABEL } from '../../../types/inventario';
import DateInput from '../../../components/common/DateInput';
import { hoyEcuador, mensajeError } from './inventarioUi';

/** Lo que se escribe en el formulario de revisión (cada punto: true = bien, false = novedad). */
export interface EstadoInspeccion {
  items: Record<ItemInspeccion, boolean>;
  noApta: boolean;
  observaciones: string;
}

export const inspeccionInicial = (): EstadoInspeccion => ({
  items: Object.fromEntries(ITEMS_INSPECCION.map((k) => [k, true])) as Record<ItemInspeccion, boolean>,
  noApta: false,
  observaciones: '',
});

export const hayNovedad = (e: EstadoInspeccion) => e.noApta || ITEMS_INSPECCION.some((k) => !e.items[k]);

/** Mensaje si falta algo (qué se encontró cuando hay novedad), o null si está completo. */
export const faltaEnInspeccion = (e: EstadoInspeccion): string | null =>
  hayNovedad(e) && !e.observaciones.trim() ? 'Escribe qué encontraste en el arma (campo «Qué encontraste»).' : null;

export const aDatosInspeccion = (e: EstadoInspeccion, momento?: MomentoInspeccion, fecha?: string): DatosInspeccion => ({
  ...(momento ? { momento } : {}),
  ...(fecha ? { fecha } : {}),
  items: ITEMS_INSPECCION.map((clave) => ({ clave, ok: e.items[clave] })),
  noApta: e.noApta,
  observaciones: e.observaciones.trim() || null,
});

const subtitulo: React.CSSProperties = { margin: '0 0 2px', fontSize: '0.92rem', fontWeight: 700, color: 'var(--azul-oscuro)' };

/** Botón de un selector de dos o tres opciones (Bien / Novedad, Apta / No apta). */
const opcion = (activo: boolean, tono: 'ok' | 'mal'): React.CSSProperties => ({
  padding: '6px 12px',
  fontSize: '0.82rem',
  fontWeight: 600,
  cursor: 'pointer',
  border: '1px solid ' + (activo ? (tono === 'ok' ? '#276749' : '#c53030') : '#cbd5e0'),
  background: activo ? (tono === 'ok' ? '#c6f6d5' : '#fed7d7') : '#fff',
  color: activo ? (tono === 'ok' ? '#276749' : '#c53030') : '#4a5568',
});

/**
 * Revisión física del arma en tres partes: qué se revisó (seis puntos, cada uno «Bien» o «Novedad»), el resultado (apta o no apta)
 * y qué se encontró. Con `fecha` muestra arriba el día de la revisión (se usa en las revisiones sueltas, que pueden ser de días atrás).
 */
export default function InspeccionArmaForm({
  value,
  onChange,
  fecha,
  onFecha,
}: {
  value: EstadoInspeccion;
  onChange: (v: EstadoInspeccion) => void;
  fecha?: string;
  onFecha?: (v: string) => void;
}) {
  const marcar = (k: ItemInspeccion, ok: boolean) => onChange({ ...value, items: { ...value.items, [k]: ok } });
  const conNovedad = ITEMS_INSPECCION.some((k) => !value.items[k]);
  const pideNota = conNovedad || value.noApta;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {onFecha && (
        <div className="form-group" style={{ margin: 0, maxWidth: 240 }}>
          <label>Fecha de la inspección *</label>
          <DateInput value={fecha ?? ''} onChange={onFecha} max={hoyEcuador()} />
        </div>
      )}

      <div>
        <p style={subtitulo}>Qué se revisó</p>
        <p style={{ margin: 0, fontSize: '0.8rem', color: '#718096' }}>Todo empieza en «Bien»: marca «Novedad» solo en lo que encontraste mal.</p>
        <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '0 14px', marginTop: 6 }}>
          {ITEMS_INSPECCION.map((k, i) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '7px 0', borderTop: i === 0 ? 0 : '1px solid #edf2f7', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.88rem', flex: '1 1 240px' }}>{ITEM_INSPECCION_LABEL[k]}</span>
              <span role="group" aria-label={ITEM_INSPECCION_LABEL[k]} style={{ display: 'inline-flex' }}>
                <button type="button" aria-pressed={value.items[k]} style={{ ...opcion(value.items[k], 'ok'), borderRadius: '8px 0 0 8px' }} onClick={() => marcar(k, true)}>Bien</button>
                <button type="button" aria-pressed={!value.items[k]} style={{ ...opcion(!value.items[k], 'mal'), borderRadius: '0 8px 8px 0', borderLeft: 0 }} onClick={() => marcar(k, false)}>Novedad</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div>
        <p style={subtitulo}>Resultado</p>
        <span role="group" aria-label="Resultado de la inspección" style={{ display: 'inline-flex', marginTop: 4 }}>
          <button type="button" aria-pressed={!value.noApta} style={{ ...opcion(!value.noApta, 'ok'), borderRadius: '8px 0 0 8px' }} onClick={() => onChange({ ...value, noApta: false })}>
            {conNovedad ? 'Apta, con observaciones' : 'Apta para el servicio'}
          </button>
          <button type="button" aria-pressed={value.noApta} style={{ ...opcion(value.noApta, 'mal'), borderRadius: '0 8px 8px 0', borderLeft: 0 }} onClick={() => onChange({ ...value, noApta: true })}>
            No apta
          </button>
        </span>
        <div style={{ fontSize: '0.8rem', color: value.noApta ? '#c53030' : '#718096', marginTop: 4 }}>
          {value.noApta
            ? 'El arma no se podrá entregar hasta que se le registre un mantenimiento o una inspección apta.'
            : 'El arma sigue en servicio.'}
        </div>
      </div>

      <div className="form-group" style={{ margin: 0 }}>
        <label>Qué encontraste{pideNota ? ' *' : ''}</label>
        <textarea rows={2} value={value.observaciones} onChange={(e) => onChange({ ...value, observaciones: e.target.value })} placeholder={pideNota ? 'Cañón sucio, óxido en la corredera, falta un cargador…' : 'Opcional'} />
      </div>
    </div>
  );
}

/** Revisión suelta de un arma (la periódica, o cuando se quiera): desde la columna «Inspección» o el menú ⋯ de Armas. Queda en la ficha. */
export function InspeccionArmaModal({ arma, onClose, onSaved }: { arma: Arma; onClose: () => void; onSaved: (aviso: string) => void }) {
  const fechasMalas = useFechasInvalidas();
  const [fecha, setFecha] = useState(hoyEcuador());
  const [estado, setEstado] = useState<EstadoInspeccion>(inspeccionInicial());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!fecha) return setError('Elige la fecha de la inspección.');
    if (fecha > hoyEcuador()) return setError('La fecha de la inspección no puede ser futura.');
    const falta = faltaEnInspeccion(estado);
    if (falta) return setError(falta);
    setSaving(true);
    setError('');
    try {
      await registrarInspeccionArma(arma.id, aDatosInspeccion(estado, 'REVISION', fecha));
      onSaved(
        estado.noApta
          ? `Inspección guardada: ${arma.serie} quedó NO apta y no se podrá entregar.`
          : hayNovedad(estado)
            ? `Inspección guardada: ${arma.serie} está apta, con observaciones.`
            : `Inspección guardada: ${arma.serie} está apta.`,
      );
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la inspección.'));
    } finally {
      setSaving(false);
    }
  };

  const donde = arma.estado === 'ASIGNADA' ? [arma.guardiaNombre, arma.puestoNombre].filter(Boolean).join(' · ') : 'En el rastrillo';
  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Registrar inspección del arma {arma.serie}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar} noValidate>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#4a5568' }}>
              {[CLASE_ARMA_LABEL[arma.clase], arma.marca, arma.calibre].filter(Boolean).join(' · ')} · {donde}. Anota la revisión física que le hiciste: con esto su inspección queda al día.
            </p>
            <InspeccionArmaForm value={estado} onChange={setEstado} fecha={fecha} onFecha={setFecha} />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ClipboardCheck size={16} /> {saving ? 'Guardando...' : 'Guardar inspección'}
            </button>
          </div>
        </form>
      </div>
    </div>
    </RegistroFechasContext.Provider>
  );
}
