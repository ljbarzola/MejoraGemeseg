import { RegistroFechasContext, useFechasInvalidas } from '../common/fechasInvalidas';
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

/** Mensaje corto del servidor si lo hay (puede venir como lista); si no, el de respaldo. */
function mensajeError(err: unknown, respaldo: string): string {
  const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (Array.isArray(m)) return m.filter(Boolean).join(' ') || respaldo;
  return typeof m === 'string' && m.trim() ? m : respaldo;
}

const ayudaTipo = (t: TipoDatoContrato) => TIPOS_DATO_CONTRATO.find((x) => x.value === t)?.ayuda ?? '';

const ERROR_CAMPO: React.CSSProperties = { fontSize: '0.72rem', color: '#c53030' };
const AYUDA_CAMPO: React.CSSProperties = { fontSize: '0.72rem', color: '#718096' };
// Las etiquetas nunca se parten en dos líneas: así todos los campos de una fila quedan a la misma altura.
const ETIQUETA: React.CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

// Columnas de cada fila de la lista: nombre y tipo | Editar | Eliminar.
const FILA: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) 84px 32px',
  alignItems: 'center',
  columnGap: '10px',
  padding: '8px 12px',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  background: '#fff',
};

const TITULO_SECCION: React.CSSProperties = {
  margin: '0 0 8px',
  fontSize: '0.78rem',
  fontWeight: 700,
  color: 'var(--azul-oscuro)',
};

interface Columna {
  id: string;
  etiqueta: string;
  control: React.ReactNode;
  /** Ayuda o error debajo del campo. */
  nota?: React.ReactNode;
}

/**
 * Campos en una sola fila con tres filas fijas: etiquetas, campos y notas. Cada campo arranca a la misma
 * altura aunque uno tenga ayuda o error debajo; el botón (si hay) se alinea con los campos.
 */
function FilaCampos({ columnas, plantilla, accion }: { columnas: Columna[]; plantilla: string; accion?: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: plantilla, columnGap: 10, rowGap: 6, alignItems: 'start' }}>
      {columnas.map((c, i) => (
        <div key={`l-${c.id}`} className="form-group" style={{ margin: 0, minWidth: 0, gridRow: 1, gridColumn: i + 1 }}>
          <label htmlFor={c.id} style={ETIQUETA} title={c.etiqueta}>{c.etiqueta}</label>
        </div>
      ))}
      {columnas.map((c, i) => (
        <div key={`c-${c.id}`} className="form-group" style={{ margin: 0, minWidth: 0, gridRow: 2, gridColumn: i + 1 }}>
          {c.control}
        </div>
      ))}
      {accion && <div style={{ gridRow: 2, gridColumn: columnas.length + 1, display: 'flex', gap: 6 }}>{accion}</div>}
      {columnas.map((c, i) =>
        c.nota ? (
          <div key={`n-${c.id}`} style={{ gridRow: 3, gridColumn: i + 1, minWidth: 0 }}>{c.nota}</div>
        ) : null,
      )}
    </div>
  );
}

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

// Misma altura que los campos (47 px con el borde de 2 px de la app).
const BOTON_FILA: React.CSSProperties = { height: 47, display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' };

/**
 * Datos del contrato que RRHH crea para usarlos en «Autocompletar con → Datos del contrato» de una
 * plantilla (Jornada, Plazo, Sueldo…). La lista empieza vacía: no hay datos del sistema. Cada dato tiene
 * un tipo y su valor se escribe en cada plantilla. Mismo formato que «Configurar campos» de la ficha.
 */
export default function DatosContratoConfigModal({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const fechasMalas = useFechasInvalidas();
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
  const [guardandoId, setGuardandoId] = useState<number | null>(null);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<ContractDatoContrato | null>(null);
  const [eliminando, setEliminando] = useState(false);

  // El banner se pinta arriba del cuerpo con scroll: si la persona ya bajó, hay que llevarla a él.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);
  useEffect(() => {
    if (aviso) avisoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [aviso]);

  const cargar = () => {
    setLoading(true);
    getContractDatosContrato()
      .then(setDatos)
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los datos del contrato. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  };

  useEffect(cargar, []);

  const ordenados = [...datos].sort((a, b) => a.order - b.order || a.id - b.id);

  // Validación en vivo del formulario de «Agregar un dato».
  const nuevoOpcionesLista = opcionesDesdeTexto(nuevoOpciones);
  const nuevoErrorOpciones = nuevoTipo === 'LISTA' && nuevoOpciones.trim() ? errorOpciones(nuevoOpcionesLista) : null;
  const nuevoErrorHabitual = errorValorDato(nuevoTipo, nuevoHabitual, nuevoOpcionesLista);
  const nuevoListo =
    !!nuevo.trim() && !nuevoErrorHabitual && (nuevoTipo !== 'LISTA' || !errorOpciones(nuevoOpcionesLista));

  // Y del dato que se está editando.
  const editOpcionesLista = opcionesDesdeTexto(editandoOpciones);
  const editErrorOpciones = editandoTipo === 'LISTA' ? errorOpciones(editOpcionesLista) : null;
  const editErrorHabitual = errorValorDato(editandoTipo, editandoHabitual, editOpcionesLista);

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

  const guardarEdicion = async (d: ContractDatoContrato) => {
    const label = editandoLabel.trim();
    if (!label) {
      setError('El nombre del dato no puede quedar vacío.');
      return;
    }
    if (editErrorOpciones || editErrorHabitual) {
      setError(editErrorOpciones || `Valor habitual: ${editErrorHabitual}`);
      return;
    }
    const habitual = editandoHabitual.trim();
    const cambiaHabitual = habitual !== (d.valorHabitual || '');
    const cambiaTipo =
      editandoTipo !== (d.tipo ?? 'TEXTO') ||
      (editandoTipo === 'LISTA' && editOpcionesLista.join('\n') !== (d.opciones ?? []).join('\n'));
    if (label === d.label && !cambiaHabitual && !cambiaTipo) {
      setEditandoId(null);
      return;
    }
    setGuardandoId(d.id);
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
      setGuardandoId(null);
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
    if (e.key === 'Enter') { e.preventDefault(); guardarEdicion(d); }
    if (e.key === 'Escape') cancelarEdicion();
  };

  const filaEnEdicion = (d: ContractDatoContrato) => (
    <div
      key={d.id}
      style={{
        display: 'flex', flexDirection: 'column', gap: 10, padding: '12px',
        border: '1px solid var(--azul-claro)', borderRadius: '10px', background: 'rgba(18, 55, 95, 0.04)',
      }}
    >
      <FilaCampos
        plantilla="minmax(0, 1fr) 190px minmax(0, 1fr)"
        columnas={[
          {
            id: `editar-nombre-${d.id}`,
            etiqueta: 'Nombre del dato',
            control: (
              <input id={`editar-nombre-${d.id}`} type="text" value={editandoLabel} onChange={(e) => setEditandoLabel(e.target.value)} onKeyDown={teclasEdicion(d)} maxLength={80} autoFocus />
            ),
          },
          {
            id: `editar-tipo-${d.id}`,
            etiqueta: 'Tipo de dato',
            control: <SelectorTipo id={`editar-tipo-${d.id}`} value={editandoTipo} onChange={setEditandoTipo} />,
            nota: <span style={AYUDA_CAMPO}>{ayudaTipo(editandoTipo)}</span>,
          },
          {
            id: `editar-habitual-${d.id}`,
            etiqueta: 'Valor habitual',
            control: (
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
            ),
            nota: editErrorHabitual ? <span style={ERROR_CAMPO}>{editErrorHabitual}</span> : <span style={AYUDA_CAMPO}>Opcional.</span>,
          },
        ]}
      />
      {editandoTipo === 'LISTA' && (
        <CampoOpciones id={`editar-opciones-${d.id}`} value={editandoOpciones} onChange={setEditandoOpciones} error={editErrorOpciones} />
      )}
      {editandoTipo !== (d.tipo ?? 'TEXTO') && (
        <span style={AYUDA_CAMPO}>
          Los valores ya escritos en las plantillas no se cambian; si alguno no encaja con el nuevo tipo, se marca en rojo en esa plantilla para corregirlo.
        </span>
      )}
      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
        <button type="button" className="btn-secondary" onClick={cancelarEdicion} style={{ padding: '7px 12px', fontSize: '0.8rem' }}>
          Cancelar
        </button>
        <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined}
          type="button"
          className="auth-btn"
          onClick={() => guardarEdicion(d)}
          disabled={fechasMalas.hay || (guardandoId === d.id)}
          style={{ padding: '7px 14px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px' }}
        >
          <Check size={14} /> {guardandoId === d.id ? 'Guardando...' : 'Guardar'}
        </button>
      </div>
    </div>
  );

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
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
              Crea aquí los datos que usan tus contratos (por ejemplo Jornada, Plazo o Sueldo). Aparecen en «Autocompletar con → Datos del contrato» al configurar una plantilla, y en cada plantilla escribes su valor, que arranca con el valor habitual. Todos se pueden editar y eliminar.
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
              <div>
                <p style={TITULO_SECCION}>Datos del contrato</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {ordenados.length === 0 && (
                    <p style={{ fontSize: '0.82rem', color: '#94a3b8', margin: 0 }}>Aún no hay datos. Agrega el primero abajo.</p>
                  )}
                  {ordenados.map((d) => {
                    if (editandoId === d.id) return filaEnEdicion(d);
                    return (
                      <div key={d.id} style={FILA}>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: 'block', fontWeight: 600, color: 'var(--azul-oscuro)', overflowWrap: 'anywhere' }}>{d.label}</span>
                          <span style={{ display: 'block', fontSize: '0.75rem', color: '#718096', overflowWrap: 'anywhere' }}>
                            <strong style={{ fontWeight: 600, color: '#475569' }}>{nombreTipoDato(d.tipo)}</strong>
                            {d.tipo === 'LISTA' && d.opciones?.length ? ` (${d.opciones.join(' / ')})` : ''}
                            {' · '}
                            {d.valorHabitual ? `Valor habitual: ${d.valorHabitual}` : 'Sin valor habitual: se toma el primero que escribas en una plantilla'}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ height: 32, padding: '0 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          onClick={() => abrirEdicion(d)}
                          title="Cambiar nombre, tipo o valor habitual"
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
            )}

            <form
              onSubmit={agregar}
              style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <p style={{ ...TITULO_SECCION, margin: 0 }}>Agregar un dato</p>
              <FilaCampos
                plantilla="minmax(0, 1fr) 190px minmax(0, 1fr) auto"
                columnas={[
                  {
                    id: 'nuevo-dato-contrato',
                    etiqueta: 'Nombre del dato',
                    control: <input id="nuevo-dato-contrato" type="text" value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Ej: Jornada" maxLength={80} />,
                  },
                  {
                    id: 'nuevo-dato-tipo',
                    etiqueta: 'Tipo de dato',
                    control: <SelectorTipo id="nuevo-dato-tipo" value={nuevoTipo} onChange={setNuevoTipo} />,
                    nota: <span style={AYUDA_CAMPO}>{ayudaTipo(nuevoTipo)}</span>,
                  },
                  {
                    id: 'nuevo-dato-habitual',
                    etiqueta: 'Valor habitual',
                    control: (
                      <ValorDatoContratoInput
                        id="nuevo-dato-habitual"
                        tipo={nuevoTipo}
                        opciones={nuevoOpcionesLista}
                        value={nuevoHabitual}
                        onChange={setNuevoHabitual}
                        invalido={!!nuevoErrorHabitual}
                        placeholder={nuevoTipo === 'TEXTO' ? 'Ej: 40 horas semanales' : undefined}
                      />
                    ),
                    nota: nuevoErrorHabitual ? <span style={ERROR_CAMPO}>{nuevoErrorHabitual}</span> : <span style={AYUDA_CAMPO}>Opcional.</span>,
                  },
                ]}
                accion={
                  <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || agregando || !nuevoListo} style={BOTON_FILA}>
                    <Plus size={15} /> {agregando ? 'Agregando...' : 'Agregar dato'}
                  </button>
                }
              />
              {nuevoTipo === 'LISTA' && (
                <CampoOpciones id="nuevo-dato-opciones" value={nuevoOpciones} onChange={setNuevoOpciones} error={nuevoErrorOpciones} />
              )}
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#718096' }}>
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
          message={`¿Eliminar el dato «${confirmandoEliminar.label}»? Las plantillas que lo usen quedarán con ese campo en manual, y se pierde el valor que escribiste en cada una. No se puede deshacer.`}
          confirmLabel={eliminando ? 'Eliminando...' : 'Sí, eliminar'}
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => { if (!eliminando) setConfirmandoEliminar(null); }}
        />
      )}
    </>
    </RegistroFechasContext.Provider>
  );
}
