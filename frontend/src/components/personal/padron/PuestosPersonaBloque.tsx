import { RegistroFechasContext, useFechasInvalidas } from '../../common/fechasInvalidas';
import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import ConfirmDialog from '../../common/ConfirmDialog';
import ErrorBanner from '../../common/ErrorBanner';
import DateInput from '../../common/DateInput';
import { contratoLegible, diaLegible, hoyEcuador } from './fechas';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import { useEsCelular } from '../../../hooks/useEsCelular';
import '../../../styles/lista-tarjetas.css';
import {
  asignarPuestoPersona, getAvisoQuitarPuesto, getPuestosAsignables, quitarPuestoPersona,
  type AvisoQuitarPuesto, type PersonaPadron, type PuestoAsignable, type PuestoPersona,
} from '../../../services/padron.service';

/**
 * Bloque «Puestos» de la ficha (2026-12-14): sus puestos actuales (entidad, contrato y puesto) y, para quien puede escribir en RRHH u
 * Operaciones, «Asignar puesto» (entidad → contrato → puesto, solo contratos activos) y «Quitar». Es la misma asignación que hace
 * Operaciones en «Editar / asignar guardias». Cada cambio se guarda al momento (no espera a «Guardar cambios»).
 * Al quitar, el diálogo avisa cuántos turnos de hoy en adelante tiene: esos turnos NO se borran, quedan «por reasignar» en el horario.
 */
export default function PuestosPersonaBloque({
  persona, puedeEditar, onCambio,
}: {
  persona: PersonaPadron;
  /** Solo RRHH y Operaciones con permiso de escritura; Custodias y Contratación Pública ven la lista sin botones. */
  puedeEditar: boolean;
  /** Recibe la ficha ya actualizada (para que la lista de donde se abrió se recargue). */
  onCambio: (actualizada: PersonaPadron, mensaje: string) => void;
}) {
  const fechasMalas = useFechasInvalidas();
  const esCelular = useEsCelular();
  const [puestos, setPuestos] = useState<PuestoPersona[]>(persona.puestos ?? []);
  const [asignando, setAsignando] = useState(false);
  const [opciones, setOpciones] = useState<PuestoAsignable[] | null>(null);
  const [entidadId, setEntidadId] = useState('');
  const [contratoId, setContratoId] = useState('');
  const [puestoId, setPuestoId] = useState('');
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [quitando, setQuitando] = useState<{ puesto: PuestoPersona; aviso: AvisoQuitarPuesto | null } | null>(null);
  // Fechas del pasado: la plataforma es nueva, así que se puede registrar cuándo empezó y cuándo terminó en un puesto.
  const hoy = hoyEcuador();
  // Libertad total de fechas (pasadas y futuras) por ahora: solo 1950-2100. Si «Desde» es anterior al ingreso solo se avisa, no se bloquea.
  const ingreso = persona.fechaIngreso?.slice(0, 10) || '';
  const avisoAntesDelIngreso = (f: string) => (ingreso && f && f < ingreso ? `Es anterior a su ingreso a la empresa (${diaLegible(ingreso)}). Puedes guardarlo igual.` : '');
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [errorQuitar, setErrorQuitar] = useState('');

  useEffect(() => { setPuestos(persona.puestos ?? []); }, [persona.puestos]);

  const abrirAsignar = async () => {
    setError('');
    setAsignando(true);
    if (opciones) return;
    try {
      setOpciones(await getPuestosAsignables());
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo cargar la lista de puestos. Inténtalo de nuevo.'));
      setAsignando(false);
    }
  };

  const entidades = useMemo(() => {
    const m = new Map<number, string>();
    (opciones ?? []).forEach((o) => m.set(o.entidadId, o.entidad));
    return [...m.entries()];
  }, [opciones]);
  const contratos = useMemo(() => {
    const m = new Map<number, string>();
    (opciones ?? []).filter((o) => String(o.entidadId) === entidadId).forEach((o) => m.set(o.contratoId, o.contrato));
    return [...m.entries()];
  }, [opciones, entidadId]);
  // Los puestos donde ya está no se ofrecen otra vez.
  const yaEn = new Set(puestos.map((p) => p.puestoId));
  const lista = useMemo(
    () => (opciones ?? []).filter((o) => String(o.contratoId) === contratoId && !yaEn.has(o.puestoId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opciones, contratoId, puestos],
  );

  const cerrarAsignar = () => { setAsignando(false); setEntidadId(''); setContratoId(''); setPuestoId(''); setDesde(hoy); };

  const asignar = async () => {
    if (!puestoId) return;
    if (!desde) { setError('Elige desde qué día está en el puesto.'); return; }
    setTrabajando(true);
    setError('');
    try {
      const actualizada = await asignarPuestoPersona(persona.id, Number(puestoId), desde);
      setPuestos(actualizada.puestos ?? []);
      const p = (opciones ?? []).find((o) => String(o.puestoId) === puestoId);
      cerrarAsignar();
      onCambio(actualizada, `${persona.nombre} quedó asignado a ${p?.puesto ?? 'el puesto'}.`);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo asignar el puesto. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(false);
    }
  };

  const pedirQuitar = async (puesto: PuestoPersona) => {
    setError('');
    setErrorQuitar('');
    setHasta(hoy);
    setQuitando({ puesto, aviso: null });
    try {
      const aviso = await getAvisoQuitarPuesto(persona.id, puesto.asignacionId);
      setQuitando({ puesto, aviso });
    } catch (err) {
      setQuitando(null);
      setError(mensajeDeError(err, 'No se pudo revisar los turnos de la persona. Inténtalo de nuevo.'));
    }
  };

  const confirmarQuitar = async () => {
    if (!quitando) return;
    const { puesto } = quitando;
    if (fechasMalas.hay) { setErrorQuitar('La fecha no es válida. Revisa el día y el mes.'); return; }
    if (!hasta) { setErrorQuitar('Elige hasta qué día estuvo en el puesto.'); return; }
    setTrabajando(true);
    setError('');
    setErrorQuitar('');
    try {
      const r = await quitarPuestoPersona(persona.id, puesto.asignacionId, hasta);
      setQuitando(null);
      setPuestos(r.persona.puestos ?? []);
      onCambio(r.persona, r.turnosPorReasignar > 0
        ? `${persona.nombre} salió de ${puesto.puesto}; ${r.turnosPorReasignar} ${r.turnosPorReasignar === 1 ? 'turno quedó' : 'turnos quedaron'} por reasignar.`
        : `${persona.nombre} salió de ${puesto.puesto}.`);
    } catch (err) {
      // El diálogo sigue abierto: el mensaje (p. ej. «Hasta» anterior al «Desde» del puesto) se ve ahí mismo.
      setErrorQuitar(mensajeDeError(err, 'No se pudo quitar el puesto. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="form-group ficha-ancho" data-testid="ficha-puestos">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '0.85rem', color: 'var(--azul-oscuro)' }}>Puestos {puestos.length > 0 && <span style={{ color: '#718096', fontWeight: 600 }}>({puestos.length})</span>}</strong>
        {puedeEditar && !asignando && (
          <button type="button" className="btn-secondary" onClick={() => void abrirAsignar()} disabled={trabajando}>
            <Plus size={15} /> Asignar puesto
          </button>
        )}
      </div>

      <ErrorBanner mensaje={error} />

      {puestos.length === 0 ? (
        <p className="ficha-asignacion-vacia" style={{ margin: 0 }}>
          Sin puesto asignado.{puedeEditar ? ' Usa «Asignar puesto» para ponerla en un puesto de un contrato activo.' : ''}
        </p>
      ) : (
        esCelular ? (
          <div className="lista-tarjetas" data-testid="ficha-puestos-tabla">
            {puestos.map((p) => (
              <article key={p.asignacionId} className="lista-tarjeta">
                <div className="lista-tarjeta-cab">
                  <div className="lista-tarjeta-titulo">
                    <div className="lista-tarjeta-nombre">{p.puesto}</div>
                    <div className="lista-tarjeta-sub">{p.entidad}</div>
                  </div>
                </div>
                <dl className="lista-tarjeta-datos">
                  <div className="lista-tarjeta-par"><dt>Contrato</dt><dd>{contratoLegible(p.contrato) || '—'}</dd></div>
                </dl>
                {puedeEditar && (
                  <div className="lista-tarjeta-acciones">
                    <button type="button" className="btn-secondary" style={{ color: '#c53030' }} disabled={trabajando} onClick={() => void pedirQuitar(p)} aria-label={`Quitar el puesto ${p.puesto}`}>
                      <Trash2 size={14} /> Quitar
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table" data-testid="ficha-puestos-tabla">
            <thead>
              <tr><th>Entidad</th><th>Contrato</th><th>Puesto</th>{puedeEditar && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}</tr>
            </thead>
            <tbody>
              {puestos.map((p) => (
                <tr key={p.asignacionId}>
                  <td><span className="truncate" title={p.entidad}>{p.entidad}</span></td>
                  <td><span className="truncate" title={contratoLegible(p.contrato)}>{contratoLegible(p.contrato)}</span></td>
                  <td><span className="truncate" title={p.puesto}>{p.puesto}</span></td>
                  {puedeEditar && (
                    <td className="col-acciones">
                      <button type="button" className="btn-secondary" style={{ color: '#c53030' }} disabled={trabajando} onClick={() => void pedirQuitar(p)} aria-label={`Quitar el puesto ${p.puesto}`}>
                        <Trash2 size={14} /> Quitar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )
      )}

      {asignando && (
        <div style={{ marginTop: 10, padding: '12px 14px', border: '1px solid #dfe3ea', borderRadius: 10, background: '#fff' }} data-testid="ficha-asignar-puesto">
          {!opciones ? (
            <div className="loading-state">Cargando puestos...</div>
          ) : opciones.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#4a5568' }}>No hay puestos en contratos activos. Crea el puesto primero en Operaciones.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 12 }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="asignar-entidad">Entidad</label>
                <select id="asignar-entidad" value={entidadId} onChange={(e) => { setEntidadId(e.target.value); setContratoId(''); setPuestoId(''); }}>
                  <option value="">Elige la entidad…</option>
                  {entidades.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
                </select>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="asignar-contrato">Contrato</label>
                <select id="asignar-contrato" value={contratoId} disabled={!entidadId} onChange={(e) => { setContratoId(e.target.value); setPuestoId(''); }}>
                  <option value="">{entidadId ? 'Elige el contrato…' : 'Primero la entidad'}</option>
                  {contratos.map(([id, numero]) => <option key={id} value={id}>{contratoLegible(numero)}</option>)}
                </select>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="asignar-puesto">Puesto</label>
                <select id="asignar-puesto" value={puestoId} disabled={!contratoId} onChange={(e) => setPuestoId(e.target.value)}>
                  <option value="">{contratoId ? (lista.length ? 'Elige el puesto…' : 'No hay puestos libres para ella') : 'Primero el contrato'}</option>
                  {lista.map((o) => <option key={o.puestoId} value={o.puestoId}>{o.puesto} ({o.asignados}/{o.requeridos})</option>)}
                </select>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="asignar-desde">Desde</label>
                <DateInput id="asignar-desde" value={desde} onChange={setDesde} min="1950-01-01" max="2100-12-31" />
                <span style={{ fontSize: '0.72rem', color: avisoAntesDelIngreso(desde) ? '#b7791f' : '#718096' }}>{avisoAntesDelIngreso(desde) || 'Hoy por defecto; puede ser un día pasado o futuro.'}</span>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="button" className="btn-secondary" onClick={cerrarAsignar} disabled={trabajando}>Cancelar</button>
            <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="button" className="auth-btn" onClick={() => void asignar()} disabled={fechasMalas.hay || !puestoId || trabajando}>{trabajando ? 'Asignando…' : 'Asignar'}</button>
          </div>
        </div>
      )}

      {quitando && (
        <ConfirmDialog
          title="Quitar del puesto"
          danger
          confirmLabel={quitando.aviso ? 'Quitar del puesto' : 'Revisando…'}
          message={!quitando.aviso ? 'Revisando sus turnos…' : (
            <>
              <p style={{ margin: '0 0 8px' }}>¿Quitar a <strong>{persona.nombre}</strong> del puesto <strong>{quitando.puesto.puesto}</strong> ({quitando.puesto.entidad})?</p>
              <div className="form-group" style={{ margin: '0 0 10px' }}>
                <label htmlFor="quitar-hasta">Hasta (último día en el puesto)</label>
                <DateInput id="quitar-hasta" value={hasta} onChange={setHasta} min="1950-01-01" max="2100-12-31" />
                {avisoAntesDelIngreso(hasta) && <span style={{ fontSize: '0.72rem', color: '#b7791f' }}>{avisoAntesDelIngreso(hasta)}</span>}
              </div>
              {errorQuitar && <ErrorBanner mensaje={errorQuitar} />}
              {quitando.aviso.total > 0 ? (
                <p style={{ margin: 0 }}>
                  {quitando.aviso.texto}. Esos turnos <strong>no se borran</strong>: quedan marcados como «por reasignar» en el horario para que Operaciones decida quién los cubre. Los turnos pasados no se tocan.
                </p>
              ) : (
                <p style={{ margin: 0 }}>No tiene turnos de hoy en adelante en este puesto.</p>
              )}
            </>
          )}
          onConfirm={() => { if (quitando.aviso) void confirmarQuitar(); }}
          onCancel={() => setQuitando(null)}
        />
      )}
    </div>
    </RegistroFechasContext.Provider>
  );
}
