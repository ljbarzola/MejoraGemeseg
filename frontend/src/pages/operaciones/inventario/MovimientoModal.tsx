import { RegistroFechasContext, useFechasInvalidas } from '../../../components/common/fechasInvalidas';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { getLotesArticulo, registrarMovimiento } from '../../../services/inventario.service';
import type { Articulo, LotesArticulo, TipoMovimiento } from '../../../types/inventario';
import { TIPO_MOVIMIENTO_LABEL } from '../../../types/inventario';
import DateInput from '../../../components/common/DateInput';
import EmpleadoSelect from '../../../components/custodias/EmpleadoSelect';
import Rastrillo from './Rastrillo';
import { formatoFecha, hoyEcuador, mensajeError, nombreArticulo, pluralUnidad } from './inventarioUi';

type Quien = 'GUARDIA' | 'PUESTO' | 'BODEGA';

/** Un puesto para elegir. `grupo` es la entidad: con ella el selector agrupa los puestos de cada una. */
export interface PuestoOpcion {
  id: number;
  texto: string;
  grupo?: string;
  nombre?: string;
}

const AYUDA: Record<TipoMovimiento, React.ReactNode> = {
  ENTRADA: <>Dotación que llega al <Rastrillo />: compra, donación o reposición.</>,
  ENTREGA: <>Sale del <Rastrillo /> y queda a cargo de un guardia o de un puesto.</>,
  DEVOLUCION: <>Vuelve al <Rastrillo /> lo que tenía un guardia o un puesto. Si vuelve dañado, se da de baja solo.</>,
  BAJA: 'Sale del inventario para siempre: dañado, perdido, vencido o usado (por ejemplo, munición de una práctica).',
  AJUSTE: <>Corrige lo que hay en el <Rastrillo /> después de contarlo: escribe cuánto sumar, o un número negativo para restar.</>,
};

const TITULO: Record<TipoMovimiento, string> = {
  ENTRADA: 'Registrar entrada de dotación',
  ENTREGA: 'Entregar dotación',
  DEVOLUCION: 'Registrar devolución de dotación',
  BAJA: 'Dar de baja dotación',
  AJUSTE: 'Ajustar el conteo de la dotación',
};

const DOCUMENTO: Partial<Record<TipoMovimiento, string>> = {
  ENTRADA: 'N.º de factura o guía',
  ENTREGA: 'N.º del acta de entrega',
  DEVOLUCION: 'N.º del acta de devolución',
};

/**
 * Registrar un movimiento del kardex. El servidor valida contra el saldo (no se entrega más de lo que hay).
 * Primero se elige qué se mueve: la dotación se registra aquí por cantidad; las armas se mueven por serie, en la pestaña «Armas».
 */
export default function MovimientoModal({
  articulos,
  puestos,
  inicial,
  onClose,
  onSaved,
}: {
  articulos: Articulo[];
  puestos: PuestoOpcion[];
  /** Con qué abre: artículo, tipo y, si viene de un puesto, ese puesto (p. ej. devolver material de un puesto). */
  inicial?: { articuloId?: number; tipo?: TipoMovimiento; puestoId?: number };
  onClose: () => void;
  /** Recibe el mensaje de éxito para mostrarlo en la pantalla (sin cambiar de pestaña). */
  onSaved: (aviso: string) => void;
}) {
  const fechasMalas = useFechasInvalidas();
  const [tipo, setTipo] = useState<TipoMovimiento>(inicial?.tipo ?? 'ENTRADA');
  const [articuloId, setArticuloId] = useState(inicial?.articuloId ? String(inicial.articuloId) : '');
  const [cantidad, setCantidad] = useState('');
  const [fecha, setFecha] = useState(hoyEcuador());
  const [quien, setQuien] = useState<Quien>(inicial?.puestoId ? 'PUESTO' : 'GUARDIA');
  const [guardia, setGuardia] = useState({ nombre: '', cedula: '' });
  const [puestoId, setPuestoId] = useState(inicial?.puestoId ? String(inicial.puestoId) : '');
  const [estado, setEstado] = useState<'NUEVO' | 'USADO' | 'DANADO'>('USADO');
  const [motivo, setMotivo] = useState('');
  const [documento, setDocumento] = useState('');
  const [vence, setVence] = useState('');
  const [lotes, setLotes] = useState<LotesArticulo | null>(null);
  const [lote, setLote] = useState('');
  const [confirmaVencido, setConfirmaVencido] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const usaTenedor = tipo === 'ENTREGA' || tipo === 'DEVOLUCION' || tipo === 'BAJA';
  // La baja puede salir de la bodega; entregar y devolver siempre involucran a alguien.
  const opcionesQuien: Quien[] = tipo === 'BAJA' ? ['BODEGA', 'GUARDIA', 'PUESTO'] : ['GUARDIA', 'PUESTO'];
  useEffect(() => {
    if (!opcionesQuien.includes(quien)) setQuien(opcionesQuien[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo]);

  const elegido = useMemo(() => articulos.find((a) => String(a.id) === articuloId), [articulos, articuloId]);
  const motivoObligatorio = tipo === 'BAJA' || tipo === 'AJUSTE';

  // Al entregar algo que caduca se elige de qué lote sale: por defecto, el vigente que vence antes.
  useEffect(() => {
    setLotes(null);
    setLote('');
    setConfirmaVencido(false);
    if (tipo !== 'ENTREGA' || !articuloId) return;
    let vigente = true;
    getLotesArticulo(Number(articuloId))
      .then((l) => {
        if (!vigente) return;
        setLotes(l);
        setLote(l.lotes.find((x) => x.estado !== 'VENCIDO')?.vence ?? '');
      })
      .catch(() => { if (vigente) setLotes(null); });
    return () => { vigente = false; };
  }, [tipo, articuloId]);

  const loteElegido = lotes?.lotes.find((l) => l.vence === lote);
  const pideLote = tipo === 'ENTREGA' && !!lotes && lotes.lotes.length > 0;
  const loteVencido = loteElegido?.estado === 'VENCIDO';

  // Los puestos se agrupan por entidad; los que no traen grupo van sueltos al principio.
  const gruposPuestos = useMemo(() => {
    const mapa = new Map<string, PuestoOpcion[]>();
    for (const p of puestos) {
      const g = p.grupo ?? '';
      mapa.set(g, [...(mapa.get(g) ?? []), p]);
    }
    return [...mapa.entries()];
  }, [puestos]);
  const textoPuesto = (id: string) => {
    const p = puestos.find((x) => String(x.id) === id);
    return p ? (p.nombre ?? p.texto) : '';
  };

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const n = Number(cantidad);
    if (!articuloId) return setError('Elige el artículo.');
    if (cantidad.trim() === '') return setError(tipo === 'AJUSTE' ? 'Escribe la cantidad a sumar o restar.' : 'Escribe la cantidad.');
    if (!Number.isInteger(n) || n === 0 || (tipo !== 'AJUSTE' && n < 0)) {
      return setError(tipo === 'AJUSTE' ? 'Escribe la cantidad a sumar o restar (distinta de cero).' : 'Escribe una cantidad entera mayor que cero.');
    }
    if (!fecha) return setError('Elige la fecha del movimiento.');
    if (usaTenedor && quien === 'GUARDIA' && !guardia.nombre) return setError('Elige al guardia de la lista.');
    if (usaTenedor && quien === 'GUARDIA' && !guardia.cedula) {
      return setError('Ese guardia aún no tiene cédula en el listado. Ponle la cédula (botón «Poner cédula» en la lista) o elige a otro.');
    }
    if (usaTenedor && quien === 'PUESTO' && !puestoId) return setError('Elige el puesto.');
    if (tipo === 'ENTREGA' && elegido && n > elegido.enBodega) {
      return setError(`En el rastrillo solo hay ${elegido.enBodega} ${pluralUnidad(elegido.unidad, elegido.enBodega)} de ${elegido.nombre}.`);
    }
    if (pideLote) {
      if (!lote) return setError('Elige de qué lote se entrega.');
      if (loteElegido && n > loteElegido.disponible) {
        return setError(`El lote que vence el ${formatoFecha(loteElegido.vence)} solo tiene ${loteElegido.disponible}. Elige otro lote o baja la cantidad.`);
      }
      if (loteVencido && !confirmaVencido) return setError('Ese lote está vencido: marca la casilla para confirmar que lo entregas de todos modos, o elige otro lote.');
    }
    if (motivoObligatorio && !motivo.trim()) return setError(tipo === 'BAJA' ? 'Explica el motivo de la baja.' : 'Explica el motivo del ajuste.');
    setSaving(true);
    setError('');
    try {
      const r = await registrarMovimiento({
        articuloId: Number(articuloId),
        tipo,
        cantidad: n,
        fecha,
        puestoId: usaTenedor && quien === 'PUESTO' ? Number(puestoId) : null,
        guardiaCedula: usaTenedor && quien === 'GUARDIA' ? guardia.cedula : null,
        guardiaNombre: usaTenedor && quien === 'GUARDIA' ? guardia.nombre : null,
        estadoDevuelto: tipo === 'DEVOLUCION' ? estado : null,
        motivo: motivo.trim() || null,
        documento: documento.trim() || null,
        vence: tipo === 'ENTRADA' && elegido?.vidaUtilMeses && vence ? vence : null,
        lote: pideLote ? lote : null,
        confirmarVencido: pideLote && loteVencido ? true : undefined,
      });
      const art = elegido ? nombreArticulo(elegido.nombre, elegido.variante) : 'artículo';
      const aQuien = quien === 'GUARDIA' ? guardia.nombre : textoPuesto(puestoId);
      const unidad = elegido ? pluralUnidad(elegido.unidad, Math.abs(n)) : '';
      const resumenLote = pideLote && loteElegido ? ` (lote que vence el ${formatoFecha(loteElegido.vence)})` : '';
      const texto =
        tipo === 'ENTRADA' ? `Entrada registrada: ${n} ${unidad} de ${art} al rastrillo.`
        : tipo === 'ENTREGA' ? `Entregado: ${n} ${art} a ${aQuien}${resumenLote}.`
        : tipo === 'DEVOLUCION' ? `Devolución registrada: ${aQuien} devolvió ${n} ${art}${estado === 'DANADO' ? ' (dañado: se dio de baja)' : ''}.`
        : tipo === 'BAJA' ? `Baja registrada: ${n} ${art}${usaTenedor && quien !== 'BODEGA' ? ` de ${aQuien}` : ' del rastrillo'}.`
        : `Ajuste registrado: ${n > 0 ? '+' : ''}${n} de ${art}. En el rastrillo quedan ${r.stock}.`;
      onSaved(texto);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar el movimiento.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{TITULO[tipo]}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar} noValidate>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}

            <>
                <div className="form-group">
                  <label>¿Qué movimiento es? *</label>
                  <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoMovimiento)}>
                    {(Object.keys(TIPO_MOVIMIENTO_LABEL) as TipoMovimiento[]).map((t) => (
                      <option key={t} value={t}>{TIPO_MOVIMIENTO_LABEL[t]}</option>
                    ))}
                  </select>
                  <small style={{ color: '#718096' }}>{AYUDA[tipo]}</small>
                </div>

                <div className="form-group">
                  <label>Artículo *</label>
                  <select value={articuloId} onChange={(e) => setArticuloId(e.target.value)}>
                    <option value="">-- Elegir artículo --</option>
                    {articulos.map((a) => (
                      <option key={a.id} value={a.id}>{nombreArticulo(a.nombre, a.variante)} (en el rastrillo: {a.enBodega})</option>
                    ))}
                  </select>
                </div>

                {usaTenedor && (
                  <>
                    <div className="form-group">
                      <label>{tipo === 'ENTREGA' ? '¿A quién se entrega?' : tipo === 'DEVOLUCION' ? '¿Quién lo devuelve?' : '¿De dónde sale?'} *</label>
                      <select value={quien} onChange={(e) => setQuien(e.target.value as Quien)}>
                        {opcionesQuien.map((q) => (
                          <option key={q} value={q}>{q === 'GUARDIA' ? 'Un guardia' : q === 'PUESTO' ? 'Un puesto' : 'El rastrillo'}</option>
                        ))}
                      </select>
                    </div>
                    {quien === 'GUARDIA' && (
                      <EmpleadoSelect label="Guardia *" source="OPERACIONES" value={guardia} onChange={setGuardia} soloElegir />
                    )}
                    {quien === 'PUESTO' && (
                      <div className="form-group">
                        <label>Puesto *</label>
                        <select value={puestoId} onChange={(e) => setPuestoId(e.target.value)}>
                          <option value="">-- Elegir puesto --</option>
                          {gruposPuestos.map(([grupo, lista]) =>
                            grupo ? (
                              <optgroup key={grupo} label={grupo}>
                                {lista.map((p) => <option key={p.id} value={p.id}>{p.nombre ?? p.texto}</option>)}
                              </optgroup>
                            ) : (
                              lista.map((p) => <option key={p.id} value={p.id}>{p.texto}</option>)
                            ),
                          )}
                        </select>
                      </div>
                    )}
                  </>
                )}

                {pideLote && lotes && (
                  <div className="form-group">
                    <label>Lote (caduca el…) *</label>
                    <select value={lote} onChange={(e) => { setLote(e.target.value); setConfirmaVencido(false); }} data-testid="mov-lote">
                      <option value="">-- Elegir lote --</option>
                      {lotes.lotes.map((l) => (
                        <option key={l.vence} value={l.vence}>
                          {formatoFecha(l.vence)} · {l.disponible} {l.disponible === 1 ? 'disponible' : 'disponibles'}{l.estado === 'VENCIDO' ? ' · VENCIDO' : ''}
                        </option>
                      ))}
                    </select>
                    <small style={{ color: '#718096' }}>Por defecto sale el lote vigente que vence antes.</small>
                    {loteVencido && (
                      <div role="alert" data-testid="mov-lote-vencido" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8, padding: '10px 12px', borderRadius: 10, background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', fontSize: '0.85rem' }}>
                        <AlertTriangle size={18} style={{ flex: '0 0 auto', marginTop: 1 }} />
                        <div>
                          <strong>Este lote venció el {formatoFecha(loteElegido?.vence)}.</strong> Un chaleco vencido ya no protege como debe.
                          <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontWeight: 600, cursor: 'pointer' }}>
                            <input type="checkbox" checked={confirmaVencido} onChange={(e) => setConfirmaVencido(e.target.checked)} style={{ width: 'auto' }} />
                            Entiendo que está vencido y lo entrego de todos modos
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: '1 1 160px' }}>
                    <label>Cantidad{elegido ? ` (${pluralUnidad(elegido.unidad, 2)})` : ''} *</label>
                    <input type="number" step="1" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 160px' }}>
                    <label>Fecha *</label>
                    <DateInput value={fecha} onChange={setFecha} max={hoyEcuador()} />
                  </div>
                </div>

                {tipo === 'DEVOLUCION' && (
                  <div className="form-group">
                    <label>¿En qué estado vuelve?</label>
                    <select value={estado} onChange={(e) => setEstado(e.target.value as 'NUEVO' | 'USADO' | 'DANADO')}>
                      <option value="NUEVO">Nuevo</option>
                      <option value="USADO">Usado, en buen estado</option>
                      <option value="DANADO">Dañado (no se puede volver a entregar)</option>
                    </select>
                  </div>
                )}

                {(motivoObligatorio || tipo === 'DEVOLUCION') && (
                  <div className="form-group">
                    <label>Motivo{motivoObligatorio ? ' *' : ''}</label>
                    <input
                      type="text"
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      placeholder={tipo === 'BAJA' ? 'Ej: se dañó, práctica de tiro, venció' : tipo === 'AJUSTE' ? 'Ej: conteo físico de octubre' : 'Opcional'}
                    />
                  </div>
                )}

                {tipo === 'ENTRADA' && elegido?.vidaUtilMeses ? (
                  <div className="form-group" style={{ maxWidth: 260 }}>
                    <label>Caduca el</label>
                    <DateInput value={vence} onChange={setVence} />
                    <small style={{ color: '#718096' }}>Opcional. Si lo dejas vacío, caduca {elegido.vidaUtilMeses} meses después de la fecha de la entrada.</small>
                  </div>
                ) : null}

                {DOCUMENTO[tipo] && (
                  <div className="form-group">
                    <label>{DOCUMENTO[tipo]}</label>
                    <input type="text" value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="Opcional" />
                  </div>
                )}
            </>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || saving}>{saving ? 'Guardando...' : 'Registrar'}</button>
          </div>
        </form>
      </div>
    </div>
    </RegistroFechasContext.Provider>
  );
}
