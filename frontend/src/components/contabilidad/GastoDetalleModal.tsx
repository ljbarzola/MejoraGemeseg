import { useEffect, useRef, useState } from 'react';
import { Ban, Download, FileCheck2, Paperclip, Pencil, Trash2, Undo2, Wallet } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ConfirmDialog from '../common/ConfirmDialog';
import FormModal from '../common/FormModal';
import RowActionsMenu from '../common/RowActionsMenu';
import GastoFormModal from './GastoFormModal';
import RegistrarPagoGastoModal from './RegistrarPagoGastoModal';
import RetencionEmitidaModal from './RetencionEmitidaModal';
import RetencionEmitidaDetalleModal from './RetencionEmitidaDetalleModal';
import { dinero } from '../ventas/dashboard/DashboardBits';
import {
  anularGasto, deshacerPagoGasto, getAdjuntoGasto, getGasto, quitarAdjuntoGasto, subirAdjuntoGasto, type GastoDetalle, type PagoGasto,
} from '../../services/contabilidad-gastos.service';
import type { Retencion } from '../../services/contabilidad-retenciones.service';
import { ESTADO_PAGO_COLOR, ESTADO_PAGO_LABEL, FORMA_PAGO_LABEL, situacionVencimiento, useCatalogosGastos } from '../../utils/gastos';
import { AVISO_CONCILIADO, mensajeDe, textoDia } from '../../utils/facturacion';
import { descargarBlob } from '../../utils/archivos';
import '../../pages/contabilidad/gastos.css';

/** Detalle de un gasto: datos del comprobante, valores, pagos y archivo. Desde aquí se paga, edita, anula o adjunta. */
export default function GastoDetalleModal({
  gastoId, puedeEscribir, abrir, onClose, onCambio,
}: {
  gastoId: number;
  puedeEscribir: boolean;
  /** «anular» / «editar»: abre directo ese diálogo (desde el menú de la fila). */
  abrir?: 'anular' | 'editar';
  onClose: () => void;
  onCambio: (mensaje: string) => void;
}) {
  const cat = useCatalogosGastos();
  const [g, setG] = useState<GastoDetalle | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [pagando, setPagando] = useState(false);
  const [editando, setEditando] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errorAnular, setErrorAnular] = useState('');
  const [deshaciendo, setDeshaciendo] = useState<PagoGasto | null>(null);
  const [quitandoAdjunto, setQuitandoAdjunto] = useState(false);
  const [emitiendo, setEmitiendo] = useState(false);
  const [viendoRet, setViendoRet] = useState<{ id: number; avisos?: string[]; nueva?: boolean } | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getGasto(gastoId).then(setG).catch((e) => setError(mensajeDe(e, 'No se pudo abrir el gasto. Inténtalo de nuevo.')));
  }, [gastoId]);
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !pagando && !editando && !anulando && !deshaciendo && !emitiendo && !viendoRet) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, pagando, editando, anulando, deshaciendo, emitiendo, viendoRet]);

  const actualizado = (d: GastoDetalle, msg: string) => { setG(d); setError(''); onCambio(msg); };
  /** Una retención nueva, anulada o con otra autorización cambia el saldo: se vuelve a leer el gasto. */
  const recargarGasto = (msg: string) => {
    getGasto(gastoId).then((d) => actualizado(d, msg)).catch((e) => setError(mensajeDe(e, 'No se pudo actualizar el gasto. Cierra y vuelve a abrirlo.')));
  };

  async function accion(fn: () => Promise<GastoDetalle>, msg: string, porDefecto: string) {
    setOcupado(true);
    setError('');
    try { actualizado(await fn(), msg); } catch (e) { setError(mensajeDe(e, porDefecto)); } finally { setOcupado(false); }
  }

  async function bajarAdjunto() {
    if (!g) return;
    setOcupado(true);
    try { descargarBlob(await getAdjuntoGasto(g.id), g.adjuntoNombre ?? 'adjunto'); } catch (e) { setError(mensajeDe(e, 'No se pudo descargar el archivo.')); } finally { setOcupado(false); }
  }

  const vigente = g?.estado === 'REGISTRADO';
  const editable = vigente && (g?.pagosManuales ?? 0) === 0;
  // «Anular» desde la fila: cuando el gasto ya cargó, abre el motivo o explica por qué todavía no se puede.
  const abrirHecho = useRef(false);
  useEffect(() => {
    if (!g || !abrir || abrirHecho.current || !puedeEscribir) return;
    abrirHecho.current = true;
    if (abrir === 'editar') {
      if (!vigente) setError('Este gasto está anulado y no se puede editar.');
      else if (!editable) setError('Este gasto ya tiene pagos registrados: para editarlo, primero deshaz los pagos.');
      else setEditando(true);
      return;
    }
    if (!vigente) setError('Este gasto ya está anulado.');
    else if (!editable) setError(g.retencion ? `Para anularlo, primero anula la retención ${g.retencion.numero}.` : 'Para anularlo, primero deshaz los pagos registrados.');
    else { setMotivo(''); setErrorAnular(''); setAnulando(true); }
  }, [g, abrir, puedeEscribir, vigente, editable]);
  const mas = g && puedeEscribir ? [
    ...(editable ? [{ label: 'Editar', icon: <Pencil size={14} />, onClick: () => setEditando(true) }] : []),
    ...(vigente ? [{ label: g.adjuntoNombre ? 'Reemplazar archivo' : 'Adjuntar archivo', icon: <Paperclip size={14} />, onClick: () => archivoRef.current?.click() }] : []),
    ...(g.adjuntoNombre ? [{ label: 'Quitar archivo', icon: <Trash2 size={14} />, danger: true, onClick: () => setQuitandoAdjunto(true) }] : []),
    ...(vigente ? [{
      label: 'Anular gasto', icon: <Ban size={14} />, danger: true, disabled: !editable,
      hint: editable ? undefined : g.retencion ? `Primero anula la retención ${g.retencion.numero}` : 'Primero deshaz los pagos registrados', onClick: () => { setMotivo(''); setErrorAnular(''); setAnulando(true); },
    }] : []),
  ] : [];

  const fila = (etiqueta: string, valor: React.ReactNode) => (
    <div><dt>{etiqueta}</dt><dd>{valor || '—'}</dd></div>
  );

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Detalle del gasto" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {g ? `${cat?.tiposComprobante[g.tipoComprobante] ?? 'Comprobante'} ${g.numero}` : 'Gasto'}
              {g && <span className="gasto-pastilla" style={{ background: ESTADO_PAGO_COLOR[g.estadoPago] }}>{ESTADO_PAGO_LABEL[g.estadoPago]}</span>}
            </h3>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
          <div className="modal-body">
            <ErrorBanner mensaje={error} />
            {!g && !error && <div className="loading-state">Cargando...</div>}
            {g && (
              <>
                {g.estado === 'ANULADO' && <div className="gasto-nota gasto-nota--error">Anulado. Motivo: {g.anuladoMotivo}</div>}
                {g.estadoPago === 'VENCIDO' && <div className="gasto-nota gasto-nota--error">{situacionVencimiento(g.diasParaVencer)}: quedan {dinero(g.saldo)} por pagar.</div>}
                <dl className="gasto-ficha" style={{ margin: 0 }}>
                  {g.emisorNombre ? fila('Empresa', g.emisorNombre) : null}
                  {fila('Proveedor', <>{g.proveedorNombre}{g.tipoComprobante !== '99' && <div style={{ color: '#718096', fontFamily: 'monospace' }}>{g.proveedorIdentificacion}</div>}</>)}
                  {fila('Fecha de emisión', textoDia(g.fechaEmision))}
                  {g.tipoComprobante !== '99' && fila('Autorización', <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{g.autorizacion}</span>)}
                  {fila('Sustento tributario', g.sustento ? `${g.sustento} · ${cat?.sustentos[g.sustento] ?? ''}` : '')}
                  {fila('Categoría', cat?.categorias[g.categoria] ?? g.categoria)}
                  {fila('Cuenta contable', g.cuentaCodigo ? <>{g.cuentaCodigo} · {g.cuentaNombre}</> : <span style={{ color: '#718096' }}>Sin cuenta asignada: la categoría de este gasto aún no está enlazada a una cuenta del plan (se enlaza en Contabilidad → Plan de cuentas)</span>)}
                  {fila('Centro de costo', g.centroCosto)}
                  {fila('Forma de pago', g.formaPago === 'CREDITO' ? `Crédito, vence el ${textoDia(g.fechaVencimiento)}` : FORMA_PAGO_LABEL.CONTADO)}
                  {fila('Registrado', g.origen === 'XML' ? 'Importado del XML' : 'A mano')}
                  {g.descripcion && fila('Descripción', g.descripcion)}
                </dl>

                <div className="gasto-seccion">Valores</div>
                <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                  <table className="tasks-table">
                    <thead><tr><th title="Lo que cuesta sin IVA y lleva IVA del 15 %">Base 15 %</th><th title="Lo que cuesta sin IVA y lleva IVA del 5 %">Base 5 %</th><th title="Lo que cuesta sin IVA y no lleva IVA">Base 0 %</th><th title="Valores que la ley no considera una venta, por eso no llevan IVA">No objeto de IVA</th><th title="Valores que la ley libera del IVA aunque sí son una venta">Exento de IVA</th><th>IVA</th><th>Total</th></tr></thead>
                    <tbody><tr style={{ fontFamily: 'monospace' }}>
                      <td>{dinero(g.subtotal15)}</td><td>{dinero(g.subtotal5)}</td><td>{dinero(g.subtotal0)}</td><td>{dinero(g.subtotalNoObjeto)}</td>
                      <td>{dinero(g.subtotalExento)}</td><td>{dinero(g.iva)}</td><td style={{ fontWeight: 700 }}>{dinero(g.total)}</td>
                    </tr></tbody>
                  </table>
                </div>

                <div className="gasto-seccion">Pagos</div>
                {g.pagos.length === 0 ? (
                  <p className="gasto-ayuda" style={{ margin: 0 }}>Todavía no se ha pagado nada.</p>
                ) : (
                  <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                    <table className="tasks-table">
                      <thead><tr><th>Fecha</th><th>Medio</th><th>Referencia</th><th style={{ textAlign: 'right' }}>Monto</th>{puedeEscribir && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}</tr></thead>
                      <tbody>
                        {g.pagos.map((p) => (
                          <tr key={p.id}>
                            <td>{textoDia(p.fecha)}</td>
                            <td>{p.medio === 'RETENCION' ? 'Retención' : cat?.mediosPago[p.medio] ?? p.medio}{p.automatico && <span style={{ color: '#718096' }}> (de contado)</span>}</td>
                            <td><span className="truncate">{[p.banco, p.referencia].filter(Boolean).join(' · ') || '—'}</span></td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(p.monto)}</td>
                            {puedeEscribir && (
                              <td className="col-acciones">
                                {p.medio === 'RETENCION' ? (
                                  p.retencionId ? <RowActionsMenu actions={[{ label: 'Ver retención', icon: <FileCheck2 size={14} />, onClick: () => setViendoRet({ id: p.retencionId! }) }]} /> : null
                                ) : !p.automatico && <RowActionsMenu actions={[{ label: 'Deshacer pago', icon: <Undo2 size={14} />, danger: true, onClick: () => setDeshaciendo(p) }]} />}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="gasto-totales">
                  <span>Total <strong>{dinero(g.total)}</strong></span>
                  {(g.retenido ?? 0) > 0 && <span title="Ya descontado del saldo">Retenido <strong>{dinero(g.retenido ?? 0)}</strong></span>}
                  <span>Pagado <strong>{dinero(g.pagado - (g.retenido ?? 0))}</strong></span>
                  <span className="gasto-total">Saldo <strong style={{ color: g.saldo > 0 ? '#c53030' : '#2f855a' }}>{dinero(g.saldo)}</strong></span>
                </div>

                <div className="gasto-seccion">Archivo</div>
                <div className="gasto-archivo">
                  {g.adjuntoNombre ? (
                    <button type="button" className="btn-secondary" onClick={bajarAdjunto} disabled={ocupado} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Download size={15} /> {g.adjuntoNombre}
                    </button>
                  ) : <span className="gasto-ayuda" style={{ margin: 0 }}>Sin archivo adjunto.</span>}
                </div>
                <input ref={archivoRef} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.xml" onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  if (f.size > 5 * 1024 * 1024) { setError('El archivo pesa más de 5 MB.'); return; }
                  void accion(() => subirAdjuntoGasto(g.id, f), 'Archivo adjuntado', 'No se pudo adjuntar el archivo. Inténtalo de nuevo.');
                }} />
              </>
            )}
          </div>
          <div className="modal-actions gasto-acciones">
            {mas.length > 0 && <RowActionsMenu actions={mas} boton={{ texto: 'Más acciones', className: 'btn-secondary' }} />}
            <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
            {g?.retencion ? (
              <button type="button" className="btn-secondary" onClick={() => setViendoRet({ id: g.retencion!.id })} title={`Retención ${g.retencion.numero}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <FileCheck2 size={15} /> Ver retención
              </button>
            ) : g && puedeEscribir && vigente && g.tipoComprobante !== '99' && (
              <button type="button" className="btn-secondary" onClick={() => setEmitiendo(true)} disabled={ocupado} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <FileCheck2 size={15} /> Emitir retención
              </button>
            )}
            {g && puedeEscribir && vigente && g.saldo > 0 && (
              <button type="button" className="auth-btn" onClick={() => setPagando(true)} disabled={ocupado} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Wallet size={15} /> Registrar pago
              </button>
            )}
          </div>
        </div>
      </div>

      {pagando && g && (
        <RegistrarPagoGastoModal gasto={g} onClose={() => setPagando(false)} onHecho={(d) => { setPagando(false); actualizado(d, 'Pago registrado'); }} />
      )}
      {emitiendo && g && (
        <RetencionEmitidaModal gastoId={g.id} onClose={() => setEmitiendo(false)}
          onEmitida={(r: Retencion) => { setEmitiendo(false); setViendoRet({ id: r.id, avisos: r.avisos, nueva: true }); recargarGasto('Retención emitida'); }} />
      )}
      {viendoRet && g && (
        <RetencionEmitidaDetalleModal retencionId={viendoRet.id} puedeEscribir={puedeEscribir} avisos={viendoRet.avisos}
          tituloExito={viendoRet.nueva ? 'Retención emitida. Lo retenido ya se descontó de lo que se le debe al proveedor.' : undefined}
          onClose={() => setViendoRet(null)} onCambio={(msg) => recargarGasto(msg)} />
      )}
      {editando && g && (
        <GastoFormModal gasto={g} onClose={() => setEditando(false)} onGuardado={(d, _n, aviso) => { setEditando(false); actualizado(d, aviso ?? 'Gasto actualizado'); }} />
      )}
      {anulando && g && (
        <FormModal avisarAlDescartar
          title="Anular gasto"
          descripcion={`El gasto ${g.numero} de ${g.proveedorNombre} dejará de contar en los reportes y en lo que se debe. El registro se conserva.${g.pagos.some((p) => p.conciliado) ? AVISO_CONCILIADO : ""}`}
          onClose={() => setAnulando(false)}
          onSubmit={() => {
            setErrorAnular('');
            anularGasto(g.id, motivo.trim()).then((d) => { setAnulando(false); actualizado(d, 'Gasto anulado'); })
              .catch((e) => setErrorAnular(mensajeDe(e, 'No se pudo anular el gasto. Inténtalo de nuevo.')));
          }}
          submitLabel="Anular gasto"
          error={errorAnular}
          tamano="sm"
          faltan={motivo.trim().length < 3 ? [{ id: 'anular-motivo', etiqueta: 'Motivo' }] : []}
        >
          <div className="form-group">
            <label htmlFor="anular-motivo">Motivo *</label>
            <textarea id="anular-motivo" className="form-textarea" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej: Registrado dos veces por error" />
          </div>
        </FormModal>
      )}
      {deshaciendo && g && (
        <ConfirmDialog
          title="Deshacer pago"
          message={`Se quitará el pago de ${dinero(deshaciendo.monto)} del ${textoDia(deshaciendo.fecha)}. El saldo del gasto volverá a subir.${deshaciendo.conciliado ? AVISO_CONCILIADO : ''}`}
          confirmLabel="Deshacer pago"
          danger
          onConfirm={() => { const p = deshaciendo; setDeshaciendo(null); void accion(() => deshacerPagoGasto(p.id), 'Pago deshecho', 'No se pudo deshacer el pago. Inténtalo de nuevo.'); }}
          onCancel={() => setDeshaciendo(null)}
        />
      )}
      {quitandoAdjunto && g && (
        <ConfirmDialog
          title="Quitar archivo"
          message={`Se borrará el archivo «${g.adjuntoNombre}» de este gasto.`}
          confirmLabel="Quitar archivo"
          danger
          onConfirm={() => { setQuitandoAdjunto(false); void accion(() => quitarAdjuntoGasto(g.id), 'Archivo quitado', 'No se pudo quitar el archivo. Inténtalo de nuevo.'); }}
          onCancel={() => setQuitandoAdjunto(false)}
        />
      )}
    </>
  );
}
