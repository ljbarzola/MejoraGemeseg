import { useCallback, useEffect, useState } from 'react';
import { Ban, Download, FileCode2, RefreshCw, FileMinus, Mail, Pencil, Percent, Send, Undo2, Wallet } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ConfirmDialog from '../common/ConfirmDialog';
import FormModal from '../common/FormModal';
import GuiaEnlace from './GuiaPreview';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import { dinero } from '../ventas/dashboard/DashboardBits';
import FacturaFormModal from './FacturaFormModal';
import RegistrarCobroModal from './RegistrarCobroModal';
import EnviarFacturaModal from './EnviarFacturaModal';
import NotaCreditoModal from './NotaCreditoModal';
import RetencionModal from './RetencionModal';
import { LigaOrdenCpEmitida } from './OrdenCpSelector';
import {
  anularFactura, consultarFacturaSri, deshacerCobro, emitirFactura, enviarFacturaSri, getFactura, quitarViajeFactura, getFacturaPdf, getFacturaSriEstado,
  getFacturaXmlAutorizadoSri, getFacturaXmlSri, getNotaCreditoPdf,
  type FacturaCobro, type FacturaDetalle, type FacturaSriEstado,
} from '../../services/contabilidad.service';
import { descargarBlob, nombreSeguro } from '../../utils/archivos';
import {
  AVISO_CONCILIADO, COBRO_COLOR, COBRO_LABEL, ESTADO_FACTURA_COLOR, ESTADO_FACTURA_LABEL, FORMA_LABEL, TIPO_ID_LABEL, mensajeDe, textoDia,
  plural,
} from '../../utils/facturacion';

const BOTON = { display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' } as const;

const badge = (texto: string, color: string) => (
  <span className="status-badge" style={{ background: `${color}1f`, color }}>{texto}</span>
);

const COLOR_SRI: Record<string, string> = {
  SIN: '#718096', RECIBIDA: '#b7791f', EN_PROCESO: '#b7791f', AUTORIZADO: '#2f855a', DEVUELTA: '#c53030', NO_AUTORIZADO: '#c53030',
};

const dato = (label: string, valor?: string | null) =>
  valor ? (
    <div>
      <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#888', marginBottom: 2 }}>{label}</span>
      <span style={{ fontSize: 13, color: '#2d3748' }}>{valor}</span>
    </div>
  ) : null;

/**
 * Detalle de una factura (ventana): datos del cliente, líneas, totales y cobros, con los pasos que siguen según su
 * estado: Editar y Emitir (borrador), Registrar cobro (emitida con saldo), Anular (emitida sin cobros) y PDF.
 */
export default function FacturaDetalleModal({
  facturaId, puedeEscribir, abrir, onClose, onCambio,
}: {
  facturaId: number;
  puedeEscribir: boolean;
  /** Abre de una vez la confirmación de ese paso (el que se pidió desde la fila de la lista). */
  abrir?: 'emitir' | 'anular';
  onClose: () => void;
  /** Algo cambió (emitió, cobró, anuló…): la lista de atrás debe recargarse. */
  onCambio: () => void;
}) {
  const [f, setF] = useState<FacturaDetalle | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [editando, setEditando] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const [enviandoCorreo, setEnviandoCorreo] = useState(false);
  const [emitiendo, setEmitiendo] = useState(abrir === 'emitir');
  const [anulando, setAnulando] = useState(abrir === 'anular');
  const [cobroADeshacer, setCobroADeshacer] = useState<FacturaCobro | null>(null);
  const [acreditando, setAcreditando] = useState(false);
  const [viajeAQuitar, setViajeAQuitar] = useState<{ custodiaId: number; numeroGuia: string } | null>(null);
  const [reteniendo, setReteniendo] = useState(false);
  const [sri, setSri] = useState<FacturaSriEstado | null>(null);
  const [confirmandoSri, setConfirmandoSri] = useState(false);
  const [sriOcupado, setSriOcupado] = useState(false);

  const cargar = useCallback(() => {
    getFactura(facturaId)
      .then((d) => {
        setF(d); setError('');
        // El estado ante el SRI es un dato aparte: si no carga, la factura se sigue viendo.
        if (d.estado === 'EMITIDA') getFacturaSriEstado(d.id).then(setSri).catch(() => setSri(null));
      })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar la factura. Inténtalo de nuevo.')));
  }, [facturaId]);
  useEffect(cargar, [cargar]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editando && !cobrando && !enviandoCorreo && !emitiendo && !anulando && !cobroADeshacer && !acreditando && !reteniendo && !confirmandoSri) onClose();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, editando, cobrando, enviandoCorreo, emitiendo, anulando, cobroADeshacer, acreditando, reteniendo, confirmandoSri]);

  const actualizar = (d: FacturaDetalle) => { setF(d); setError(''); onCambio(); };

  async function emitir() {
    if (!f) return;
    setEmitiendo(false);
    setOcupado(true);
    try { actualizar(await emitirFactura(f.id)); } catch (e) { setError(mensajeDe(e, 'No se pudo emitir la factura. Inténtalo de nuevo.')); } finally { setOcupado(false); }
  }

  async function deshacer() {
    if (!cobroADeshacer) return;
    const c = cobroADeshacer;
    setCobroADeshacer(null);
    setOcupado(true);
    try { actualizar(await deshacerCobro(c.id)); } catch (e) { setError(mensajeDe(e, 'No se pudo deshacer el cobro. Inténtalo de nuevo.')); } finally { setOcupado(false); }
  }

  async function descargar() {
    if (!f) return;
    setOcupado(true);
    try {
      const blob = await getFacturaPdf(f.id);
      descargarBlob(blob, `factura_${nombreSeguro(f.numero ?? `borrador_${f.id}`)}.pdf`);
    } catch {
      setError('No se pudo descargar el PDF de la factura. Inténtalo de nuevo.');
    } finally { setOcupado(false); }
  }

  async function descargarNota(id: number, numero: string) {
    setOcupado(true);
    try {
      descargarBlob(await getNotaCreditoPdf(id), `nota_credito_${nombreSeguro(numero)}.pdf`);
    } catch {
      setError('No se pudo descargar el PDF de la nota de crédito. Inténtalo de nuevo.');
    } finally { setOcupado(false); }
  }

  async function enviarSri(consultar: boolean) {
    if (!f) return;
    setConfirmandoSri(false);
    setSriOcupado(true);
    try {
      setSri(await (consultar ? consultarFacturaSri(f.id) : enviarFacturaSri(f.id)));
      setError('');
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo comunicar con el SRI de pruebas. Inténtalo de nuevo en unos minutos.'));
      getFacturaSriEstado(f.id).then(setSri).catch(() => undefined);
    } finally { setSriOcupado(false); }
  }

  async function descargarAutorizado() {
    if (!f) return;
    setSriOcupado(true);
    try {
      descargarBlob(await getFacturaXmlAutorizadoSri(f.id), `factura_${nombreSeguro(f.numero ?? String(f.id))}_autorizada.xml`);
      setError('');
    } catch (e: any) {
      let msg = 'No se pudo descargar el XML autorizado. Inténtalo de nuevo.';
      try { const j = JSON.parse(await e?.response?.data?.text?.()); if (typeof j?.message === 'string') msg = j.message; } catch { /* mensaje por defecto */ }
      setError(msg);
    } finally { setSriOcupado(false); }
  }

  async function descargarXml(firmar: boolean) {
    if (!f) return;
    setOcupado(true);
    try {
      descargarBlob(await getFacturaXmlSri(f.id, firmar), `factura_${nombreSeguro(f.numero ?? String(f.id))}${firmar ? '' : '_sin_firma'}.xml`);
      setError('');
      cargar();
    } catch (e: any) {
      // La respuesta de error llega como archivo: se lee su mensaje corto.
      let msg = 'No se pudo generar el XML. Inténtalo de nuevo.';
      try { const j = JSON.parse(await e?.response?.data?.text?.()); if (typeof j?.message === 'string') msg = j.message; } catch { /* mensaje por defecto */ }
      setError(msg);
    } finally { setOcupado(false); }
  }

  const esBorrador = f?.estado === 'BORRADOR';
  const esEmitida = f?.estado === 'EMITIDA';

  // Acciones que no son lo principal de la ventana: van detrás de «Más acciones» para que el pie no se llene de botones.
  const masAcciones: RowAction[] = [];
  if (f && esEmitida) {
    masAcciones.push({ label: 'Descargar XML sin firma (SRI)', icon: <FileCode2 size={15} />, onClick: () => descargarXml(false), hint: 'Comprobante electrónico de pruebas; no tiene validez tributaria' });
    masAcciones.push({ label: 'Descargar XML firmado (SRI)', icon: <FileCode2 size={15} />, onClick: () => descargarXml(true), hint: 'Requiere el certificado de firma en el servidor' });
    masAcciones.push({ label: 'Enviar por correo', icon: <Mail size={15} />, onClick: () => setEnviandoCorreo(true), hint: 'Manda el PDF al cliente' });
    if (f.saldo > 0) {
      masAcciones.push({ label: 'Nota de crédito', icon: <FileMinus size={15} />, onClick: () => setAcreditando(true), hint: 'Corrige la factura sin borrarla: devolución, descuento o error' });
      masAcciones.push({ label: 'Registrar retención', icon: <Percent size={15} />, onClick: () => setReteniendo(true), hint: 'El cliente retuvo IVA o renta y te dio un comprobante' });
    }
    if (f.cobrado === 0 && !((f.acreditado ?? 0) > 0)) {
      masAcciones.push({ label: 'Anular factura', icon: <Ban size={15} />, onClick: () => setAnulando(true), danger: true, hint: 'Solo si no tiene cobros ni notas de crédito' });
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Detalle de la factura" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {f ? (f.numero ? `Factura ${f.numero}` : 'Factura en borrador') : 'Factura'}
            {f && badge(ESTADO_FACTURA_LABEL[f.estado], ESTADO_FACTURA_COLOR[f.estado])}
            {f?.estadoCobro && f.estado === 'EMITIDA' && badge(COBRO_LABEL[f.estadoCobro], COBRO_COLOR[f.estadoCobro])}
          </h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          {!f ? (
            !error && <div className="loading-state">Cargando factura...</div>
          ) : (
            <>
              {f.estado === 'ANULADA' && (
                <div className="form-ayuda ficha-ayuda-aviso"><p>Anulada{f.anuladaMotivo ? `: ${f.anuladaMotivo}` : '.'}</p></div>
              )}
              {f.estado === 'EMITIDA' && f.estadoCobro === 'VENCIDA' && f.diasVencida != null && (
                <div className="form-ayuda ficha-ayuda-aviso"><p>Vencida hace {f.diasVencida} {plural(f.diasVencida, 'día')}.</p></div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px 16px' }}>
                {dato('Empresa que factura', f.emisorNombre ?? 'Sin empresa')}
                {dato('Cliente', f.clienteNombre)}
                {dato(TIPO_ID_LABEL[f.clienteTipoId] ?? 'Identificación', f.clienteIdentificacion || 'Sin identificación')}
                {dato('Correo', f.clienteEmail)}
                {dato('Teléfono', f.clienteTelefono)}
                {dato('Dirección', f.clienteDireccion)}
                {dato('Origen', ({ OPORTUNIDAD: 'Oportunidad ganada', CONTRATO: `Contrato${f.periodo ? ` (${f.periodo})` : ''}`, VIAJES: 'Viajes de custodia' } as Record<string, string>)[f.origen] ?? 'Manual')}
                {dato('Emisión', textoDia(f.fechaEmision))}
                {dato('Vence', textoDia(f.fechaVencimiento))}
              </div>

              {!!f.viajes?.length && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'baseline', fontSize: 13 }}>
                  <strong>Guías facturadas:</strong>
                  {f.viajes.map((v) => (
                    <span key={v.custodiaId} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <GuiaEnlace custodiaId={v.custodiaId} numero={v.numeroGuia} />
                      {puedeEscribir && f.estado === 'BORRADOR' && (
                        <button type="button" className="btn-secondary" style={{ padding: '1px 8px', fontSize: 11 }} disabled={ocupado} onClick={() => setViajeAQuitar(v)}
                          aria-label={`Quitar de la factura el viaje ${v.numeroGuia}`}>Quitar</button>
                      )}
                    </span>
                  ))}
                </div>
              )}

              {esEmitida && sri && (
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', background: '#f8fafc' }}>
                  <div style={{ flex: 1, minWidth: 260, display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13 }}>SRI · ambiente de pruebas</strong>
                      {badge(sri.estadoTexto, COLOR_SRI[sri.estado ?? 'SIN'])}
                    </div>
                    {sri.mensaje && <span style={{ fontSize: 12.5, color: sri.estado === 'AUTORIZADO' ? '#2f855a' : '#4a5568' }}>{sri.mensaje}</span>}
                    {sri.estado === 'AUTORIZADO' && (
                      <span style={{ fontSize: 12, color: '#4a5568' }}>
                        Autorización <span style={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{sri.numeroAutorizacion}</span>
                        {sri.fechaAutorizacion ? ` · ${new Date(sri.fechaAutorizacion).toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })}` : ''}
                      </span>
                    )}
                    {!sri.estado && <span style={{ fontSize: 12, color: '#718096' }}>Es una prueba: no tiene validez tributaria. Las facturas reales se siguen emitiendo por fuera de esta app.</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {sri.tieneXmlAutorizado && (
                      <button type="button" className="btn-secondary" style={BOTON} onClick={descargarAutorizado} disabled={sriOcupado}>
                        <Download size={15} /> Descargar XML autorizado
                      </button>
                    )}
                    {puedeEscribir && sri.estado !== 'AUTORIZADO' && sri.estado !== 'RECIBIDA' && sri.estado !== 'EN_PROCESO' && (
                      <button type="button" className="auth-btn" style={BOTON} onClick={() => setConfirmandoSri(true)} disabled={sriOcupado || ocupado || !sri.certificadoCargado} title={sri.certificadoCargado ? undefined : sri.certificadoMensaje}>
                        <Send size={15} /> {sriOcupado ? 'Enviando al SRI…' : sri.certificadoCargado ? (sri.estado ? 'Enviar de nuevo al SRI (pruebas)' : 'Enviar al SRI (pruebas)') : 'Sube el certificado .p12 para probar'}
                      </button>
                    )}
                    {puedeEscribir && (sri.estado === 'RECIBIDA' || sri.estado === 'EN_PROCESO') && (
                      <button type="button" className="auth-btn" style={BOTON} onClick={() => enviarSri(true)} disabled={sriOcupado || ocupado}>
                        <RefreshCw size={15} /> {sriOcupado ? 'Consultando…' : 'Consultar autorización'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th style={{ width: 90 }}>Código</th>
                      <th>Descripción</th>
                      <th style={{ width: 70, textAlign: 'right' }}>Cant.</th>
                      <th style={{ width: 100, textAlign: 'right' }}>Precio</th>
                      <th style={{ width: 60, textAlign: 'right' }}>IVA</th>
                      <th style={{ width: 100, textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {f.lineas.map((l) => (
                      <tr key={l.id}>
                        <td style={{ fontFamily: 'monospace' }}>{l.codigo || '—'}</td>
                        <td>{l.descripcion}</td>
                        <td style={{ textAlign: 'right' }}>{l.cantidad}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(l.precioUnitario)}</td>
                        <td style={{ textAlign: 'right' }}>{l.ivaPct}%</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{dinero(l.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="form-row" style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: 2, fontSize: 13, color: '#4a5568' }}>
                  {f.observaciones && (<><strong>Observaciones</strong><p style={{ margin: '4px 0 0' }}>{f.observaciones}</p></>)}
                </div>
                <div style={{ flex: 1.4, border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px', fontSize: 13, display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><span style={{ fontFamily: 'monospace' }}>{dinero(f.subtotalBruto)}</span></div>
                  {f.descuento > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#c53030' }}><span>Descuento</span><span style={{ fontFamily: 'monospace' }}>−{dinero(f.descuento)}</span></div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Base imponible</span><span style={{ fontFamily: 'monospace' }}>{dinero(f.baseImponible)}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>IVA</span><span style={{ fontFamily: 'monospace' }}>{dinero(f.iva)}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: 6, fontSize: 15 }}><strong>Total</strong><strong style={{ fontFamily: 'monospace' }}>{dinero(f.total)}</strong></div>
                  {f.estado === 'EMITIDA' && (
                    <>
                      {(f.acreditado ?? 0) > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0e7490' }}><span>Notas de crédito</span><span style={{ fontFamily: 'monospace' }}>−{dinero(f.acreditado ?? 0)}</span></div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2f855a' }}><span>{(f.retenciones ?? []).length > 0 ? 'Cobrado y retenido' : 'Cobrado'}</span><span style={{ fontFamily: 'monospace' }}>{dinero(f.cobrado)}</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}><span>Saldo</span><span style={{ fontFamily: 'monospace' }}>{dinero(f.saldo)}</span></div>
                    </>
                  )}
                </div>
              </div>

              {(f.estado === 'EMITIDA' || (f.estado === 'BORRADOR' && f.cpContratoId != null)) && (
                <LigaOrdenCpEmitida factura={f} puedeEscribir={puedeEscribir && f.estado === 'EMITIDA'} onCambio={() => { cargar(); onCambio(); }} onError={setError} />
              )}

              {(f.notasCredito ?? []).length > 0 && (
                <div>
                  <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Notas de crédito</label>
                  <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                    <table className="tasks-table">
                      <thead>
                        <tr>
                          <th style={{ width: 100 }}>Fecha</th>
                          <th style={{ width: 170 }}>Número</th>
                          <th>Motivo</th>
                          <th style={{ width: 110, textAlign: 'right' }}>Total</th>
                          <th className="col-acciones"><span className="visually-hidden">PDF</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {(f.notasCredito ?? []).map((n) => (
                          <tr key={n.id}>
                            <td>{textoDia(n.fecha)}</td>
                            <td style={{ fontFamily: 'monospace' }}>{n.numero}</td>
                            <td><span className="truncate">{n.motivo}</span></td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600, color: '#0e7490' }}>−{dinero(n.total)}</td>
                            <td className="col-acciones">
                              <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center', whiteSpace: 'nowrap' }} onClick={() => descargarNota(n.id, n.numero)} disabled={ocupado}>
                                <Download size={13} /> Descargar PDF
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {f.estado !== 'BORRADOR' && (
                <div>
                  <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Cobros y retenciones</label>
                  {f.cobros.length === 0 ? (
                    <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>Todavía no se ha registrado ningún cobro ni retención.</p>
                  ) : (
                    <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                      <table className="tasks-table">
                        <thead>
                          <tr>
                            <th style={{ width: 100 }}>Fecha</th>
                            <th style={{ width: 110, textAlign: 'right' }}>Monto</th>
                            <th style={{ width: 120 }}>Forma</th>
                            <th>Banco y referencia</th>
                            {puedeEscribir && esEmitida && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}
                          </tr>
                        </thead>
                        <tbody>
                          {f.cobros.map((c) => (
                            <tr key={c.id}>
                              <td>{textoDia(c.fecha)}</td>
                              <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600, color: '#2f855a' }}>{dinero(c.monto)}</td>
                              <td>{FORMA_LABEL[c.forma] ?? c.forma}</td>
                              <td><span className="truncate">{[c.banco, c.referencia].filter(Boolean).join(' · ') || '—'}</span></td>
                              {puedeEscribir && esEmitida && (
                                <td className="col-acciones">
                                  <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }} onClick={() => setCobroADeshacer(c)} disabled={ocupado}>
                                    <Undo2 size={13} /> Deshacer
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {f && (
        <div className="modal-actions" style={{ alignItems: 'center' }}>
          <button type="button" className="btn-secondary" onClick={descargar} disabled={ocupado} style={BOTON}>
            <Download size={15} /> Descargar PDF
          </button>
          {puedeEscribir && masAcciones.length > 0 && (
            <RowActionsMenu actions={masAcciones} label="Más acciones" boton={{ texto: 'Más acciones', className: 'btn-secondary', title: 'Correo, nota de crédito, retención y anular' }} />
          )}
          <span style={{ flex: 1 }} />
          {f && puedeEscribir && esBorrador && (
            <button type="button" className="btn-secondary" onClick={() => setEditando(true)} disabled={ocupado} style={BOTON}>
              <Pencil size={15} /> Editar
            </button>
          )}
          {f && puedeEscribir && esBorrador && (
            <button type="button" className="auth-btn" onClick={() => setEmitiendo(true)} disabled={ocupado} style={BOTON}>
              <Send size={15} /> Emitir
            </button>
          )}
          {f && puedeEscribir && esEmitida && f.saldo > 0 && (
            <button type="button" className="auth-btn" onClick={() => setCobrando(true)} disabled={ocupado} style={BOTON}>
              <Wallet size={15} /> Registrar cobro
            </button>
          )}
        </div>
        )}
      </div>

      {editando && f && (
        <FacturaFormModal editar={f} onClose={() => setEditando(false)} onGuardado={(d) => { setEditando(false); actualizar(d); }} />
      )}
      {enviandoCorreo && f && (
        <EnviarFacturaModal factura={f} onClose={() => setEnviandoCorreo(false)} onEnviado={() => { setEnviandoCorreo(false); onCambio(); }} />
      )}
      {cobrando && f && (
        <RegistrarCobroModal factura={f} onClose={() => setCobrando(false)} onHecho={(d) => { setCobrando(false); actualizar(d); }} />
      )}
      {acreditando && f && (
        <NotaCreditoModal factura={f} onClose={() => setAcreditando(false)} onHecho={(d) => { setAcreditando(false); actualizar(d); }} />
      )}
      {reteniendo && f && (
        <RetencionModal factura={f} onClose={() => setReteniendo(false)} onHecho={(d) => { setReteniendo(false); actualizar(d); }} />
      )}
      {anulando && f && (
        <AnularModal numero={f.numero} onClose={() => setAnulando(false)} onAnulada={(d) => { setAnulando(false); actualizar(d); }} facturaId={f.id} />
      )}
      {viajeAQuitar && f && (
        <ConfirmDialog
          title="Quitar viaje de la factura"
          message={`El viaje ${viajeAQuitar.numeroGuia} sale de este borrador, se ajustan sus líneas y vuelve a «Viajes por cobrar» con su precio.`}
          confirmLabel="Quitar viaje"
          onConfirm={() => {
            const v = viajeAQuitar;
            setViajeAQuitar(null);
            setOcupado(true);
            quitarViajeFactura(f.id, v.custodiaId)
              .then(actualizar)
              .catch((e) => { console.error(e); setError(mensajeDe(e, 'No se pudo quitar el viaje. Inténtalo de nuevo.')); })
              .finally(() => setOcupado(false));
          }}
          onCancel={() => setViajeAQuitar(null)}
        />
      )}
      {emitiendo && f && (
        <ConfirmDialog
          title="Emitir factura"
          message={`Esta factura de ${f.clienteNombre} por ${dinero(f.total)} recibirá el siguiente número de la serie. Ya no podrá editarse; solo anularse si no tiene cobros.`}
          confirmLabel="Emitir factura"
          onConfirm={emitir}
          onCancel={() => setEmitiendo(false)}
        />
      )}
      {confirmandoSri && f && (
        <ConfirmDialog
          title="Enviar al SRI (pruebas)"
          message={`La factura ${f.numero ?? ''} se firmará y se enviará al ambiente de PRUEBAS del SRI. No tiene validez tributaria y no afecta a la factura real. La respuesta puede tardar unos segundos.`}
          confirmLabel="Enviar"
          onConfirm={() => enviarSri(false)}
          onCancel={() => setConfirmandoSri(false)}
        />
      )}
      {cobroADeshacer && (
        <ConfirmDialog
          title="Deshacer cobro"
          message={`Se quitará el cobro de ${dinero(cobroADeshacer.monto)} del ${textoDia(cobroADeshacer.fecha)}. El saldo de la factura volverá a subir.${cobroADeshacer.conciliado ? AVISO_CONCILIADO : ''}`}
          confirmLabel="Deshacer cobro"
          danger
          onConfirm={deshacer}
          onCancel={() => setCobroADeshacer(null)}
        />
      )}
    </div>
  );
}

/** Anular pide siempre un motivo: queda escrito en la factura. */
function AnularModal({ facturaId, numero, onClose, onAnulada }: { facturaId: number; numero: string | null; onClose: () => void; onAnulada: (d: FacturaDetalle) => void }) {
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function anular() {
    setError('');
    if (motivo.trim().length < 3) { setError('Escribe el motivo de la anulación.'); return; }
    setGuardando(true);
    try {
      onAnulada(await anularFactura(facturaId, motivo.trim()));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo anular la factura. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title={`Anular factura${numero ? ` ${numero}` : ''}`}
      descripcion="La factura queda anulada y deja de contar en las cifras. El número no se reutiliza."
      onClose={onClose}
      onSubmit={anular}
      submitLabel="Anular factura"
      saving={guardando}
      error={error}
      tamano="sm"
    >
      <div className="form-group">
        <label>Motivo *</label>
        <textarea className="form-textarea" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      </div>
    </FormModal>
  );
}
