import { useState, useEffect, useRef } from 'react';
import { X, Plus, Pencil, Trash2, Check, Settings2, EyeOff, Eye } from 'lucide-react';
import {
  getContractDatosContrato,
  createContractDatoContrato,
  updateContractDatoContrato,
  deleteContractDatoContrato,
  type ContractDatoContrato,
} from '../../services/personal.service';
import ConfirmDialog from '../common/ConfirmDialog';

/** Mensaje corto del servidor si lo hay (puede venir como lista); si no, el de respaldo. */
function mensajeError(err: unknown, respaldo: string): string {
  const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (Array.isArray(m)) return m.filter(Boolean).join(' ') || respaldo;
  return typeof m === 'string' && m.trim() ? m : respaldo;
}

// Columnas de cada fila: nombre | insignia | lápiz | acción. Fijas para que todo quede alineado.
const FILA: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) 150px 32px 96px',
  alignItems: 'center',
  columnGap: '10px',
  padding: '8px 12px',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  background: '#fff',
};

const INSIGNIA: React.CSSProperties = {
  justifySelf: 'center',
  fontSize: '0.68rem',
  fontWeight: 700,
  letterSpacing: '0.03em',
  whiteSpace: 'nowrap',
};

const TITULO_SECCION: React.CSSProperties = {
  margin: '0 0 8px',
  fontSize: '0.78rem',
  fontWeight: 700,
  color: 'var(--azul-oscuro)',
};

function Insignia({ sistema }: { sistema: boolean }) {
  return sistema ? (
    <span className="status-badge" style={{ ...INSIGNIA, background: '#eef2f7', color: '#475569' }} title="Se llena solo al generar el documento">
      DEL SISTEMA
    </span>
  ) : (
    <span className="status-badge" style={{ ...INSIGNIA, background: '#e9d8fd', color: '#6b46c1' }} title="Su valor se escribe en cada plantilla">
      VALOR POR PLANTILLA
    </span>
  );
}

/**
 * Datos del contrato que la empresa puede usar en «Autocompletar con → Datos del contrato» de una
 * plantilla. Los del sistema (fecha, empresa…) se llenan solos y solo se pueden renombrar u ocultar;
 * los propios (Jornada, Plazo…) se crean aquí y su valor se escribe en cada plantilla.
 * Mismo formato que «Configurar campos» de la ficha de guardias.
 */
export default function DatosContratoConfigModal({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const [datos, setDatos] = useState<ContractDatoContrato[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  const [nuevo, setNuevo] = useState('');
  const [nuevoHabitual, setNuevoHabitual] = useState('');
  const [agregando, setAgregando] = useState(false);

  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [editandoLabel, setEditandoLabel] = useState('');
  const [editandoHabitual, setEditandoHabitual] = useState('');
  // Fila con una acción en curso (renombrar, ocultar, mostrar): bloquea sus botones.
  const [ocupadoId, setOcupadoId] = useState<number | null>(null);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<ContractDatoContrato | null>(null);
  const [eliminando, setEliminando] = useState(false);

  // El banner se pinta arriba del cuerpo con scroll: si la persona ya bajó, hay que llevarla a él.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const cargar = () => {
    setLoading(true);
    getContractDatosContrato()
      .then(setDatos)
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los datos del contrato. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  };

  useEffect(cargar, []);

  // Del sistema primero y propios después, cada grupo en su orden.
  const ordenados = [...datos].sort((a, b) => Number(!a.sistema) - Number(!b.sistema) || a.order - b.order);
  const activos = ordenados.filter((d) => d.activo);
  const ocultos = ordenados.filter((d) => !d.activo);

  const agregar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const label = nuevo.trim();
    if (!label) return;
    setAgregando(true);
    setError('');
    try {
      await createContractDatoContrato(label, nuevoHabitual.trim() || undefined);
      setNuevo('');
      setNuevoHabitual('');
      cargar();
      onChanged?.();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo agregar el dato. Inténtalo de nuevo.'));
    } finally {
      setAgregando(false);
    }
  };

  const abrirEdicion = (d: ContractDatoContrato) => {
    setError('');
    setEditandoId(d.id);
    setEditandoLabel(d.label);
    setEditandoHabitual(d.valorHabitual || '');
  };

  const cancelarEdicion = () => {
    setEditandoId(null);
    setError('');
  };

  const guardarNombre = async (d: ContractDatoContrato) => {
    const label = editandoLabel.trim();
    if (!label) {
      setError('El nombre del dato no puede quedar vacío.');
      return;
    }
    const habitual = editandoHabitual.trim();
    const cambiaHabitual = !d.sistema && habitual !== (d.valorHabitual || '');
    if (label === d.label && !cambiaHabitual) {
      setEditandoId(null);
      return;
    }
    setOcupadoId(d.id);
    setError('');
    try {
      await updateContractDatoContrato(d.id, {
        ...(label !== d.label ? { label } : {}),
        ...(cambiaHabitual ? { valorHabitual: habitual } : {}),
      });
      setEditandoId(null);
      cargar();
      onChanged?.();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cambiar el nombre. Inténtalo de nuevo.'));
    } finally {
      setOcupadoId(null);
    }
  };

  const cambiarActivo = async (d: ContractDatoContrato, activo: boolean) => {
    setOcupadoId(d.id);
    setError('');
    try {
      await updateContractDatoContrato(d.id, { activo });
      cargar();
      onChanged?.();
    } catch (err) {
      setError(mensajeError(err, activo ? 'No se pudo mostrar el dato. Inténtalo de nuevo.' : 'No se pudo ocultar el dato. Inténtalo de nuevo.'));
    } finally {
      setOcupadoId(null);
    }
  };

  const confirmarEliminar = async () => {
    const d = confirmandoEliminar;
    if (!d) return;
    setEliminando(true);
    setError('');
    try {
      await deleteContractDatoContrato(d.id);
      setConfirmandoEliminar(null);
      cargar();
      onChanged?.();
    } catch (err) {
      setConfirmandoEliminar(null);
      setError(mensajeError(err, 'No se pudo eliminar el dato. Inténtalo de nuevo.'));
    } finally {
      setEliminando(false);
    }
  };

  const filaEnEdicion = (d: ContractDatoContrato) => (
    <div
      key={d.id}
      style={{
        display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '12px',
        border: '1px solid var(--azul-claro)', borderRadius: '10px', background: 'rgba(18, 55, 95, 0.04)',
      }}
    >
      <div className="form-group" style={{ flex: '1 1 220px', margin: 0 }}>
        {!d.sistema && <label>Nombre del dato</label>}
        <input
          type="text"
          value={editandoLabel}
          onChange={(e) => setEditandoLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); guardarNombre(d); }
            if (e.key === 'Escape') cancelarEdicion();
          }}
          maxLength={80}
          aria-label="Nombre del dato"
          autoFocus
        />
      </div>
      {!d.sistema && (
        <div className="form-group" style={{ flex: '1 1 220px', margin: 0 }}>
          <label>Valor habitual</label>
          <input
            type="text"
            value={editandoHabitual}
            onChange={(e) => setEditandoHabitual(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); guardarNombre(d); }
              if (e.key === 'Escape') cancelarEdicion();
            }}
            maxLength={300}
            placeholder="Ej: 40 horas semanales"
          />
        </div>
      )}
      <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto', alignSelf: 'flex-end' }}>
        <button type="button" className="btn-secondary" onClick={cancelarEdicion} style={{ padding: '7px 12px', fontSize: '0.8rem' }}>
          Cancelar
        </button>
        <button
          type="button"
          className="auth-btn"
          onClick={() => guardarNombre(d)}
          disabled={ocupadoId === d.id}
          style={{ padding: '7px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px' }}
        >
          <Check size={14} /> {ocupadoId === d.id ? 'Guardando...' : 'Guardar'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal modal-xl" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Settings2 size={17} /> Configurar datos del contrato
            </h3>
            <button className="modal-close" onClick={onClose} aria-label="Cerrar">
              <X size={16} />
            </button>
          </div>

          <div className="modal-body">
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>
              Estos datos aparecen en «Autocompletar con → Datos del contrato» al configurar una plantilla. Los del sistema se llenan solos al generar el documento; los que agregues tú llevan un valor en cada plantilla, que arranca con su valor habitual.
            </p>

            {error && <div ref={errorRef} className="form-error" style={{ margin: 0 }}>{error}</div>}

            {loading ? (
              <div className="loading-state">Cargando datos...</div>
            ) : (
              <>
                <div>
                  <p style={TITULO_SECCION}>Datos activos</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {activos.length === 0 && (
                      <p style={{ fontSize: '0.82rem', color: '#94a3b8', margin: 0 }}>No hay datos activos. Agrega uno abajo o muestra de nuevo uno oculto.</p>
                    )}
                    {activos.map((d) => {
                      if (editandoId === d.id) return filaEnEdicion(d);
                      const ocupado = ocupadoId === d.id;
                      return (
                        <div key={d.id} style={FILA}>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: 'block', fontWeight: 600, color: 'var(--azul-oscuro)', overflowWrap: 'anywhere' }}>{d.label}</span>
                            {!d.sistema && (
                              <span style={{ display: 'block', fontSize: '0.75rem', color: '#718096', overflowWrap: 'anywhere' }}>
                                {d.valorHabitual ? `Valor habitual: ${d.valorHabitual}` : 'Sin valor habitual: se toma el primero que escribas en una plantilla'}
                              </span>
                            )}
                          </span>
                          <Insignia sistema={d.sistema} />
                          <button
                            type="button"
                            className="btn-secondary icon-btn"
                            style={{ width: 32, height: 32 }}
                            onClick={() => abrirEdicion(d)}
                            title={d.sistema ? 'Cambiar nombre' : 'Cambiar nombre o valor habitual'}
                            aria-label={`Editar ${d.label}`}
                          >
                            <Pencil size={14} />
                          </button>
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            {d.sistema ? (
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: '6px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px', height: 32 }}
                                onClick={() => cambiarActivo(d, false)}
                                disabled={ocupado}
                                title="Deja de ofrecerlo en «Autocompletar con»"
                              >
                                <EyeOff size={13} /> Ocultar
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn-secondary icon-btn"
                                style={{ width: 32, height: 32, color: '#c53030' }}
                                onClick={() => { setError(''); setConfirmandoEliminar(d); }}
                                title="Eliminar dato"
                                aria-label={`Eliminar ${d.label}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {ocultos.length > 0 && (
                  <div>
                    <p style={TITULO_SECCION}>Ocultos</p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {ocultos.map((d) => (
                        <div key={d.id} style={{ ...FILA, gridTemplateColumns: 'minmax(0, 1fr) 150px auto', background: '#f8fafc' }}>
                          <span style={{ fontWeight: 600, color: '#64748b', minWidth: 0, overflowWrap: 'anywhere' }}>{d.label}</span>
                          <Insignia sistema={d.sistema} />
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '6px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '5px', height: 32 }}
                            onClick={() => cambiarActivo(d, true)}
                            disabled={ocupadoId === d.id}
                          >
                            <Eye size={13} /> Mostrar de nuevo
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            <form
              onSubmit={agregar}
              style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px' }}
            >
              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
                <div className="form-group" style={{ flex: '1 1 auto', margin: 0, minWidth: 0 }}>
                  <label htmlFor="nuevo-dato-contrato">Nombre del dato</label>
                  <input
                    id="nuevo-dato-contrato"
                    type="text"
                    value={nuevo}
                    onChange={(e) => setNuevo(e.target.value)}
                    placeholder="Ej: Jornada"
                    maxLength={80}
                  />
                </div>
                <div className="form-group" style={{ flex: '1 1 auto', margin: 0, minWidth: 0 }}>
                  <label htmlFor="nuevo-dato-habitual">Valor habitual (opcional)</label>
                  <input
                    id="nuevo-dato-habitual"
                    type="text"
                    value={nuevoHabitual}
                    onChange={(e) => setNuevoHabitual(e.target.value)}
                    placeholder="Ej: 40 horas semanales"
                    maxLength={300}
                  />
                </div>
                <button
                  type="submit"
                  className="auth-btn"
                  disabled={agregando || !nuevo.trim()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', flex: '0 0 auto' }}
                >
                  <Plus size={15} /> {agregando ? 'Agregando...' : 'Agregar dato'}
                </button>
              </div>
              <p style={{ margin: '8px 0 0', fontSize: '0.75rem', color: '#718096' }}>
                El valor habitual se pone solo en cada plantilla que aún no lo tenga; en cada una puedes cambiarlo.
              </p>
            </form>
          </div>

          <div className="modal-actions">
            <button className="btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>

      {confirmandoEliminar && (
        <ConfirmDialog
          title="Eliminar dato"
          message={`¿Eliminar el dato «${confirmandoEliminar.label}»? Las plantillas que lo usen quedarán con ese campo en manual, y se pierde el valor que escribiste en cada una. No se puede deshacer.`}
          confirmLabel={eliminando ? 'Eliminando...' : 'Sí, eliminar'}
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => { if (!eliminando) setConfirmandoEliminar(null); }}
        />
      )}
    </>
  );
}
