import { useState, useEffect, useRef } from 'react';
import { X, Plus, Pencil, Trash2, Check, Settings2 } from 'lucide-react';
import {
  getContractDatosContrato,
  createContractDatoContrato,
  updateContractDatoContrato,
  deleteContractDatoContrato,
  type ContractDatoContrato,
  type DatoContratoCambios,
} from '../../services/personal.service';
import ConfirmDialog from '../common/ConfirmDialog';
import ValorDatoContratoInput from './ValorDatoContratoInput';
import {
  TIPOS_DATO_CONTRATO,
  nombreTipoDato,
  errorValorDato,
  errorOpciones,
  opcionesDesdeTexto,
  type TipoDatoContrato,
} from '../../utils/datoContratoTipo';

const ayudaTipo = (t: TipoDatoContrato) => TIPOS_DATO_CONTRATO.find((x) => x.value === t)?.ayuda ?? '';

const ERROR_CAMPO: React.CSSProperties = { display: 'block', marginTop: 4, fontSize: '0.72rem', color: '#c53030' };
const AYUDA_CAMPO: React.CSSProperties = { display: 'block', marginTop: 4, fontSize: '0.72rem', color: '#718096' };

/** Selector de tipo con el mismo formato que los demás campos. */
function SelectorTipo({ id, value, onChange }: { id: string; value: TipoDatoContrato; onChange: (t: TipoDatoContrato) => void }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as TipoDatoContrato)}>
      {TIPOS_DATO_CONTRATO.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
    </select>
  );
}

/** Opciones de una lista, una por línea. */
function CampoOpciones({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error: string | null }) {
  return (
    <div className="form-group" style={{ margin: 0 }}>
      <label htmlFor={id}>Opciones de la lista (una por línea)</label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        placeholder={'Ej:\nDiurno\nNocturno\nRotativo'}
        style={{ resize: 'vertical', ...(error ? { borderColor: '#c53030' } : {}) }}
      />
      {error && <span style={ERROR_CAMPO}>{error}</span>}
    </div>
  );
}

/** Mensaje corto del servidor si lo hay (puede venir como lista); si no, el de respaldo. */
function mensajeError(err: unknown, respaldo: string): string {
  const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (Array.isArray(m)) return m.filter(Boolean).join(' ') || respaldo;
  return typeof m === 'string' && m.trim() ? m : respaldo;
}

// Columnas de cada fila: nombre | insignia | Editar | Eliminar. Fijas para que todo quede alineado.
const FILA: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) 150px 84px 32px',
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
 * plantilla. Los del sistema (fecha, empresa…) se llenan solos, se renombran y se eliminan (eliminados quedan
 * inactivos para poder agregarlos de nuevo);
 * los propios (Jornada, Plazo…) se crean aquí y su valor se escribe en cada plantilla.
 * Mismo formato que «Configurar campos» de la ficha de guardias.
 */
export default function DatosContratoConfigModal({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const [datos, setDatos] = useState<ContractDatoContrato[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  // Aviso (no error) tras cambiar el tipo de un dato que ya tenía valores en plantillas.
  const [aviso, setAviso] = useState('');
  const avisoRef = useRef<HTMLDivElement>(null);

  const [nuevo, setNuevo] = useState('');
  const [nuevoTipo, setNuevoTipo] = useState<TipoDatoContrato>('TEXTO');
  const [nuevoOpciones, setNuevoOpciones] = useState('');
  const [nuevoHabitual, setNuevoHabitual] = useState('');
  const [agregando, setAgregando] = useState(false);

  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [editandoLabel, setEditandoLabel] = useState('');
  const [editandoHabitual, setEditandoHabitual] = useState('');
  const [editandoTipo, setEditandoTipo] = useState<TipoDatoContrato>('TEXTO');
  const [editandoOpciones, setEditandoOpciones] = useState('');
  // Fila con una acción en curso (renombrar, agregar de nuevo): bloquea sus botones.
  const [ocupadoId, setOcupadoId] = useState<number | null>(null);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<ContractDatoContrato | null>(null);
  const [eliminando, setEliminando] = useState(false);
  // Dato del sistema eliminado que se eligió para volver a agregar.
  const [readdId, setReaddId] = useState('');

  // El banner se pinta arriba del cuerpo con scroll: si la persona ya bajó, hay que llevarla a él.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);
  useEffect(() => {
    if (aviso) avisoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [aviso]);

  // Validación en vivo del formulario de «Agregar dato».
  const nuevoOpcionesLista = opcionesDesdeTexto(nuevoOpciones);
  const nuevoErrorOpciones = nuevoTipo === 'LISTA' && nuevoOpciones.trim() ? errorOpciones(nuevoOpcionesLista) : null;
  const nuevoErrorHabitual = errorValorDato(nuevoTipo, nuevoHabitual, nuevoOpcionesLista);
  const nuevoListo =
    !!nuevo.trim() && !nuevoErrorHabitual && (nuevoTipo !== 'LISTA' || !errorOpciones(nuevoOpcionesLista));

  // Y del dato que se está editando.
  const editOpcionesLista = opcionesDesdeTexto(editandoOpciones);
  const editErrorOpciones = editandoTipo === 'LISTA' ? errorOpciones(editOpcionesLista) : null;
  const editErrorHabitual = errorValorDato(editandoTipo, editandoHabitual, editOpcionesLista);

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
    if (!label || !nuevoListo) return;
    setAgregando(true);
    setError('');
    setAviso('');
    try {
      await createContractDatoContrato(label, nuevoHabitual.trim() || undefined, nuevoTipo, nuevoTipo === 'LISTA' ? nuevoOpcionesLista : undefined);
      setNuevo('');
      setNuevoHabitual('');
      setNuevoTipo('TEXTO');
      setNuevoOpciones('');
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
    setEditandoTipo(d.tipo ?? 'TEXTO');
    setEditandoOpciones((d.opciones ?? []).join('\n'));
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
    if (!d.sistema && (editErrorOpciones || editErrorHabitual)) {
      setError(editErrorOpciones || `Valor habitual: ${editErrorHabitual}`);
      return;
    }
    const habitual = editandoHabitual.trim();
    const cambiaHabitual = !d.sistema && habitual !== (d.valorHabitual || '');
    const opcionesAntes = (d.opciones ?? []).join('\n');
    const cambiaTipo =
      !d.sistema &&
      (editandoTipo !== (d.tipo ?? 'TEXTO') || (editandoTipo === 'LISTA' && editOpcionesLista.join('\n') !== opcionesAntes));
    if (label === d.label && !cambiaHabitual && !cambiaTipo) {
      setEditandoId(null);
      return;
    }
    setOcupadoId(d.id);
    setError('');
    setAviso('');
    try {
      const cambios: DatoContratoCambios = {
        ...(label !== d.label ? { label } : {}),
        ...(cambiaHabitual ? { valorHabitual: habitual } : {}),
        ...(cambiaTipo ? { tipo: editandoTipo, ...(editandoTipo === 'LISTA' ? { opciones: editOpcionesLista } : {}) } : {}),
      };
      const r = await updateContractDatoContrato(d.id, cambios);
      const n = r.plantillasQueNoEncajan ?? 0;
      if (n > 0)
        setAviso(
          `${n === 1 ? '1 plantilla tiene' : `${n} plantillas tienen`} en «${r.label}» un valor que no encaja con el tipo ${nombreTipoDato(r.tipo)}. ` +
            'No se cambió nada en ellas: al abrirlas verás ese dato marcado en rojo para corregirlo.',
        );
      setEditandoId(null);
      cargar();
      onChanged?.();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el cambio. Inténtalo de nuevo.'));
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
      setError(mensajeError(err, activo ? 'No se pudo agregar de nuevo el dato. Inténtalo de nuevo.' : 'No se pudo eliminar el dato. Inténtalo de nuevo.'));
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

  const teclasEdicion = (d: ContractDatoContrato) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); guardarNombre(d); }
    if (e.key === 'Escape') cancelarEdicion();
  };

  const filaEnEdicion = (d: ContractDatoContrato) => (
    <div
      key={d.id}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap', padding: '12px',
        border: '1px solid var(--azul-claro)', borderRadius: '10px', background: 'rgba(18, 55, 95, 0.04)',
      }}
    >
      {d.sistema ? (
        <div className="form-group" style={{ flex: '1 1 220px', margin: 0 }}>
          <input
            type="text"
            value={editandoLabel}
            onChange={(e) => setEditandoLabel(e.target.value)}
            onKeyDown={teclasEdicion(d)}
            maxLength={80}
            aria-label="Nombre del dato"
            autoFocus
          />
        </div>
      ) : (
        <div style={{ flex: '1 1 100%', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 190px minmax(0, 1fr)', gap: '10px', alignItems: 'start' }}>
          <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
            <label htmlFor={`editar-nombre-${d.id}`}>Nombre del dato</label>
            <input
              id={`editar-nombre-${d.id}`}
              type="text"
              value={editandoLabel}
              onChange={(e) => setEditandoLabel(e.target.value)}
              onKeyDown={teclasEdicion(d)}
              maxLength={80}
              autoFocus
            />
          </div>
          <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
            <label htmlFor={`editar-tipo-${d.id}`}>Tipo de dato</label>
            <SelectorTipo id={`editar-tipo-${d.id}`} value={editandoTipo} onChange={setEditandoTipo} />
            <span style={AYUDA_CAMPO}>{ayudaTipo(editandoTipo)}</span>
          </div>
          <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
            <label htmlFor={`editar-habitual-${d.id}`}>Valor habitual</label>
            <ValorDatoContratoInput
              id={`editar-habitual-${d.id}`}
              tipo={editandoTipo}
              opciones={editOpcionesLista}
              value={editandoHabitual}
              onChange={setEditandoHabitual}
              invalido={!!editErrorHabitual}
              placeholder={editandoTipo === 'TEXTO' ? 'Ej: 40 horas semanales' : undefined}
              onKeyDown={teclasEdicion(d)}
            />
            {editErrorHabitual && <span style={ERROR_CAMPO}>{editErrorHabitual}</span>}
          </div>
          {editandoTipo === 'LISTA' && (
            <div style={{ gridColumn: '1 / -1' }}>
              <CampoOpciones id={`editar-opciones-${d.id}`} value={editandoOpciones} onChange={setEditandoOpciones} error={editErrorOpciones} />
            </div>
          )}
          {editandoTipo !== (d.tipo ?? 'TEXTO') && (
            <span style={{ ...AYUDA_CAMPO, gridColumn: '1 / -1', marginTop: 0 }}>
              Los valores ya escritos en las plantillas no se cambian; si alguno no encaja con el nuevo tipo, se marca en rojo en esa plantilla para corregirlo.
            </span>
          )}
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
              Estos datos aparecen en «Autocompletar con → Datos del contrato» al configurar una plantilla. Todos se pueden editar y eliminar. Los del sistema se llenan solos al generar el documento; los que agregues tú tienen un tipo (texto, número, fecha, lista…) y llevan un valor en cada plantilla, que arranca con su valor habitual.
            </p>

            {error && <div ref={errorRef} className="form-error" style={{ margin: 0 }}>{error}</div>}
            {aviso && (
              <div
                ref={avisoRef}
                style={{ margin: 0, padding: '10px 12px', borderRadius: 10, background: '#fffbeb', border: '1px solid #f6e05e', color: '#744210', fontSize: '0.82rem', display: 'flex', gap: 10, alignItems: 'flex-start' }}
              >
                <span style={{ flex: 1 }}>{aviso}</span>
                <button type="button" className="modal-close" onClick={() => setAviso('')} aria-label="Cerrar aviso" style={{ flex: '0 0 auto' }}>
                  <X size={14} />
                </button>
              </div>
            )}

            {loading ? (
              <div className="loading-state">Cargando datos...</div>
            ) : (
              <>
                <div>
                  <p style={TITULO_SECCION}>Datos activos</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {activos.length === 0 && (
                      <p style={{ fontSize: '0.82rem', color: '#94a3b8', margin: 0 }}>No hay datos. Agrega uno abajo o vuelve a agregar uno del sistema que eliminaste.</p>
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
                                <strong style={{ fontWeight: 600, color: '#475569' }}>{nombreTipoDato(d.tipo)}</strong>
                                {d.tipo === 'LISTA' && d.opciones?.length ? ` (${d.opciones.join(' / ')})` : ''}
                                {' · '}
                                {d.valorHabitual ? `Valor habitual: ${d.valorHabitual}` : 'Sin valor habitual: se toma el primero que escribas en una plantilla'}
                              </span>
                            )}
                          </span>
                          <Insignia sistema={d.sistema} />
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ height: 32, padding: '0 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            onClick={() => abrirEdicion(d)}
                            title={d.sistema ? 'Cambiar nombre' : 'Cambiar nombre, tipo o valor habitual'}
                            aria-label={`Editar ${d.label}`}
                          >
                            <Pencil size={13} /> Editar
                          </button>
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn-secondary icon-btn"
                              style={{ width: 32, height: 32, color: '#c53030' }}
                              onClick={() => { setError(''); setConfirmandoEliminar(d); }}
                              disabled={ocupado}
                              title="Eliminar dato"
                              aria-label={`Eliminar ${d.label}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </>
            )}

            {/* Los del sistema que se eliminaron se pueden volver a agregar con un clic. */}
            {!loading && ocultos.length > 0 && (
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px' }}>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
                  <div className="form-group" style={{ flex: '1 1 auto', margin: 0, minWidth: 0 }}>
                    <label htmlFor="readd-dato-sistema">Volver a agregar un dato del sistema que eliminaste</label>
                    <select id="readd-dato-sistema" value={readdId} onChange={(e) => setReaddId(e.target.value)}>
                      <option value="">Elige un dato…</option>
                      {ocultos.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="auth-btn"
                    disabled={!readdId || ocupadoId === Number(readdId)}
                    onClick={() => {
                      const d = ocultos.find((o) => o.id === Number(readdId));
                      if (d) void cambiarActivo(d, true).then(() => setReaddId(''));
                    }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', flex: '0 0 auto' }}
                  >
                    <Plus size={15} /> Agregar de nuevo
                  </button>
                </div>
              </div>
            )}

            <form
              onSubmit={agregar}
              style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px' }}
            >
              <p style={{ ...TITULO_SECCION, marginBottom: 10 }}>Agregar un dato</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 190px minmax(0, 1fr) auto', gap: '10px', alignItems: 'start' }}>
                <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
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
                <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                  <label htmlFor="nuevo-dato-tipo">Tipo de dato</label>
                  <SelectorTipo id="nuevo-dato-tipo" value={nuevoTipo} onChange={setNuevoTipo} />
                  <span style={AYUDA_CAMPO}>{ayudaTipo(nuevoTipo)}</span>
                </div>
                <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
                  <label htmlFor="nuevo-dato-habitual">Valor habitual (opcional)</label>
                  <ValorDatoContratoInput
                    id="nuevo-dato-habitual"
                    tipo={nuevoTipo}
                    opciones={nuevoOpcionesLista}
                    value={nuevoHabitual}
                    onChange={setNuevoHabitual}
                    invalido={!!nuevoErrorHabitual}
                    placeholder={nuevoTipo === 'TEXTO' ? 'Ej: 40 horas semanales' : undefined}
                  />
                  {nuevoErrorHabitual && <span style={ERROR_CAMPO}>{nuevoErrorHabitual}</span>}
                </div>
                {/* Alineado con los campos (debajo de su etiqueta), no con la ayuda. */}
                <button
                  type="submit"
                  className="auth-btn"
                  disabled={agregando || !nuevoListo}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', marginTop: 22 }}
                >
                  <Plus size={15} /> {agregando ? 'Agregando...' : 'Agregar dato'}
                </button>
                {nuevoTipo === 'LISTA' && (
                  <div style={{ gridColumn: '1 / 4' }}>
                    <CampoOpciones id="nuevo-dato-opciones" value={nuevoOpciones} onChange={setNuevoOpciones} error={nuevoErrorOpciones} />
                  </div>
                )}
              </div>
              <p style={{ margin: '8px 0 0', fontSize: '0.75rem', color: '#718096' }}>
                El valor habitual se pone solo en cada plantilla que aún no lo tenga; en cada una puedes cambiarlo. El documento recibe el valor tal como se escribe.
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
          message={
            confirmandoEliminar.sistema
              ? `¿Eliminar «${confirmandoEliminar.label}»? Deja de ofrecerse en «Autocompletar con». Las plantillas que ya lo usan lo siguen llenando. Si te arrepientes, lo vuelves a agregar abajo, en «Volver a agregar un dato del sistema».`
              : `¿Eliminar el dato «${confirmandoEliminar.label}»? Las plantillas que lo usen quedarán con ese campo en manual, y se pierde el valor que escribiste en cada una. No se puede deshacer.`
          }
          confirmLabel={eliminando ? 'Eliminando...' : 'Sí, eliminar'}
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => { if (!eliminando) setConfirmandoEliminar(null); }}
        />
      )}
    </>
  );
}
