import { RegistroFechasContext, useFechasInvalidas } from '../../common/fechasInvalidas';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import ConfirmDialog from '../../common/ConfirmDialog';
import DateInput from '../../common/DateInput';
import ErrorBanner from '../../common/ErrorBanner';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import {
  agregarFilaHistorialPuestos, borrarFilaHistorialPuestos, editarFilaHistorialPuestos, getHistorialPuestos, getPuestosAsignables,
  type FilaHistorialPuesto, type PuestoAsignable,
} from '../../../services/padron.service';
import { contratoLegible, diaLegible, duracionLegible } from './fechas';
import { useEsCelular } from '../../../hooks/useEsCelular';
import '../../../styles/lista-tarjetas.css';

/**
 * «Historial de puestos» de la ficha (2026-12-14): todos los puestos en que estuvo la persona, con entidad, contrato, puesto, desde,
 * hasta y cuánto tiempo, lo más reciente arriba. Es aparte de su fecha de ingreso a la empresa. Se recarga cuando cambia `refresco`
 * (al asignar o quitar un puesto en el bloque de arriba). «aprox.»: la fecha de entrada se dedujo de sus horarios (asignaciones anteriores).
 * Como la plataforma es nueva, quien puede escribir (RRHH, y Operaciones con permiso) carga el pasado: corrige las fechas de una fila
 * (al corregir el «Desde» deja de ser aproximado), anota a mano un puesto pasado (del catálogo o con texto libre) y borra los anotados a mano.
 * Por ahora las fechas son libres (pasadas o futuras, entre 1950 y 2100; antes del ingreso solo avisa); «Hasta» no puede ser anterior a «Desde» y los períodos de un mismo puesto no se superponen (lo valida el servidor).
 */
const celda = { padding: '10px 8px' } as const;

/** «Hasta» de una fila sin fecha de salida: «Sigue» solo si hoy tiene ese puesto; si no, se dice que falta la fecha (no se contradice con «Puestos»). */
function HastaAbierto({ fila, largo = false }: { fila: FilaHistorialPuesto; largo?: boolean }) {
  if (fila.vigente === false) {
    return <span style={{ color: '#b7791f', fontWeight: 600 }} title="Ya no tiene este puesto asignado, pero no se anotó cuándo salió. Corrige las fechas para ponerla.">{largo ? 'Sin fecha de salida' : 'Sin fecha'}</span>;
  }
  return <span style={{ color: '#2f855a', fontWeight: 600 }}>{largo ? 'Sigue en el puesto' : 'Sigue'}</span>;
}
const botonIcono = { padding: '6px 8px', minWidth: 0 } as const;

export default function HistorialPuestosBloque({
  personaId, refresco, puedeEditar = false, fechaIngreso,
}: {
  personaId: number;
  refresco: number;
  /** Solo RRHH y Operaciones con permiso de escritura. */
  puedeEditar?: boolean;
  /** Ingreso a la empresa: «Desde» no puede ser anterior. */
  fechaIngreso?: string | null;
}) {
  const esCelular = useEsCelular();
  const [filas, setFilas] = useState<FilaHistorialPuesto[] | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<FilaHistorialPuesto | null>(null);
  const [agregando, setAgregando] = useState(false);
  const [borrando, setBorrando] = useState<FilaHistorialPuesto | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [errorBorrar, setErrorBorrar] = useState('');

  useEffect(() => {
    let vivo = true;
    setError('');
    getHistorialPuestos(personaId)
      .then((f) => { if (vivo) setFilas(f); })
      .catch((err) => { if (vivo) { setFilas([]); setError(mensajeDeError(err, 'No se pudo cargar el historial de puestos.')); } });
    return () => { vivo = false; };
  }, [personaId, refresco]);

  const borrar = async () => {
    if (!borrando) return;
    setTrabajando(true);
    setErrorBorrar('');
    try {
      setFilas(await borrarFilaHistorialPuestos(personaId, borrando.id));
      setBorrando(null);
    } catch (err) {
      setErrorBorrar(mensajeDeError(err, 'No se pudo borrar el puesto del historial. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <div className="form-group ficha-ancho" data-testid="ficha-historial-puestos">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '0.85rem', color: 'var(--azul-oscuro)' }}>
          Historial de puestos {filas && filas.length > 0 && <span style={{ color: '#718096', fontWeight: 600 }}>({filas.length})</span>}
        </strong>
        {puedeEditar && (
          <button type="button" className="btn-secondary" onClick={() => setAgregando(true)} data-testid="historial-agregar">
            <Plus size={15} /> Agregar puesto pasado
          </button>
        )}
      </div>
      <ErrorBanner mensaje={error} />
      {filas === null ? (
        <div className="loading-state">Cargando historial...</div>
      ) : filas.length === 0 ? (
        !error && <p className="ficha-asignacion-vacia" style={{ margin: 0 }}>Todavía no estuvo en ningún puesto. Cada puesto que se le asigne o quite quedará aquí{puedeEditar ? '; también puedes anotar los que tuvo antes.' : '.'}</p>
      ) : esCelular ? (
        <div className="lista-tarjetas">
          {filas.map((f) => (
            <article key={f.id} className="lista-tarjeta">
              <div className="lista-tarjeta-cab">
                <div className="lista-tarjeta-titulo">
                  <div className="lista-tarjeta-nombre">{f.puesto}</div>
                  <div className="lista-tarjeta-sub">{f.entidad}{f.contrato ? ` · ${contratoLegible(f.contrato)}` : ''}</div>
                </div>
              </div>
              <dl className="lista-tarjeta-datos">
                <div className="lista-tarjeta-par"><dt>Desde</dt><dd>{diaLegible(f.desde)}{f.desdeAproximado && <span style={{ color: '#718096', fontSize: '0.72rem' }}> (fecha aproximada)</span>}</dd></div>
                <div className="lista-tarjeta-par"><dt>Hasta</dt><dd>{f.hasta ? diaLegible(f.hasta) : <HastaAbierto fila={f} largo />}</dd></div>
                <div className="lista-tarjeta-par"><dt>Tiempo</dt><dd>{duracionLegible(f.desde, f.hasta)}</dd></div>
              </dl>
              {puedeEditar && (
                <div className="lista-tarjeta-acciones">
                  <button type="button" className="btn-secondary" onClick={() => setEditando(f)} aria-label={`Corregir las fechas de ${f.puesto}`}>
                    <Pencil size={14} /> Corregir fechas
                  </button>
                  {f.origen === 'MANUAL' && (
                    <button type="button" className="btn-secondary" style={{ color: '#c53030' }} onClick={() => { setErrorBorrar(''); setBorrando(f); }} aria-label={`Borrar ${f.puesto} del historial`}>
                      <Trash2 size={14} /> Borrar
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="tasks-table-wrapper">
          {/* Columnas fijas y celdas compactas: dentro de la ficha (≈880 px) deben caber las 7 sin barra horizontal. */}
          <table className="tasks-table" style={{ tableLayout: 'fixed', width: '100%' }}>
            <colgroup>
              <col style={{ width: puedeEditar ? '17%' : '22%' }} /><col style={{ width: puedeEditar ? '13%' : '17%' }} /><col style={{ width: puedeEditar ? '17%' : '22%' }} />
              <col style={{ width: '12%' }} /><col style={{ width: '12%' }} /><col style={{ width: '14%' }} />
              {puedeEditar && <col style={{ width: '15%' }} />}
            </colgroup>
            <thead>
              <tr>
                {['Entidad', 'Contrato', 'Puesto', 'Desde', 'Hasta', 'Tiempo'].map((t) => <th key={t} style={celda}>{t}</th>)}
                {puedeEditar && <th className="col-acciones" style={celda}><span className="visually-hidden">Acciones</span></th>}
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td style={celda}><span className="truncate" title={f.entidad}>{f.entidad}</span></td>
                  <td style={celda}><span className="truncate" title={contratoLegible(f.contrato)}>{contratoLegible(f.contrato) || '—'}</span></td>
                  <td style={celda}><span className="truncate" title={f.puesto}>{f.puesto}</span></td>
                  <td style={celda} title={f.desdeAproximado ? 'Fecha aproximada: se dedujo de sus horarios' : undefined}>
                    {diaLegible(f.desde)}{f.desdeAproximado && <span style={{ color: '#718096', fontSize: '0.72rem' }}> estimada</span>}
                  </td>
                  <td style={celda}>{f.hasta ? diaLegible(f.hasta) : <HastaAbierto fila={f} />}</td>
                  <td style={celda}>{duracionLegible(f.desde, f.hasta)}{f.desdeAproximado && <span style={{ color: '#718096', fontSize: '0.72rem' }}> estimada</span>}</td>
                  {puedeEditar && (
                    <td className="col-acciones" style={{ ...celda, whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn-secondary" style={botonIcono} onClick={() => setEditando(f)} aria-label={`Corregir las fechas de ${f.puesto}`} title="Corregir las fechas">
                        <Pencil size={14} />
                      </button>
                      {f.origen === 'MANUAL' && (
                        <button type="button" className="btn-secondary" style={{ ...botonIcono, color: '#c53030', marginLeft: 4 }} onClick={() => { setErrorBorrar(''); setBorrando(f); }} aria-label={`Borrar ${f.puesto} del historial`} title="Borrar (anotado a mano)">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editando && (
        <EditarFechas
          fila={editando}
          ingreso={fechaIngreso?.slice(0, 10) || ''}
          onClose={() => setEditando(null)}
          onGuardar={async (desde, hasta) => { setFilas(await editarFilaHistorialPuestos(personaId, editando.id, { desde, hasta })); setEditando(null); }}
        />
      )}
      {agregando && (
        <AgregarPuestoPasado
          ingreso={fechaIngreso?.slice(0, 10) || ''}
          onClose={() => setAgregando(false)}
          onGuardar={async (datos) => { setFilas(await agregarFilaHistorialPuestos(personaId, datos)); setAgregando(false); }}
        />
      )}
      {borrando && (
        <ConfirmDialog
          title="Borrar del historial"
          danger
          confirmLabel={trabajando ? 'Borrando…' : 'Borrar'}
          message={(
            <>
              <p style={{ margin: '0 0 8px' }}>¿Borrar <strong>{borrando.puesto}</strong> ({borrando.entidad}) del {diaLegible(borrando.desde)} al {diaLegible(borrando.hasta)} del historial?</p>
              <p style={{ margin: 0 }}>Solo se borra esta anotación hecha a mano; no cambia sus puestos actuales ni sus horarios.</p>
              {errorBorrar && <ErrorBanner mensaje={errorBorrar} />}
            </>
          )}
          onConfirm={() => { if (!trabajando) void borrar(); }}
          onCancel={() => { if (!trabajando) setBorrando(null); }}
        />
      )}
    </div>
  );
}

/** Ventana sin <form> (va dentro de la ficha, que ya es un formulario): Escape la cierra a ella sola, no a la ficha. */
function Dialogo({ titulo, descripcion, onClose, onGuardar, guardando, children, etiquetaGuardar = 'Guardar' }: {
  titulo: string; descripcion?: string; onClose: () => void; onGuardar: () => void; guardando: boolean; children: ReactNode; etiquetaGuardar?: string;
}) {
  const fechasMalas = useFechasInvalidas();
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Con el calendario abierto, Escape es del calendario.
      if (e.target instanceof Element && e.target.closest('[aria-expanded="true"]')) return;
      e.stopImmediatePropagation();
      if (!guardando) onClose();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [onClose, guardando]);
  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => { if (!guardando) onClose(); }}>
      <div className="modal" style={{ maxWidth: 520 }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{titulo}</h3>
          <button type="button" className="modal-close" onClick={onClose} disabled={guardando} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          {descripcion && <p style={{ margin: '0 0 12px', color: '#718096', fontSize: '13px' }}>{descripcion}</p>}
          {children}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="button" className="auth-btn" onClick={onGuardar} disabled={fechasMalas.hay || guardando}>{guardando ? 'Guardando…' : etiquetaGuardar}</button>
        </div>
      </div>
    </div>
    </RegistroFechasContext.Provider>
  );
}

/** Aviso suave (no bloquea): «Desde» anterior al ingreso a la empresa. */
const avisoIngreso = (desde: string, ingreso: string) => (ingreso && desde && desde < ingreso ? `Es anterior a su ingreso a la empresa (${diaLegible(ingreso)}). Puedes guardarlo igual.` : '');
const AvisoDesde = ({ texto }: { texto: string }) => (texto ? <span style={{ display: 'block', fontSize: '0.72rem', color: '#b7791f', marginTop: 4 }}>{texto}</span> : null);

function EditarFechas({ fila, ingreso, onClose, onGuardar }: {
  fila: FilaHistorialPuesto; ingreso: string; onClose: () => void; onGuardar: (desde: string, hasta: string | null) => Promise<void>;
}) {
  const [desde, setDesde] = useState(fila.desde);
  const [hasta, setHasta] = useState(fila.hasta ?? '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Una fila abierta cuya persona ya no tiene el puesto deja poner la fecha de salida; si de verdad sigue en él, se cierra con «Quitar».
  const sigue = fila.hasta === null && fila.vigente !== false;

  const guardar = async () => {
    if (!desde) { setError('Elige la fecha «Desde».'); return; }
    if (!sigue && fila.hasta !== null && !hasta) { setError('Un puesto que ya dejó necesita su fecha «Hasta».'); return; }
    if (!sigue && hasta && hasta < desde) { setError(`La fecha «Hasta» (${diaLegible(hasta)}) no puede ser anterior a la fecha «Desde» (${diaLegible(desde)}).`); return; }
    setGuardando(true);
    setError('');
    try {
      await onGuardar(desde, sigue ? null : hasta || null);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudieron guardar las fechas. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  return (
    <Dialogo titulo="Corregir fechas del puesto" descripcion={`${fila.puesto} · ${fila.entidad}${fila.contrato ? ` · ${contratoLegible(fila.contrato)}` : ''}`} onClose={onClose} onGuardar={() => void guardar()} guardando={guardando}>
      <ErrorBanner mensaje={error} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="form-group" style={{ margin: 0 }}>
          <label htmlFor="hist-desde">Desde</label>
          <DateInput id="hist-desde" value={desde} onChange={setDesde} min="1950-01-01" max="2100-12-31" />
          <AvisoDesde texto={avisoIngreso(desde, ingreso)} />
        </div>
        <div className="form-group" style={{ margin: 0 }}>
          <label htmlFor="hist-hasta">Hasta</label>
          {sigue
            ? <input id="hist-hasta" type="text" value="Sigue en el puesto" disabled readOnly />
            : <DateInput id="hist-hasta" value={hasta} onChange={setHasta} min={desde || '1950-01-01'} max="2100-12-31" />}
        </div>
      </div>
      {sigue && <p style={{ fontSize: '0.78rem', color: '#718096', margin: '10px 0 0' }}>Todavía está en este puesto: para cerrarlo usa «Quitar» en el bloque «Puestos».</p>}
      {fila.hasta === null && fila.vigente === false && <p style={{ fontSize: '0.78rem', color: '#b7791f', margin: '10px 0 0' }}>Hoy ya no tiene este puesto asignado, pero no se anotó cuándo salió. Pon la fecha «Hasta» para cerrarlo.</p>}
      {fila.desdeAproximado && <p style={{ fontSize: '0.78rem', color: '#718096', margin: '10px 0 0' }}>La fecha «Desde» era aproximada (se dedujo de sus horarios). Al guardar queda como fecha confirmada.</p>}
    </Dialogo>
  );
}

const OTRO = 'otro';

function AgregarPuestoPasado({ ingreso, onClose, onGuardar }: {
  ingreso: string; onClose: () => void;
  onGuardar: (datos: { puestoId?: number | null; entidad?: string; contrato?: string; puesto?: string; desde: string; hasta: string }) => Promise<void>;
}) {
  const [catalogo, setCatalogo] = useState<PuestoAsignable[] | null>(null);
  const [eleccion, setEleccion] = useState(OTRO);
  const [entidad, setEntidad] = useState('');
  const [contrato, setContrato] = useState('');
  const [puesto, setPuesto] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    getPuestosAsignables().then(setCatalogo).catch(() => setCatalogo([]));
  }, []);
  const opciones = useMemo(() => [...(catalogo ?? [])].sort((a, b) => `${a.entidad} ${a.contrato} ${a.puesto}`.localeCompare(`${b.entidad} ${b.contrato} ${b.puesto}`, 'es')), [catalogo]);

  const guardar = async () => {
    const delCatalogo = eleccion !== OTRO;
    if (!delCatalogo && (!entidad.trim() || !puesto.trim())) { setError('Escribe la entidad y el puesto (o elige uno del catálogo).'); return; }
    if (!desde || !hasta) { setError('Elige las fechas «Desde» y «Hasta»: es un puesto que ya dejó.'); return; }
    if (hasta < desde) { setError(`La fecha «Hasta» (${diaLegible(hasta)}) no puede ser anterior a la fecha «Desde» (${diaLegible(desde)}).`); return; }
    setGuardando(true);
    setError('');
    try {
      await onGuardar(delCatalogo ? { puestoId: Number(eleccion), desde, hasta } : { entidad: entidad.trim(), contrato: contrato.trim(), puesto: puesto.trim(), desde, hasta });
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo agregar el puesto al historial. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  return (
    <Dialogo titulo="Agregar puesto pasado" descripcion="Anota un puesto en el que estuvo antes de usar la plataforma. Los períodos de un mismo puesto no pueden superponerse." onClose={onClose} onGuardar={() => void guardar()} guardando={guardando} etiquetaGuardar="Agregar">
      <ErrorBanner mensaje={error} />
      <div className="form-group">
        <label htmlFor="hist-catalogo">Puesto</label>
        <select id="hist-catalogo" value={eleccion} onChange={(e) => setEleccion(e.target.value)} disabled={catalogo === null}>
          <option value={OTRO}>{catalogo === null ? 'Cargando…' : 'Otro: ya no existe en el sistema (lo escribo)'}</option>
          {opciones.map((o) => <option key={o.puestoId} value={o.puestoId}>{o.entidad} · {contratoLegible(o.contrato)} · {o.puesto}</option>)}
        </select>
      </div>
      {eleccion === OTRO && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="hist-entidad">Entidad *</label>
            <input id="hist-entidad" type="text" value={entidad} maxLength={120} onChange={(e) => setEntidad(e.target.value)} />
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="hist-contrato">Contrato</label>
            <input id="hist-contrato" type="text" value={contrato} maxLength={120} onChange={(e) => setContrato(e.target.value)} placeholder="Opcional" />
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="hist-puesto">Puesto *</label>
            <input id="hist-puesto" type="text" value={puesto} maxLength={120} onChange={(e) => setPuesto(e.target.value)} />
          </div>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
        <div className="form-group" style={{ margin: 0 }}>
          <label htmlFor="hist-nuevo-desde">Desde *</label>
          <DateInput id="hist-nuevo-desde" value={desde} onChange={setDesde} min="1950-01-01" max="2100-12-31" />
          <AvisoDesde texto={avisoIngreso(desde, ingreso)} />
        </div>
        <div className="form-group" style={{ margin: 0 }}>
          <label htmlFor="hist-nuevo-hasta">Hasta *</label>
          <DateInput id="hist-nuevo-hasta" value={hasta} onChange={setHasta} min={desde || '1950-01-01'} max="2100-12-31" />
        </div>
      </div>
    </Dialogo>
  );
}
