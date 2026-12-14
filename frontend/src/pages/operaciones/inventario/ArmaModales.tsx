import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardCheck, Pencil, Trash2, X } from 'lucide-react';
import {
  actualizarArma,
  asignarArma,
  bajaArma,
  borrarMantenimientoArma,
  corregirMantenimientoArma,
  crearArma,
  devolverArma,
  getArmas,
  getEventosArma,
  getMantenimientosArma,
  mantenimientoArma,
  reactivarArma,
  registrarMantenimientoArma,
} from '../../../services/inventario.service';
import type {
  Arma,
  CategoriaArma,
  ClaseArma,
  EventoArma,
  MantenimientoArma,
  ResultadoMantenimiento,
  TipoMantenimiento,
  TrabajoMantenimiento,
} from '../../../types/inventario';
import {
  CATEGORIA_ARMA_LABEL,
  CLASE_ARMA_LABEL,
  ESTADO_MANTENIMIENTO_LABEL,
  RESULTADO_MANTENIMIENTO_LABEL,
  TIPO_MANTENIMIENTO_LABEL,
  TRABAJO_MANTENIMIENTO_LABEL,
} from '../../../types/inventario';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import DateInput from '../../../components/common/DateInput';
import EmpleadoSelect from '../../../components/custodias/EmpleadoSelect';
import { COLOR_MANTENIMIENTO, COLOR_RESULTADO, formatoFecha, hoyEcuador, mensajeError } from './inventarioUi';

const FECHA_MIN = '1950-01-01';
const FECHA_MAX = '2100-12-31';

function useScrollAlError(error: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);
  return ref;
}

/** Registrar un arma o corregir sus datos. El estado (asignada, mantenimiento…) se cambia con sus propias acciones. */
export function ArmaModal({ arma, onClose, onSaved }: { arma: Arma | null; onClose: () => void; onSaved: () => void }) {
  const [serie, setSerie] = useState(arma?.serie ?? '');
  const [clase, setClase] = useState<ClaseArma>(arma?.clase ?? 'PISTOLA');
  const [marca, setMarca] = useState(arma?.marca ?? '');
  const [modelo, setModelo] = useState(arma?.modelo ?? '');
  const [calibre, setCalibre] = useState(arma?.calibre ?? '');
  const [permisoNumero, setPermisoNumero] = useState(arma?.permisoNumero ?? '');
  const [permisoVence, setPermisoVence] = useState(arma?.permisoVence ?? '');
  const [notas, setNotas] = useState(arma?.notas ?? '');
  const [categoria, setCategoria] = useState<CategoriaArma | ''>(arma?.categoria ?? '');
  const [municiones, setMuniciones] = useState(arma?.municiones != null ? String(arma.municiones) : '');
  const [ciudad, setCiudad] = useState(arma?.ciudad ?? '');
  const [uso, setUso] = useState(arma?.uso ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!serie.trim()) return setError('Escribe el número de serie del arma.');
    if (municiones.trim() && !/^\d+$/.test(municiones.trim())) return setError('Las municiones deben ser un número entero.');
    setSaving(true);
    setError('');
    try {
      const datos = {
        serie: serie.trim(),
        clase,
        marca: marca.trim() || null,
        modelo: modelo.trim() || null,
        calibre: calibre.trim() || null,
        permisoNumero: permisoNumero.trim() || null,
        permisoVence: permisoVence || null,
        notas: notas.trim() || null,
        categoria: categoria || null,
        municiones: municiones.trim() ? Number(municiones.trim()) : null,
        ciudad: ciudad.trim() || null,
        uso: uso.trim() || null,
      };
      if (arma) await actualizarArma(arma.id, datos);
      else await crearArma(datos);
      onSaved();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el arma.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{arma ? 'Editar arma' : 'Nueva arma'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '2 1 220px' }}>
                <label>Número de serie *</label>
                <input type="text" value={serie} onChange={(e) => setSerie(e.target.value)} required />
              </div>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Clase</label>
                <select value={clase} onChange={(e) => setClase(e.target.value as ClaseArma)}>
                  {(Object.keys(CLASE_ARMA_LABEL) as ClaseArma[]).map((c) => <option key={c} value={c}>{CLASE_ARMA_LABEL[c]}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Marca</label>
                <input type="text" value={marca} onChange={(e) => setMarca(e.target.value)} />
              </div>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Modelo</label>
                <input type="text" value={modelo} onChange={(e) => setModelo(e.target.value)} />
              </div>
              <div className="form-group" style={{ flex: '1 1 120px' }}>
                <label>Calibre</label>
                <input type="text" value={calibre} onChange={(e) => setCalibre(e.target.value)} placeholder="9 mm" />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 200px' }}>
                <label>N.º de permiso</label>
                <input type="text" value={permisoNumero} onChange={(e) => setPermisoNumero(e.target.value)} />
              </div>
              <div className="form-group" style={{ flex: '1 1 200px' }}>
                <label>El permiso vence</label>
                <DateInput value={permisoVence} onChange={setPermisoVence} />
                <small style={{ color: '#718096' }}>Se avisa 30 días antes y no se puede asignar un arma con el permiso vencido.</small>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Categoría</label>
                <select value={categoria} onChange={(e) => setCategoria(e.target.value as CategoriaArma | '')}>
                  <option value="">Sin categoría</option>
                  {(Object.keys(CATEGORIA_ARMA_LABEL) as CategoriaArma[]).map((c) => <option key={c} value={c}>{CATEGORIA_ARMA_LABEL[c]}</option>)}
                </select>
              </div>
              <div className="form-group" style={{ flex: '1 1 140px' }}>
                <label>Municiones asignadas</label>
                <input type="text" inputMode="numeric" value={municiones} onChange={(e) => setMuniciones(e.target.value)} placeholder="10" />
              </div>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Ciudad</label>
                <input type="text" value={ciudad} onChange={(e) => setCiudad(e.target.value)} />
              </div>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Se usa para</label>
                <input type="text" value={uso} onChange={(e) => setUso(e.target.value)} placeholder="Custodia" list="usos-arma" />
                <datalist id="usos-arma"><option value="Custodia" /></datalist>
              </div>
            </div>
            <div className="form-group">
              <label>Notas</label>
              <textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving}>{saving ? 'Guardando...' : arma ? 'Guardar cambios' : 'Registrar arma'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Asignar un arma disponible a un guardia, a un puesto o a ambos (un guardia en un puesto). */
export function AsignarArmaModal({
  arma,
  puestos,
  onClose,
  onSaved,
}: {
  arma: Arma;
  puestos: { id: number; texto: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [guardia, setGuardia] = useState({ nombre: '', cedula: '' });
  const [puestoId, setPuestoId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!guardia.cedula && !puestoId) return setError('Elige un guardia, un puesto o ambos.');
    setSaving(true);
    setError('');
    try {
      await asignarArma(arma.id, {
        puestoId: puestoId ? Number(puestoId) : null,
        guardiaCedula: guardia.cedula || null,
        guardiaNombre: guardia.nombre || null,
      });
      onSaved();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo asignar el arma.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Asignar arma {arma.serie}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <EmpleadoSelect label="Guardia" source="OPERACIONES" value={guardia} onChange={setGuardia} />
            <div className="form-group">
              <label>Puesto</label>
              <select value={puestoId} onChange={(e) => setPuestoId(e.target.value)}>
                <option value="">-- Sin puesto --</option>
                {puestos.map((p) => <option key={p.id} value={p.id}>{p.texto}</option>)}
              </select>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving}>{saving ? 'Asignando...' : 'Asignar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export type AccionArma = 'DEVOLVER' | 'MANTENIMIENTO' | 'BAJA';

const TEXTOS: Record<AccionArma, { titulo: string; boton: string; etiqueta: string; obligatorio: boolean; ayuda: string }> = {
  DEVOLVER: { titulo: 'Devolver arma', boton: 'Devolver al rastrillo', etiqueta: 'Observación', obligatorio: false, ayuda: 'Queda disponible en el rastrillo. Ej: estado en que vuelve.' },
  MANTENIMIENTO: { titulo: 'Enviar a mantenimiento', boton: 'Enviar a mantenimiento', etiqueta: 'Qué necesita', obligatorio: true, ayuda: 'No se podrá asignar hasta que la reactives.' },
  BAJA: { titulo: 'Dar de baja el arma', boton: 'Dar de baja', etiqueta: 'Motivo de la baja', obligatorio: true, ayuda: 'Deja de contar como arma de la empresa. El historial se conserva.' },
};

/** Devolver, mandar a mantenimiento o dar de baja: las tres piden (o permiten) una nota que queda en el historial. */
export function AccionArmaModal({ arma, accion, onClose, onSaved }: { arma: Arma; accion: AccionArma; onClose: () => void; onSaved: () => void }) {
  const t = TEXTOS[accion];
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (t.obligatorio && !motivo.trim()) return setError(`Escribe: ${t.etiqueta.toLowerCase()}.`);
    setSaving(true);
    setError('');
    try {
      if (accion === 'DEVOLVER') await devolverArma(arma.id, motivo.trim() || undefined);
      else if (accion === 'MANTENIMIENTO') await mantenimientoArma(arma.id, motivo.trim());
      else await bajaArma(arma.id, motivo.trim());
      onSaved();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo completar la acción.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{t.titulo} {arma.serie}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <div className="form-group">
              <label>{t.etiqueta}{t.obligatorio ? ' *' : ''}</label>
              <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} />
              <small style={{ color: '#718096' }}>{t.ayuda}</small>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving} style={accion === 'BAJA' ? { background: '#c53030' } : undefined}>{saving ? 'Guardando...' : t.boton}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const TIPOS_MANT = Object.keys(TIPO_MANTENIMIENTO_LABEL) as TipoMantenimiento[];
const TRABAJOS_MANT = Object.keys(TRABAJO_MANTENIMIENTO_LABEL) as TrabajoMantenimiento[];
const RESULTADOS_MANT = Object.keys(RESULTADO_MANTENIMIENTO_LABEL) as ResultadoMantenimiento[];
const MAX_PIEZAS = 10;

/**
 * Registrar un mantenimiento (la revisión a fondo del arma: qué tipo fue, qué trabajos se hicieron, qué piezas se
 * cambiaron y cómo quedó), corregir uno ya registrado o, con `modo="VUELTA"`, marcar que el arma volvió del
 * mantenimiento: ahí además de guardar el registro el arma queda disponible. Si el resultado es «No apta» y el arma
 * está disponible, se ofrece pasarla a estado «En mantenimiento» (el mismo paso de «Enviar a mantenimiento»).
 */
export function MantenimientoArmaModal({
  arma,
  mantenimiento,
  modo = 'REGISTRO',
  onClose,
  onSaved,
}: {
  arma: Arma;
  mantenimiento?: MantenimientoArma | null;
  modo?: 'REGISTRO' | 'VUELTA';
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fecha, setFecha] = useState(mantenimiento?.fecha ?? hoyEcuador());
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [realizadoPor, setRealizadoPor] = useState(mantenimiento?.realizadoPor ?? '');
  const [tipo, setTipo] = useState<TipoMantenimiento | ''>(mantenimiento?.tipo ?? '');
  const [resultado, setResultado] = useState<ResultadoMantenimiento | ''>(mantenimiento?.resultado ?? '');
  const [trabajos, setTrabajos] = useState<TrabajoMantenimiento[]>(mantenimiento?.trabajos ?? []);
  const [piezas, setPiezas] = useState<string[]>(mantenimiento?.piezas?.length ? mantenimiento.piezas : ['']);
  const [costo, setCosto] = useState(mantenimiento?.costo != null ? String(mantenimiento.costo) : '');
  const [observaciones, setObservaciones] = useState(mantenimiento?.observaciones ?? '');
  const [aMantenimiento, setAMantenimiento] = useState(true);
  const [yaGuardado, setYaGuardado] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);
  const vuelta = modo === 'VUELTA';
  const cambioPiezas = trabajos.includes('CAMBIO_PIEZAS');
  // «No apta» en un arma disponible: se puede sacar de servicio en el mismo paso. Si está asignada, primero se devuelve.
  const ofreceSalir = !vuelta && !mantenimiento && resultado === 'NO_APTA' && arma.estado === 'DISPONIBLE';

  const alternarTrabajo = (t: TrabajoMantenimiento) =>
    setTrabajos((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!fecha || fechaInvalida) return setError('Escribe una fecha válida (entre 1950 y 2100).');
    if (fecha < FECHA_MIN || fecha > FECHA_MAX) return setError('La fecha debe estar entre 1950 y 2100.');
    if (!realizadoPor.trim()) return setError('Escribe quién hizo el mantenimiento: la persona o el taller.');
    if (!tipo) return setError('Elige el tipo de mantenimiento.');
    if (!resultado) return setError('Elige cómo quedó el arma: el resultado del mantenimiento.');
    const piezasLimpias = cambioPiezas ? piezas.map((p) => p.trim()).filter(Boolean) : [];
    if (cambioPiezas && piezasLimpias.length === 0) return setError('Escribe qué piezas se cambiaron, o desmarca «Cambio de piezas».');
    const costoTxt = costo.trim().replace(',', '.');
    if (costoTxt && (!/^\d+(\.\d{1,2})?$/.test(costoTxt) || Number(costoTxt) > 1_000_000)) return setError('El costo debe ser un valor en dólares, por ejemplo 35 o 35.50.');
    setSaving(true);
    setError('');
    try {
      if (!yaGuardado) {
        const datos = {
          fecha,
          realizadoPor: realizadoPor.trim(),
          observaciones: observaciones.trim() || null,
          tipo,
          resultado,
          trabajos,
          piezas: piezasLimpias,
          costo: costoTxt ? Number(costoTxt) : null,
        };
        if (vuelta) await reactivarArma(arma.id, { ...datos, observaciones: datos.observaciones ?? undefined });
        else if (mantenimiento) await corregirMantenimientoArma(arma.id, mantenimiento.id, datos);
        else await registrarMantenimientoArma(arma.id, datos);
        setYaGuardado(true);
      }
      if (ofreceSalir && aMantenimiento) {
        try {
          await mantenimientoArma(arma.id, `No apta tras el mantenimiento del ${formatoFecha(fecha)}: requiere reparación.`);
        } catch (err) {
          setError(`El mantenimiento quedó registrado, pero no se pudo pasar el arma a «En mantenimiento»: ${mensajeError(err, 'inténtalo desde el menú de la fila.')}`);
          return;
        }
      }
      onSaved();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el mantenimiento.'));
    } finally {
      setSaving(false);
    }
  };

  const titulo = vuelta ? 'Volvió del mantenimiento' : mantenimiento ? 'Corregir mantenimiento' : 'Registrar mantenimiento';
  const fila = { display: 'flex', gap: 16, flexWrap: 'wrap' as const };
  const aviso = { background: '#fffaf0', border: '1px solid #fbd38d', borderRadius: 8, padding: '10px 12px', marginBottom: 14, fontSize: '0.88rem' };
  return (
    <div className="modal-overlay" style={{ zIndex: 1050 }} onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{titulo} · {arma.serie}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <div style={fila}>
              <div className="form-group" style={{ flex: '1 1 200px' }}>
                <label>{vuelta ? 'Fecha en que volvió *' : 'Fecha del mantenimiento *'}</label>
                <DateInput value={fecha} onChange={setFecha} min={FECHA_MIN} max={FECHA_MAX} required onInvalidoChange={setFechaInvalida} />
                <small style={{ color: '#718096' }}>
                  {vuelta ? 'Queda en el historial y el arma vuelve a estar disponible.' : 'Pasada o futura. No cambia el estado del arma.'}
                </small>
              </div>
              <div className="form-group" style={{ flex: '2 1 260px' }}>
                <label>Quién lo hizo *</label>
                <input type="text" value={realizadoPor} onChange={(e) => setRealizadoPor(e.target.value)} maxLength={150} placeholder="Armero Juan Pérez o nombre del taller" />
              </div>
            </div>
            <div style={fila}>
              <div className="form-group" style={{ flex: '1 1 240px' }}>
                <label>Tipo de mantenimiento *</label>
                <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoMantenimiento | '')}>
                  <option value="">-- Elige --</option>
                  {TIPOS_MANT.map((t) => <option key={t} value={t}>{TIPO_MANTENIMIENTO_LABEL[t]}</option>)}
                </select>
              </div>
              <div className="form-group" style={{ flex: '1 1 240px' }}>
                <label>Resultado *</label>
                <select value={resultado} onChange={(e) => setResultado(e.target.value as ResultadoMantenimiento | '')}>
                  <option value="">-- Elige --</option>
                  {RESULTADOS_MANT.map((r) => <option key={r} value={r}>{RESULTADO_MANTENIMIENTO_LABEL[r]}</option>)}
                </select>
              </div>
            </div>
            {ofreceSalir && (
              <div style={aviso}>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontWeight: 600, cursor: 'pointer', margin: 0 }}>
                  <input type="checkbox" checked={aMantenimiento} onChange={(e) => setAMantenimiento(e.target.checked)} style={{ width: 'auto', marginTop: 3 }} />
                  <span>
                    Pasar el arma a «En mantenimiento»
                    <span style={{ display: 'block', fontWeight: 400, color: '#718096' }}>Queda fuera de servicio y no se podrá asignar hasta que marques «Volvió del mantenimiento».</span>
                  </span>
                </label>
              </div>
            )}
            {!vuelta && !mantenimiento && resultado === 'NO_APTA' && arma.estado === 'ASIGNADA' && (
              <div style={aviso}>
                El arma salió «No apta» pero está asignada: para sacarla de servicio primero devuélvela al rastrillo (menú ⋯ de la fila) y luego envíala a mantenimiento.
              </div>
            )}
            {vuelta && resultado === 'NO_APTA' && (
              <div style={aviso}>
                El resultado es «No apta», pero al guardar el arma quedará disponible. Si todavía no está lista, cancela y regístralo cuando vuelva.
              </div>
            )}
            <div className="form-group">
              <label>Trabajos realizados</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '6px 16px' }}>
                {TRABAJOS_MANT.map((t) => (
                  <label key={t} style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500, cursor: 'pointer', margin: 0 }}>
                    <input type="checkbox" checked={trabajos.includes(t)} onChange={() => alternarTrabajo(t)} style={{ width: 'auto' }} />
                    {TRABAJO_MANTENIMIENTO_LABEL[t]}
                  </label>
                ))}
              </div>
            </div>
            {cambioPiezas && (
              <div className="form-group">
                <label>Piezas cambiadas *</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {piezas.map((p, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="text"
                        value={p}
                        maxLength={80}
                        onChange={(e) => setPiezas((l) => l.map((x, k) => (k === i ? e.target.value : x)))}
                        placeholder="Percutor, resorte recuperador, extractor..."
                        aria-label={`Pieza ${i + 1}`}
                      />
                      {piezas.length > 1 && (
                        <button type="button" className="btn-secondary icon-btn" title="Quitar pieza" aria-label={`Quitar pieza ${i + 1}`} onClick={() => setPiezas((l) => l.filter((_, k) => k !== i))}>
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {piezas.length < MAX_PIEZAS && (
                  <button type="button" className="btn-secondary" style={{ marginTop: 8, alignSelf: 'flex-start' }} onClick={() => setPiezas((l) => [...l, ''])}>
                    + Agregar otra pieza
                  </button>
                )}
              </div>
            )}
            <div style={fila}>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Costo (opcional)</label>
                <input type="text" inputMode="decimal" value={costo} onChange={(e) => setCosto(e.target.value)} placeholder="$ 0.00" />
              </div>
              <div className="form-group" style={{ flex: '3 1 320px' }}>
                <label>Observaciones</label>
                <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={2} maxLength={1000} />
              </div>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>{yaGuardado ? 'Cerrar' : 'Cancelar'}</button>
            <button type="submit" className="auth-btn" disabled={saving}>{saving ? 'Guardando...' : vuelta ? 'Guardar y reactivar' : yaGuardado ? 'Reintentar' : 'Guardar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ───────────── Ficha: estado de mantenimiento + historial completo del arma ─────────────

const EVENTO_ORDEN = ['MANT', 'ASIGNACION', 'DEVOLUCION', 'MANTENIMIENTO', 'REACTIVACION', 'BAJA', 'EDICION', 'ALTA'];
const EVENTO_ETIQUETA: Record<string, string> = {
  MANT: 'Mantenimiento (revisión)',
  ALTA: 'Registro del arma',
  ASIGNACION: 'Asignación',
  DEVOLUCION: 'Devolución',
  MANTENIMIENTO: 'Salió a mantenimiento',
  REACTIVACION: 'Volvió del mantenimiento',
  BAJA: 'Baja',
  EDICION: 'Datos editados',
};

interface FilaHistorial {
  clave: string;
  /** Día AAAA-MM-DD (de Ecuador) del suceso. */
  dia: string;
  /** Para ordenar: lo más reciente arriba. */
  orden: string;
  evento: string;
  quien: string;
  quien2?: string;
  detalle: string;
  mant?: MantenimientoArma;
}

const diaEcuador = (iso: string) => new Date(Date.parse(iso) - 5 * 3600000).toISOString().slice(0, 10);

/**
 * Ficha de un arma: su estado de mantenimiento con «Registrar mantenimiento» y el historial COMPLETO (mantenimientos con
 * lo que se les hizo, asignaciones, devoluciones, salidas y regresos de mantenimiento, bajas y ediciones), lo más
 * reciente arriba y con el filtro de cada columna.
 */
export function HistorialArmaModal({
  arma,
  puedeEscribir,
  onClose,
  onCambio,
}: {
  arma: Arma;
  puedeEscribir: boolean;
  onClose: () => void;
  /** Se avisó un cambio en los mantenimientos: la tabla de armas debe recargarse. */
  onCambio: () => void;
}) {
  const [eventos, setEventos] = useState<EventoArma[] | null>(null);
  const [mants, setMants] = useState<MantenimientoArma[] | null>(null);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);
  const [editando, setEditando] = useState<MantenimientoArma | 'nuevo' | null>(null);
  const [borrando, setBorrando] = useState<MantenimientoArma | null>(null);
  const [borrandoEnCurso, setBorrandoEnCurso] = useState(false);
  const [actual, setActual] = useState<Arma>(arma);
  const puedeEditar = puedeEscribir && actual.estado !== 'BAJA';

  const cargarMants = () =>
    getMantenimientosArma(arma.id).then(setMants).catch((err) => setError(mensajeError(err, 'No se pudieron cargar los mantenimientos.')));
  const cargarEventos = () =>
    getEventosArma(arma.id).then(setEventos).catch((err) => setError(mensajeError(err, 'No se pudo cargar el historial.')));
  useEffect(() => {
    cargarEventos();
    cargarMants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arma.id]);

  // Tras guardar o borrar: recarga el historial, el estado de mantenimiento de la ficha y la tabla de atrás.
  const refrescar = () => {
    setError('');
    cargarMants();
    cargarEventos();
    getArmas().then((todas) => { const nueva = todas.find((x) => x.id === arma.id); if (nueva) setActual(nueva); }).catch(() => undefined);
    onCambio();
  };

  const borrar = async () => {
    if (!borrando) return;
    setBorrandoEnCurso(true);
    try {
      await borrarMantenimientoArma(arma.id, borrando.id);
      setBorrando(null);
      refrescar();
    } catch (err) {
      setBorrando(null);
      setError(mensajeError(err, 'No se pudo borrar el mantenimiento.'));
    } finally {
      setBorrandoEnCurso(false);
    }
  };

  const filasTodas: FilaHistorial[] = useMemo(() => {
    const deMants = (mants ?? []).map((m): FilaHistorial => ({
      clave: `m${m.id}`,
      dia: m.fecha,
      orden: `${m.fecha}T12:00:00`,
      evento: 'MANT',
      quien: m.realizadoPor,
      quien2: `Registró ${m.registradoPorNombre}`,
      detalle: [
        m.tipo ? TIPO_MANTENIMIENTO_LABEL[m.tipo] : '',
        m.resultado ? RESULTADO_MANTENIMIENTO_LABEL[m.resultado] : '',
        m.trabajos.map((t) => TRABAJO_MANTENIMIENTO_LABEL[t]).join(' '),
        m.piezas.join(' '),
        m.observaciones ?? '',
      ].join(' '),
      mant: m,
    }));
    const deEventos = (eventos ?? []).map((e): FilaHistorial => ({
      clave: `e${e.id}`,
      dia: diaEcuador(e.createdAt),
      orden: e.createdAt,
      evento: e.tipo,
      quien: e.porNombre,
      detalle: e.detalle ?? '',
    }));
    return [...deMants, ...deEventos].sort((a, b) => (a.orden < b.orden ? 1 : a.orden > b.orden ? -1 : 0));
  }, [mants, eventos]);

  const cf = useColumnFilters<FilaHistorial>(filasTodas, [
    { key: 'dia', etiqueta: 'Fecha', tipo: 'fecha', getValue: (f) => f.dia },
    { key: 'evento', etiqueta: 'Evento', tipo: 'valores', orden: EVENTO_ORDEN, getValues: (f) => ({ valor: f.evento, etiqueta: EVENTO_ETIQUETA[f.evento] ?? f.evento }) },
    { key: 'detalle', etiqueta: 'Qué pasó', tipo: 'texto', getValue: (f) => f.detalle },
    { key: 'quien', etiqueta: 'Quién', tipo: 'texto', getValue: (f) => `${f.quien} ${f.quien2 ?? ''}` },
  ]);

  const color = COLOR_MANTENIMIENTO[actual.mantenimiento];
  const cargando = (!mants || !eventos) && !error;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Ficha del arma {arma.serie}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          {error && <div ref={errorRef} className="form-error">{error}</div>}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
            <div>
              <h4 style={{ margin: 0, fontSize: '1rem', color: 'var(--azul-oscuro)' }}>
                Mantenimiento{' '}
                <span className="status-badge" style={{ background: color.bg, color: color.fg, marginLeft: 6 }}>{ESTADO_MANTENIMIENTO_LABEL[actual.mantenimiento]}</span>
                {actual.ultimoResultadoMantenimiento === 'NO_APTA' && (
                  <span className="status-badge" style={{ background: COLOR_RESULTADO.NO_APTA.bg, color: COLOR_RESULTADO.NO_APTA.fg, marginLeft: 6 }}>Último resultado: no apta</span>
                )}
              </h4>
              <div style={{ fontSize: '0.8rem', color: '#718096', marginTop: 4 }}>
                {actual.ultimoMantenimiento
                  ? `Último: ${formatoFecha(actual.ultimoMantenimiento)}. Toca otro el ${formatoFecha(actual.proximoMantenimiento)}.`
                  : 'Todavía no tiene mantenimientos registrados.'}
              </div>
            </div>
            {puedeEditar && (
              <button type="button" className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setEditando('nuevo')}>
                <ClipboardCheck size={16} /> Registrar mantenimiento
              </button>
            )}
          </div>

          <h4 style={{ margin: '16px 0 8px', fontSize: '1rem', color: 'var(--azul-oscuro)' }}>Historial del arma</h4>
          <ChipsFiltros cf={cf} />
          {cargando && <div className="loading-state">Cargando...</div>}
          {!cargando && filasTodas.length === 0 && <div className="empty-state" style={{ padding: 16 }}>Esta arma todavía no tiene historial.</div>}
          {filasTodas.length > 0 && (
            <div className="tasks-table-wrapper">
              <table className="tasks-table" style={{ tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={{ width: 130 }}>Fecha <ColumnFilter cf={cf} col="dia" orden={cf.ordenDe('dia')} /></th>
                    <th style={{ width: 215 }}>Evento <ColumnFilter cf={cf} col="evento" orden={cf.ordenDe('evento')} /></th>
                    <th>Qué pasó <ColumnFilter cf={cf} col="detalle" orden={cf.ordenDe('detalle')} /></th>
                    <th style={{ width: 200 }}>Quién <ColumnFilter cf={cf} col="quien" orden={cf.ordenDe('quien')} /></th>
                    {puedeEditar && <th className="col-acciones" style={{ width: 84 }}><span className="visually-hidden">Acciones</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {cf.filas.length === 0 && (
                    <FilaSinResultados columnas={puedeEditar ? 5 : 4} mensaje="No hay eventos que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
                  )}
                  {cf.filas.map((f) => (
                    <tr key={f.clave}>
                      <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>{formatoFecha(f.dia)}</td>
                      <td style={{ verticalAlign: 'top', fontWeight: 600, fontSize: '0.88rem' }}>{EVENTO_ETIQUETA[f.evento] ?? f.evento}</td>
                      <td style={{ verticalAlign: 'top', fontSize: '0.85rem', whiteSpace: 'normal' }}>{f.mant ? <DetalleMantenimiento m={f.mant} /> : f.detalle || '—'}</td>
                      <td style={{ verticalAlign: 'top', fontSize: '0.85rem', whiteSpace: 'normal' }}>
                        {f.quien}
                        {f.quien2 && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{f.quien2}</div>}
                      </td>
                      {puedeEditar && (
                        <td className="col-acciones" style={{ verticalAlign: 'top' }}>
                          {f.mant && (
                            <div className="acciones-iconos">
                              <button type="button" className="btn-secondary icon-btn" title="Corregir" aria-label="Corregir mantenimiento" onClick={() => setEditando(f.mant!)}><Pencil size={14} /></button>
                              <button type="button" className="btn-secondary icon-btn" title="Borrar" aria-label="Borrar mantenimiento" onClick={() => setBorrando(f.mant!)}><Trash2 size={14} /></button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>

      {editando && (
        <MantenimientoArmaModal
          arma={actual}
          mantenimiento={editando === 'nuevo' ? null : editando}
          onClose={() => { setEditando(null); }}
          onSaved={() => { setEditando(null); refrescar(); }}
        />
      )}
      {borrando && (
        <ConfirmDialog
          title="Borrar mantenimiento"
          danger
          message={`¿Borrar el mantenimiento del ${formatoFecha(borrando.fecha)} (${borrando.realizadoPor})? Esta acción no se puede deshacer.`}
          confirmLabel={borrandoEnCurso ? 'Borrando...' : 'Borrar'}
          onConfirm={borrar}
          onCancel={() => setBorrando(null)}
        />
      )}
    </div>
  );
}

/** Lo que se le hizo al arma en un mantenimiento: tipo y resultado, trabajos, piezas cambiadas, costo y observaciones. */
function DetalleMantenimiento({ m }: { m: MantenimientoArma }) {
  const etiqueta = { color: '#718096' } as const;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <div>
        {m.tipo ? <strong>{TIPO_MANTENIMIENTO_LABEL[m.tipo]}</strong> : <span style={etiqueta}>Sin tipo indicado</span>}
        {m.resultado && (
          <span className="status-badge" style={{ background: COLOR_RESULTADO[m.resultado].bg, color: COLOR_RESULTADO[m.resultado].fg, marginLeft: 8 }}>
            {RESULTADO_MANTENIMIENTO_LABEL[m.resultado]}
          </span>
        )}
      </div>
      {m.trabajos.length > 0 && <div><span style={etiqueta}>Trabajos: </span>{m.trabajos.map((t) => TRABAJO_MANTENIMIENTO_LABEL[t]).join(', ')}</div>}
      {m.piezas.length > 0 && <div><span style={etiqueta}>Piezas cambiadas: </span>{m.piezas.join(', ')}</div>}
      {m.costo != null && <div><span style={etiqueta}>Costo: </span>${m.costo.toFixed(2)}</div>}
      {m.observaciones && <div><span style={etiqueta}>Observaciones: </span>{m.observaciones}</div>}
    </div>
  );
}
