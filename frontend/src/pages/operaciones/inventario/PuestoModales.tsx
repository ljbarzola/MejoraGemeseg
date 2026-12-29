import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, PackageMinus, Send, Undo2, X } from 'lucide-react';
import { enviarAPuesto, getArmas, getArticulos, moverArma, retirarDePuesto } from '../../../services/inventario.service';
import type { Arma, Articulo, PuestoInventario } from '../../../types/inventario';
import { CLASE_ARMA_LABEL, ITEMS_INSPECCION } from '../../../types/inventario';
import ColumnFilter, { FilaSinResultados } from '../../../components/common/ColumnFilter';
import EmpleadoSelect from '../../../components/custodias/EmpleadoSelect';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { opcionesDePuestos, useGruposPuestos, useScrollAlError } from './ArmaModales';
import BuscadorSelect from '../../../components/common/BuscadorSelect';
import InspeccionEstado from './InspeccionEstado';
import { InspeccionArmaModal } from './InspeccionArmaForm';
import Rastrillo from './Rastrillo';
import { mensajeError, nombreArticulo, pluralUnidad } from './inventarioUi';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const titulo = (p: PuestoInventario) => `${p.nombre}${p.contratoNumero ? ` · Contrato ${p.contratoNumero}` : ''}`;

function Cabecera({ texto, onClose }: { texto: string; onClose: () => void }) {
  return (
    <div className="modal-header">
      <h3>{texto}</h3>
      <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
    </div>
  );
}

// ───────────────────────── Lo que tiene un puesto ─────────────────────────

/**
 * Lo que tiene un puesto hoy: sus armas (quién la tiene y su inspección) y su dotación. Las acciones dependen del puesto: «Enviar» solo
 * si su contrato sigue vigente, «Retirar todo» solo si tiene algo; cada arma se puede mover o inspeccionar y cada material devolver.
 */
export function PuestoDetalleModal({
  puesto,
  puedeEscribir,
  onClose,
  onEnviar,
  onRetirar,
  onDevolverMaterial,
  onCambio,
}: {
  puesto: PuestoInventario;
  puedeEscribir: boolean;
  onClose: () => void;
  /** Sin él no se ofrece «Enviar» (contrato terminado o puesto que no está en la aplicación). */
  onEnviar?: () => void;
  /** Sin él no se ofrece «Retirar todo» (puesto vacío). */
  onRetirar?: () => void;
  /** Devolver al rastrillo parte de la dotación (abre «Registrar devolución» con el puesto ya elegido). */
  onDevolverMaterial?: (articuloId: number) => void;
  onCambio: () => void;
}) {
  const [moviendo, setMoviendo] = useState<Arma | null>(null);
  const [inspeccionando, setInspeccionando] = useState<Arma | null>(null);
  const [aviso, setAviso] = useState('');
  const armas = puesto.armas;
  const vacio = armas.length === 0 && puesto.equipo.length === 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
        <Cabecera texto={`Puesto ${puesto.nombre}`} onClose={onClose} />
        <div className="modal-body">
          <div style={{ fontSize: '0.85rem', color: '#718096' }}>{[puesto.entidad, puesto.contratoNumero ? `Contrato ${puesto.contratoNumero}${puesto.contratoTerminado ? ' (terminado)' : ''}` : null].filter(Boolean).join(' · ')}</div>
          {aviso && <div role="status" style={{ padding: '8px 12px', borderRadius: 8, background: '#f0fff4', border: '1px solid #9ae6b4', color: '#22543d', fontSize: '0.88rem' }}>{aviso}</div>}
          {puedeEscribir && puesto.contratoTerminado && !vacio && (
            <div className="form-error" style={{ background: '#fffaf0', borderColor: '#fbd38d', color: '#c05621', display: 'flex', gap: 8, alignItems: 'center' }}>
              <AlertTriangle size={16} /> El contrato terminó y el puesto todavía tiene armas o dotación: retíralos con «Retirar todo».
            </div>
          )}
          {vacio && <div className="empty-state">Este puesto no tiene armas ni dotación.</div>}

          {armas.length > 0 && (
            <>
              <h4 style={{ margin: '4px 0 0', fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Armas ({armas.length})</h4>
              <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                <table className="tasks-table">
                  <thead><tr><th>Serie</th><th>La tiene</th><th>Última inspección</th><th className="col-acciones" /></tr></thead>
                  <tbody>
                    {armas.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{a.serie}</span>
                          <div style={{ fontSize: '0.75rem', color: '#718096' }}>{[CLASE_ARMA_LABEL[a.clase], a.marca, a.calibre].filter(Boolean).join(' · ')}</div>
                        </td>
                        <td style={{ fontSize: '0.85rem' }}>{a.guardiaNombre ?? <span style={{ color: '#718096' }}>Solo el puesto</span>}</td>
                        <td><InspeccionEstado arma={a} onInspeccionar={puedeEscribir ? () => setInspeccionando(a) : undefined} /></td>
                        <td className="col-acciones">
                          {puedeEscribir && (
                            <button type="button" className="btn-secondary" style={{ padding: '6px 10px', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', display: 'inline-flex', gap: 5, alignItems: 'center' }} title="Pasarla a otro guardia o a otro puesto, sin devolverla al rastrillo" onClick={() => setMoviendo(a)}>
                              <ArrowRightLeft size={13} /> Mover
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {puesto.equipo.length > 0 && (
            <>
              <h4 style={{ margin: '8px 0 0', fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Dotación</h4>
              <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                <table className="tasks-table">
                  <thead><tr><th>Artículo</th><th style={{ width: 160 }}>Cantidad</th>{puedeEscribir && onDevolverMaterial && <th className="col-acciones" />}</tr></thead>
                  <tbody>
                    {puesto.equipo.map((e) => (
                      <tr key={e.articuloId}>
                        <td>{nombreArticulo(e.articulo, e.variante)}</td>
                        <td>{e.cantidad} {pluralUnidad(e.unidad, e.cantidad)}</td>
                        {puedeEscribir && onDevolverMaterial && (
                          <td className="col-acciones">
                            <button type="button" className="btn-secondary" style={{ padding: '6px 10px', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', display: 'inline-flex', gap: 5, alignItems: 'center' }} title="Devolver al rastrillo parte o toda esta dotación (por ejemplo, un radio dañado)" onClick={() => onDevolverMaterial(e.articuloId)}>
                              <Undo2 size={13} /> Devolver
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          {puedeEscribir && (onRetirar || onEnviar) && (
            <div style={{ display: 'flex', gap: 10 }}>
              {onRetirar && (
                <button type="button" className={onEnviar ? 'btn-secondary' : 'auth-btn'} onClick={onRetirar} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} title="Se acabó el puesto: todo vuelve al rastrillo en un paso">
                  <PackageMinus size={15} /> Retirar todo
                </button>
              )}
              {onEnviar && (
                <button type="button" className="auth-btn" onClick={onEnviar} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} title="Mandar más armas o dotación del rastrillo a este puesto">
                  <Send size={15} /> Enviar armas o dotación
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {moviendo && (
        <MoverArmaModal
          arma={moviendo}
          onClose={() => setMoviendo(null)}
          onSaved={(texto) => { setMoviendo(null); setAviso(texto); onCambio(); }}
        />
      )}
      {inspeccionando && (
        <InspeccionArmaModal arma={inspeccionando} onClose={() => setInspeccionando(null)} onSaved={(texto) => { setInspeccionando(null); setAviso(texto); onCambio(); }} />
      )}
    </div>
  );
}

// ───────────────────────── Mover un arma asignada ─────────────────────────

/** Pasar un arma que ya está asignada a otro guardia u otro puesto, sin devolverla al rastrillo. */
export function MoverArmaModal({ arma, onClose, onSaved, asignar = false }: { arma: Arma; onClose: () => void; onSaved: (aviso: string) => void; /** Arma sin puesto: el formulario dice «Asignar a un puesto» en vez de «Mover». */ asignar?: boolean }) {
  const [guardia, setGuardia] = useState({ nombre: arma.guardiaNombre ?? '', cedula: arma.guardiaCedula ?? '' });
  const [puestoId, setPuestoId] = useState(arma.puestoId ? String(arma.puestoId) : '');
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);
  const grupos = useGruposPuestos([]);
  const eligio = !!guardia.cedula || !!puestoId;

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!eligio) return setError('Elige un guardia, un puesto o ambos.');
    setSaving(true);
    setError('');
    try {
      await moverArma(arma.id, { puestoId: puestoId ? Number(puestoId) : null, guardiaCedula: guardia.cedula || null, guardiaNombre: guardia.nombre || null, motivo: motivo.trim() || null });
      const puesto = grupos.flatMap((g) => g.puestos).find((p) => String(p.id) === puestoId);
      onSaved(`${asignar ? 'Asignada' : 'Movida'}: ${arma.serie} ahora está con ${[guardia.nombre, puesto ? `puesto ${puesto.texto}` : null].filter(Boolean).join(' · ')}.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo mover el arma.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <Cabecera texto={asignar ? `Asignar el arma ${arma.serie} a un puesto` : `Mover el arma ${arma.serie}`} onClose={onClose} />
        <form onSubmit={guardar} noValidate>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#4a5568' }}>
              Ahora la tiene: <strong>{[arma.guardiaNombre, arma.puestoNombre ? `puesto ${arma.puestoNombre}` : null].filter(Boolean).join(' · ') || 'sin indicar'}</strong>.
              Elige el nuevo guardia, el nuevo puesto o ambos. Pasa directo, sin volver al <Rastrillo />.
            </p>
            <div>
              <EmpleadoSelect label="Guardia" source="OPERACIONES" value={guardia} onChange={setGuardia} soloElegir />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label>Puesto</label>
              <BuscadorSelect
                id="mover-puesto"
                value={puestoId ? Number(puestoId) : ''}
                options={opcionesDePuestos(grupos)}
                onChange={(v) => setPuestoId(v === '' ? '' : String(v))}
                placeholder="Busca por puesto, entidad o contrato…"
                vacio="Sin puesto"
                sinOpciones="No hay puestos"
              />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label>Motivo (opcional)</label>
              <input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Cambio de turno, refuerzo…" />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving || !eligio}>{saving ? (asignar ? 'Asignando...' : 'Moviendo...') : asignar ? 'Asignar el arma' : 'Mover el arma'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ───────────────────────── Enviar armas y dotación a un puesto ─────────────────────────

/**
 * Mandar a un puesto armas y dotación del rastrillo. Solo salen armas DISPONIBLES que se pueden entregar; las armas pueden ir también a un guardia.
 * Se envía todo junto y queda en el historial de cada arma y en el kardex de la dotación.
 */
export function EnviarAPuestoModal({ puesto, onClose, onSaved }: { puesto: PuestoInventario; onClose: () => void; onSaved: (aviso: string) => void }) {
  const [armas, setArmas] = useState<Arma[] | null>(null);
  const [articulos, setArticulos] = useState<Articulo[]>([]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [cant, setCant] = useState<Record<number, string>>({});
  const [guardia, setGuardia] = useState({ nombre: '', cedula: '' });
  const [revisadas, setRevisadas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);

  useEffect(() => {
    Promise.all([getArmas('DISPONIBLE'), getArticulos()])
      .then(([a, m]) => { setArmas(a); setArticulos(m.filter((x) => x.activo && x.enBodega > 0)); })
      .catch((err) => { setArmas([]); setError(mensajeError(err, 'No se pudo cargar lo que hay en el rastrillo.')); });
  }, []);

  const operativas = useMemo(() => (armas ?? []).filter((a) => a.operativa !== false), [armas]);
  const noOperativas = (armas ?? []).length - operativas.length;

  const cfA = useColumnFilters<Arma>(operativas, [
    { key: 'serie', etiqueta: 'Serie', tipo: 'texto', getValue: (a) => `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''}` },
    { key: 'clase', etiqueta: 'Clase', tipo: 'valores', getValues: (a) => ({ valor: a.clase, etiqueta: CLASE_ARMA_LABEL[a.clase] }) },
  ], { recordar: false });
  const cfM = useColumnFilters<Articulo>(articulos, [
    { key: 'articulo', etiqueta: 'Dotación', tipo: 'texto', getValue: (a) => nombreArticulo(a.nombre, a.variante) },
  ], { recordar: false });

  const alternar = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const material = articulos
    .map((a) => ({ a, n: Number(cant[a.id] || 0) }))
    .filter((x) => Number.isFinite(x.n) && x.n > 0);
  const total = sel.size + material.length;

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (total === 0) return setError('Elige al menos un arma o un artículo para enviar.');
    const pasado = material.find((x) => x.n > x.a.enBodega);
    if (pasado) return setError(`De ${pasado.a.nombre} hay ${pasado.a.enBodega} en el rastrillo: escribe una cantidad hasta ese número.`);
    setSaving(true);
    setError('');
    try {
      const r = await enviarAPuesto(puesto.puestoId!, {
        armas: [...sel],
        material: material.map((x) => ({ articuloId: x.a.id, cantidad: x.n })),
        guardiaCedula: guardia.cedula || null,
        guardiaNombre: guardia.nombre || null,
        ...(revisadas && sel.size > 0 ? { inspeccion: { momento: 'ASIGNACION', items: ITEMS_INSPECCION.map((clave) => ({ clave, ok: true })), noApta: false } } : {}),
      });
      onSaved(`Enviado a ${puesto.nombre}: ${[r.armas > 0 && plural(r.armas, 'arma', 'armas'), r.material > 0 && plural(r.material, 'artículo de dotación', 'artículos de dotación')].filter(Boolean).join(' y ')}.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo enviar al puesto.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
        <Cabecera texto={`Enviar a ${titulo(puesto)}`} onClose={onClose} />
        <form onSubmit={guardar} noValidate>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#4a5568' }}>
              Elige lo que sale del <Rastrillo /> hacia este puesto. Solo salen las armas que se pueden entregar; la dotación se descuenta del rastrillo.
            </p>

            <h4 style={{ margin: '4px 0 0', fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Armas disponibles</h4>
            {armas == null ? <div className="loading-state">Cargando...</div> : operativas.length === 0 ? (
              <div className="empty-state" style={{ padding: 12 }}>No hay armas que se puedan entregar en el rastrillo.</div>
            ) : (
              <div className="tasks-table-wrapper" style={{ flexShrink: 0, maxHeight: 270, overflowY: 'auto' }}>
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th style={{ width: 40 }} />
                      <th>Serie <ColumnFilter cf={cfA} col="serie" orden={cfA.ordenDe('serie')} /></th>
                      <th>Clase <ColumnFilter cf={cfA} col="clase" orden={cfA.ordenDe('clase')} /></th>
                      <th>Última inspección</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cfA.filas.length === 0 && <FilaSinResultados columnas={4} mensaje="No hay armas que coincidan." />}
                    {cfA.filas.map((a) => (
                      <tr key={a.id}>
                        <td><input type="checkbox" checked={sel.has(a.id)} onChange={() => alternar(a.id)} aria-label={`Enviar ${a.serie}`} /></td>
                        <td><span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{a.serie}</span><div style={{ fontSize: '0.75rem', color: '#718096' }}>{[a.marca, a.modelo, a.calibre].filter(Boolean).join(' · ')}</div></td>
                        <td style={{ fontSize: '0.85rem' }}>{CLASE_ARMA_LABEL[a.clase]}</td>
                        <td><InspeccionEstado arma={a} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {noOperativas > 0 && <small style={{ color: '#718096' }}>{plural(noOperativas, 'arma del rastrillo no se puede entregar y no aparece', 'armas del rastrillo no se pueden entregar y no aparecen')}.</small>}

            {sel.size > 0 && (
              <>
                <div>
                  <EmpleadoSelect label="Guardia que recibe las armas (opcional)" source="OPERACIONES" value={guardia} onChange={setGuardia} soloElegir />
                  <small style={{ color: '#718096' }}>Si lo eliges, todas las armas marcadas quedan a su nombre además del puesto. Si cada arma es de un guardia distinto, déjalo vacío y asígnalas después con «Mover».</small>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', fontWeight: 600 }}>
                  <input type="checkbox" checked={revisadas} onChange={(e) => setRevisadas(e.target.checked)} />
                  Las revisé antes de entregarlas y están sin novedad (se anota su inspección)
                </label>
              </>
            )}

            <h4 style={{ margin: '8px 0 0', fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Dotación</h4>
            {articulos.length === 0 ? (
              <div className="empty-state" style={{ padding: 12 }}>No hay dotación en el rastrillo.</div>
            ) : (
              <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                <table className="tasks-table">
                  <thead><tr><th>Dotación <ColumnFilter cf={cfM} col="articulo" orden={cfM.ordenDe('articulo')} /></th><th style={{ width: 130 }}>En el rastrillo</th><th style={{ width: 120 }}>Enviar</th></tr></thead>
                  <tbody>
                    {cfM.filas.length === 0 && <FilaSinResultados columnas={3} mensaje="No hay dotación que coincida." />}
                    {cfM.filas.map((a) => (
                      <tr key={a.id}>
                        <td>{nombreArticulo(a.nombre, a.variante)}</td>
                        <td>{a.enBodega} {pluralUnidad(a.unidad, a.enBodega)}</td>
                        <td><input type="text" inputMode="numeric" aria-label={`Cantidad de ${a.nombre} a enviar`} value={cant[a.id] ?? ''} onChange={(e) => setCant({ ...cant, [a.id]: e.target.value.replace(/\D/g, '') })} placeholder="0" style={{ width: 80, padding: '6px 8px' }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving || total === 0} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Send size={15} /> {saving ? 'Enviando...' : total === 0 ? 'Enviar al puesto' : `Enviar al puesto (${plural(sel.size, 'arma', 'armas')}, ${plural(material.length, 'artículo', 'artículos')})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ───────────────────────── Retirar todo de un puesto ─────────────────────────

type Revision = 'BIEN' | 'NOVEDAD' | 'NO_APTA';
type EstadoMaterial = 'NUEVO' | 'USADO' | 'DANADO';
const ESTADOS_MATERIAL: { v: EstadoMaterial; t: string }[] = [
  { v: 'USADO', t: 'Usado' },
  { v: 'NUEVO', t: 'Nuevo' },
  { v: 'DANADO', t: 'Dañado' },
];

/**
 * Se acabó el puesto: devuelve al rastrillo TODAS sus armas y su dotación en un paso. Cada arma lleva su revisión rápida
 * (bien, con novedad o no apta; con novedad se cuenta qué) y cada material su estado. El puesto queda vacío.
 */
export function RetirarTodoModal({ puesto, onClose, onSaved }: { puesto: PuestoInventario; onClose: () => void; onSaved: (aviso: string) => void }) {
  const [rev, setRev] = useState<Record<number, Revision | undefined>>({});
  const [obs, setObs] = useState<Record<number, string>>({});
  const [estado, setEstado] = useState<Record<number, EstadoMaterial>>({});
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useScrollAlError(error);

  const sinRevisar = puesto.armas.filter((a) => !rev[a.id]).length;
  const marcarFaltantes = () => setRev(Object.fromEntries(puesto.armas.map((a) => [a.id, rev[a.id] ?? 'BIEN'])));
  const boton = (activa: boolean, tono: 'ok' | 'aviso' | 'mal'): React.CSSProperties => {
    const c = tono === 'ok' ? ['#276749', '#c6f6d5'] : tono === 'aviso' ? ['#c05621', '#feebc8'] : ['#c53030', '#fed7d7'];
    return { padding: '5px 10px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', border: `1px solid ${activa ? c[0] : '#cbd5e0'}`, background: activa ? c[1] : '#fff', color: activa ? c[0] : '#4a5568' };
  };

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (sinRevisar > 0) return setError(`Falta revisar ${plural(sinRevisar, 'arma', 'armas')}: marca si volvió bien, con novedad o no apta.`);
    const sinNota = puesto.armas.find((a) => rev[a.id] !== 'BIEN' && !(obs[a.id] ?? '').trim());
    if (sinNota) return setError(`Cuenta qué encontraste en el arma ${sinNota.serie}.`);
    setSaving(true);
    setError('');
    try {
      const r = await retirarDePuesto({
        puestoId: puesto.puestoId,
        puestoNombre: puesto.puestoId == null ? puesto.nombre : null,
        armas: puesto.armas.map((a) => ({ id: a.id, revision: rev[a.id]!, observaciones: (obs[a.id] ?? '').trim() || null })),
        material: puesto.equipo.map((e) => ({ articuloId: e.articuloId, cantidad: e.cantidad, estadoDevuelto: estado[e.articuloId] ?? 'USADO' })),
        motivo: motivo.trim() || null,
      });
      onSaved(
        `${puesto.nombre} quedó vacío: volvieron al rastrillo ${[r.armas > 0 && plural(r.armas, 'arma', 'armas'), r.material > 0 && plural(r.material, 'artículo de dotación', 'artículos de dotación')].filter(Boolean).join(' y ')}.` +
          (r.noAptas > 0 ? ` ${plural(r.noAptas, 'arma volvió no apta y queda', 'armas volvieron no aptas y quedan')} fuera de servicio.` : ''),
      );
    } catch (err) {
      setError(mensajeError(err, 'No se pudo retirar lo del puesto.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
        <Cabecera texto={`Retirar todo de ${titulo(puesto)}`} onClose={onClose} />
        <form onSubmit={guardar} noValidate>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#4a5568' }}>
              Todo lo que tiene este puesto vuelve al <Rastrillo /> en un solo paso y el puesto queda vacío. Revisa cada arma al recibirla: si vuelve no apta, queda fuera de servicio hasta su siguiente mantenimiento.
            </p>

            {puesto.armas.length > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <h4 style={{ margin: 0, fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Armas ({puesto.armas.length}) · {sinRevisar === 0 ? 'todas revisadas' : `faltan ${sinRevisar} por revisar`}</h4>
                  <button type="button" className="btn-secondary" style={{ padding: '5px 10px', fontSize: '0.8rem' }} onClick={marcarFaltantes}>Marcar las que faltan como «Bien»</button>
                </div>
                <div className="tasks-table-wrapper" style={{ flexShrink: 0, maxHeight: 260, overflowY: 'auto' }}>
                  <table className="tasks-table">
                    <thead><tr><th style={{ width: '24%' }}>Serie</th><th style={{ width: '30%' }}>¿Cómo vuelve?</th><th>Qué encontraste</th></tr></thead>
                    <tbody>
                      {puesto.armas.map((a) => (
                        <tr key={a.id}>
                          <td><span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{a.serie}</span><div style={{ fontSize: '0.75rem', color: '#718096' }}>{a.guardiaNombre ?? 'Solo el puesto'}</div></td>
                          <td>
                            <span role="group" aria-label={`Estado de ${a.serie}`} style={{ display: 'inline-flex' }}>
                              <button type="button" aria-pressed={rev[a.id] === 'BIEN'} style={{ ...boton(rev[a.id] === 'BIEN', 'ok'), borderRadius: '8px 0 0 8px' }} onClick={() => setRev({ ...rev, [a.id]: 'BIEN' })}>Bien</button>
                              <button type="button" aria-pressed={rev[a.id] === 'NOVEDAD'} style={{ ...boton(rev[a.id] === 'NOVEDAD', 'aviso'), borderLeft: 0 }} onClick={() => setRev({ ...rev, [a.id]: 'NOVEDAD' })}>Novedad</button>
                              <button type="button" aria-pressed={rev[a.id] === 'NO_APTA'} style={{ ...boton(rev[a.id] === 'NO_APTA', 'mal'), borderRadius: '0 8px 8px 0', borderLeft: 0 }} onClick={() => setRev({ ...rev, [a.id]: 'NO_APTA' })}>No apta</button>
                            </span>
                          </td>
                          <td>
                            {rev[a.id] && rev[a.id] !== 'BIEN' ? (
                              <input type="text" aria-label={`Qué encontraste en ${a.serie}`} value={obs[a.id] ?? ''} onChange={(e) => setObs({ ...obs, [a.id]: e.target.value })} placeholder="Cañón sucio, falta un cargador…" style={{ width: '100%', padding: '6px 8px' }} />
                            ) : <span style={{ color: '#a0aec0' }}>—</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {puesto.equipo.length > 0 && (
              <>
                <h4 style={{ margin: '8px 0 0', fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Dotación</h4>
                <div className="tasks-table-wrapper" style={{ flexShrink: 0, maxHeight: 200, overflowY: 'auto' }}>
                  <table className="tasks-table">
                    <thead><tr><th>Artículo</th><th style={{ width: 130 }}>Cantidad</th><th style={{ width: 160 }}>¿En qué estado vuelve?</th></tr></thead>
                    <tbody>
                      {puesto.equipo.map((e) => (
                        <tr key={e.articuloId}>
                          <td>{nombreArticulo(e.articulo, e.variante)}</td>
                          <td>{e.cantidad} {pluralUnidad(e.unidad, e.cantidad)}</td>
                          <td>
                            <select aria-label={`Estado de ${e.articulo}`} value={estado[e.articuloId] ?? 'USADO'} onChange={(ev) => setEstado({ ...estado, [e.articuloId]: ev.target.value as EstadoMaterial })} style={{ padding: '6px 8px' }}>
                              {ESTADOS_MATERIAL.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <small style={{ color: '#718096' }}>Lo que vuelva «Dañado» se da de baja solo y no queda en el rastrillo.</small>
              </>
            )}

            <div className="form-group" style={{ margin: 0 }}>
              <label>Motivo (opcional)</label>
              <input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Terminó el contrato, cierre del puesto…" />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <PackageMinus size={15} /> {saving ? 'Retirando...' : 'Retirar todo y devolver al rastrillo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
