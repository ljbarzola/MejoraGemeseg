import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Copy, Eye, Mail, RefreshCw } from 'lucide-react';
import VentasPageHeader from '../../components/ventas/VentasPageHeader';
import { getContract, generateContractPdf, sendContract, getContractDocuments, fetchProtectedFile, uploadSignedContract, getContractSignatureStatus, getEstadoFirmaElectronica, cambiarTipoDocumento, enviarEnlaceCliente, generarYEnviarContrato, SalesContract, SalesContractDocument, SignatureStatus, EstadoFirmaElectronica } from '../../services/ventas.service';
import { useToast } from '../../contexts/ToastContext';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import TipoDocumentoSelect from '../../components/ventas/TipoDocumentoSelect';
import { etiquetaTipoDocumento } from '../../utils/documentoTipos';
import { camposDelCliente, listaEnTexto } from '../../utils/contratoPlantilla';
import './contratoResult.css';

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  GENERADO: 'PDF generado',
  ENVIADO: 'Enviado a firma',
  FIRMADO: 'Firmado',
};

// Traducción de los valores que devuelve SignWell (en inglés) a español.
const SIGNWELL_STATUS_LABELS: Record<string, string> = {
  Draft: 'Borrador', Created: 'Creado', Sending: 'Enviando', Sent: 'Enviado',
  Pending: 'Pendiente de firma', Viewed: 'Visto por el cliente', Completed: 'Firmado',
  'Manually completed': 'Firmado (manual)', Declined: 'Rechazado por el cliente',
  Canceled: 'Cancelado', Cancelled: 'Cancelado', Signed: 'Firmado', Bounced: 'No entregado (rebotó)', Blocked: 'Bloqueado',
  Error: 'Error', Expired: 'Expirado',
};
// SignWell manda unos estados en minúscula («sent», «created») y otros capitalizados: se normaliza antes de traducir.
const signwellStatusLabel = (s: string) => {
  const clave = s.trim().toLowerCase().replace(/^[a-z]/, (c) => c.toUpperCase());
  return SIGNWELL_STATUS_LABELS[clave] || SIGNWELL_STATUS_LABELS[s] || s;
};
// Estado del documento en el sistema (el valor guardado no cambia; solo cómo se muestra).
const ESTADO_DOCUMENTO_LABELS: Record<string, string> = {
  DRAFT: 'Borrador', DATA_RECEIVED: 'Datos recibidos, falta generar', GENERATING: 'Generando', READY: 'Listo', SENT: 'Enviado', SIGNED: 'Firmado', CANCELLED: 'Cancelado',
};

// Avance del envío: 1 = Enviado, 2 = Visto por el cliente, 3 = Firmado (0 = no enviado / no aplica).
const PASOS_FIRMA = ['Enviado', 'Visto', 'Firmado'];
function pasoDeFirma(estados: Array<string | null | undefined>): number {
  let paso = 0;
  for (const crudo of estados) {
    if (!crudo) continue;
    // SignWell a veces manda «sent» y a veces «Sent»: se compara sin distinguir mayúsculas.
    const e = crudo.trim().toLowerCase().replace(/^[a-z]/, (c) => c.toUpperCase());
    if (e === 'Completed' || e === 'Manually completed') paso = Math.max(paso, 3);
    else if (e === 'Viewed') paso = Math.max(paso, 2);
    else if (['Sent', 'Pending', 'Created', 'Sending'].includes(e)) paso = Math.max(paso, 1);
  }
  return paso;
}

// Cuando el contrato ya se envió a firmar, regenerar el PDF o editar los
// campos no cancela ese envío en SignWell — el firmante seguiría viendo la
// versión anterior. No lo bloqueamos, pero avisamos antes de dejar seguir.
const SENT_WARNING = 'Este contrato ya se envió a firmar. Regenerar el PDF o editar los campos NO cancela ese envío en SignWell — el cliente seguiría viendo (y podría firmar) la versión anterior.';

export default function ContratoResult() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [contract, setContract] = useState<SalesContract | null>(null);
  const [documents, setDocuments] = useState<SalesContractDocument[]>([]);
  const [pdfObjectUrl, setPdfObjectUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadingSigned, setUploadingSigned] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [signatureStatus, setSignatureStatus] = useState<SignatureStatus | null>(null);
  const [signingUrl, setSigningUrl] = useState<string | null>(null);
  const [pendingSentAction, setPendingSentAction] = useState<null | 'generate' | 'edit'>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  // null = todavía no se sabe. Mientras SignWell no esté conectado, enviar a firma no funciona.
  const [estadoFirma, setEstadoFirma] = useState<EstadoFirmaElectronica | null>(null);
  const signwellListo = estadoFirma ? estadoFirma.signwellConfigurado : null;
  // Cambiar el tipo del documento (Contrato, Garantía...).
  const [cambiandoTipo, setCambiandoTipo] = useState(false);
  const [tipoNuevo, setTipoNuevo] = useState('');
  const [tipoOtroNuevo, setTipoOtroNuevo] = useState('');
  const [guardandoTipo, setGuardandoTipo] = useState(false);
  // Enviar por correo el enlace para que el cliente complete su información.
  const [enviandoEnlace, setEnviandoEnlace] = useState(false);
  const [generandoYEnviando, setGenerandoYEnviando] = useState(false);
  const [enlaceAbierto, setEnlaceAbierto] = useState(false);
  const [enlaceCorreo, setEnlaceCorreo] = useState('');
  const [enlaceError, setEnlaceError] = useState('');
  const enlaceErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (enlaceError) enlaceErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [enlaceError]);

  useEffect(() => {
    getEstadoFirmaElectronica().then(setEstadoFirma).catch(() => setEstadoFirma(null));
  }, []);

  useEffect(() => { if (id) loadContract(+id); }, [id]);

  // El PDF requiere sesión iniciada, así que se descarga con el cliente
  // autenticado y se muestra como blob en vez de un <iframe src> directo.
  useEffect(() => {
    let objectUrl: string | null = null;
    setPdfError(null);
    if (contract?.generatedPdfPath) {
      fetchProtectedFile(contract.generatedPdfPath).then(blob => {
        objectUrl = URL.createObjectURL(blob);
        setPdfObjectUrl(objectUrl);
      }).catch((err: any) => {
        setPdfObjectUrl(null);
        setPdfError(
          err?.response?.status === 404
            ? 'El archivo del PDF ya no está disponible en el servidor (el servicio se reinicia periódicamente y el disco local no es permanente). Vuelve a generarlo.'
            : 'No se pudo cargar el PDF. Intenta de nuevo o vuelve a generarlo.',
        );
      });
    } else {
      setPdfObjectUrl(null);
    }
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [contract?.generatedPdfPath]);

  const loadContract = async (cid: number) => {
    try {
      const c = await getContract(cid);
      setContract(c);
      setEmailTo(c.clientEmail);
      const numeroContrato = c.contractNumber || `#${c.id}`;
      setEmailSubject(c.template?.emailSubject?.replace(/#?\{\{contractId\}\}/g, (m: string) => (c.contractNumber ? c.contractNumber : m.startsWith('#') ? `#${c.id}` : String(c.id))) || `Contrato ${numeroContrato}`);
      setEmailBody(c.template?.emailBody?.replace('{{clientName}}', c.clientName)?.replace(/#?\{\{contractId\}\}/g, (m: string) => (c.contractNumber ? c.contractNumber : m.startsWith('#') ? `#${c.id}` : String(c.id))) || `Estimado(a) ${c.clientName},\n\nAdjuntamos el contrato ${numeroContrato} para su revisión y firma.\n\nSaludos cordiales.`);
      setSigningUrl(null);
      setSignatureStatus(null);
      // Un documento ya enviado y sin firmar muestra su avance real (enviado / visto / firmado) sin tener que pulsar nada.
      if (c.signwellDocumentId && c.status === 'SENT') {
        getContractSignatureStatus(cid).then((r) => {
          setSignatureStatus(r);
          const url = r.recipients.find((x) => x.signingUrl)?.signingUrl;
          if (url) setSigningUrl(url);
          if (r.contractStatus === 'SIGNED') { showToast('¡El contrato ya está firmado!', 'success'); loadContract(cid); }
        }).catch(() => { /* el botón de actualizar lo reintenta y muestra el aviso */ });
      }
      getContractDocuments(cid)
        .then(setDocuments)
        .catch((err: any) => {
          setDocuments([]);
          showToast(err?.response?.data?.message || 'No se pudo cargar el historial de documentos', 'error');
        });
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'No se pudo cargar el contrato', 'error');
      navigate('/ventas/documentacion');
    }
  };

  const handleOpenDocument = async (filePath: string) => {
    try {
      const blob = await fetchProtectedFile(filePath);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      showToast('No se pudo abrir el archivo', 'error');
    }
  };

  const handleGenerate = async () => {
    if (!id) return;
    setGenerating(true);
    try {
      const result = await generateContractPdf(+id);
      if (result.driveWarning) {
        showToast('PDF generado, pero no se pudo guardar la copia en Drive. Si se repite, avisa a Sistemas.', 'error');
      }
      loadContract(+id);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Error al generar PDF', 'error');
    } finally { setGenerating(false); }
  };

  // Respaldo cuando el cliente ya completó pero el envío automático no salió: genera el PDF y lo manda a firma.
  const handleGenerarYEnviar = async () => {
    if (!contract) return;
    setGenerandoYEnviando(true);
    try {
      await generarYEnviarContrato(contract.id);
      showToast('PDF generado y enviado a firma', 'success');
      loadContract(contract.id);
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      showToast((Array.isArray(msg) ? msg[0] : msg) || 'No se pudo generar y enviar el documento. Intenta de nuevo.', 'error');
      loadContract(contract.id);
    } finally { setGenerandoYEnviando(false); }
  };

  const handleEnviarEnlace = async () => {
    if (!contract) return;
    const correo = enlaceCorreo.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) { setEnlaceError('Escribe un correo válido para el cliente.'); return; }
    setEnviandoEnlace(true);
    setEnlaceError('');
    try {
      const r = await enviarEnlaceCliente(contract.id, correo);
      setEnlaceAbierto(false);
      showToast(`Enlace enviado a ${r.enviadoA}`, 'success');
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setEnlaceError((Array.isArray(msg) ? msg[0] : msg) || 'No se pudo enviar el correo. Intenta de nuevo o copia el enlace.');
    } finally { setEnviandoEnlace(false); }
  };

  const handleGenerateClick = () => {
    if (contract?.status === 'SENT') { setPendingSentAction('generate'); return; }
    handleGenerate();
  };

  const handleEditFieldsClick = () => {
    if (contract?.status === 'SENT') { setPendingSentAction('edit'); return; }
    navigate(`/ventas/documentacion/${contract!.id}/editar`);
  };

  const handleConfirmSentAction = () => {
    const action = pendingSentAction;
    setPendingSentAction(null);
    if (action === 'generate') handleGenerate();
    else if (action === 'edit') navigate(`/ventas/documentacion/${contract!.id}/editar`);
  };

  const handleCheckStatus = async () => {
    if (!id) return;
    setCheckingStatus(true);
    try {
      const result = await getContractSignatureStatus(+id);
      setSignatureStatus(result);
      const url = result.recipients.find((r) => r.signingUrl)?.signingUrl;
      if (url) setSigningUrl(url);
      if (result.contractStatus === 'SIGNED' && contract?.status !== 'SIGNED') {
        showToast('¡El contrato ya está firmado!', 'success');
        loadContract(+id);
      }
      if (result.driveWarning) {
        showToast('El contrato ya está firmado, pero no se pudo guardar la copia en Drive. Si se repite, avisa a Sistemas.', 'error');
      }
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Error al consultar el estado', 'error');
    } finally { setCheckingStatus(false); }
  };

  const handleSend = async () => {
    if (!id) return;
    if (!emailTo.trim()) { showToast('El email del destinatario es requerido', 'error'); return; }
    setSending(true);
    try {
      // Se envía lo que se ve en "Envío de correo" (antes estos campos se
      // podían editar pero el servidor los ignoraba).
      const result = await sendContract(+id, { email: emailTo.trim(), subject: emailSubject, message: emailBody });
      setSigningUrl(result.signingUrl);
      showToast('Correo enviado correctamente', 'success');
      if (result.driveWarning) {
        showToast('Enviado a firma, pero no se pudo guardar la copia en Drive. Si se repite, avisa a Sistemas.', 'error');
      }
      loadContract(+id);
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      showToast((Array.isArray(msg) ? msg[0] : msg) || 'No se pudo enviar el contrato. Intenta de nuevo.', 'error');
    } finally { setSending(false); }
  };

  // Respaldo manual: si el webhook de SignWell (document_completed) no está
  // configurado en este entorno, o el documento se firmó fuera del sistema,
  // quien reciba el PDF ya firmado lo sube aquí a mano.
  const handleUploadSigned = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!id) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSigned(true);
    try {
      const result = await uploadSignedContract(+id, file);
      showToast('PDF firmado subido correctamente', 'success');
      if (result.driveWarning) {
        showToast('PDF firmado subido, pero no se pudo guardar la copia en Drive. Si se repite, avisa a Sistemas.', 'error');
      }
      loadContract(+id);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Error al subir el PDF firmado', 'error');
    } finally { setUploadingSigned(false); }
  };

  if (!contract) return <div style={{ padding: 40, textAlign: 'center', color: '#888' }}>Cargando...</div>;

  const etiquetaTipo = etiquetaTipoDocumento(contract.documentType, contract.documentTypeOther);
  const contratoDelDoc = contract.agreementLink?.agreement;
  const nombreContratoDoc = contratoDelDoc ? (contratoDelDoc.title || `Contrato #${contratoDelDoc.id}`) : '';

  const guardarTipo = async () => {
    if (!tipoNuevo) { showToast('Elige el tipo de documento.', 'error'); return; }
    if (tipoNuevo === 'OTRO' && !tipoOtroNuevo.trim()) { showToast('Escribe cómo se llama el tipo de documento «Otro».', 'error'); return; }
    setGuardandoTipo(true);
    try {
      const c = await cambiarTipoDocumento(contract.id, tipoNuevo, tipoOtroNuevo);
      setContract({ ...contract, documentType: c.documentType, documentTypeOther: c.documentTypeOther });
      setCambiandoTipo(false);
      showToast(`El documento de ${contract.clientName} ahora es de tipo «${etiquetaTipoDocumento(c.documentType, c.documentTypeOther)}».`, 'success');
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'No se pudo cambiar el tipo del documento', 'error');
    } finally { setGuardandoTipo(false); }
  };

  const statusColors: Record<string, string> = {
    DRAFT: '#f59e0b', DATA_RECEIVED: '#0e7490', GENERATING: '#3b82f6', READY: '#10b981',
    SENT: '#8b5cf6', SIGNED: '#059669', CANCELLED: '#ef4444',
  };

  const clientFields = contract.template?.fields?.filter(f => f.isClientField) || [];
  // Subido ya hecho: no tiene plantilla, así que no se genera ni se envía a firma desde el sistema.
  const subido = !contract.template;
  const nombreDoc = contract.fieldValues?.titulo ? String(contract.fieldValues.titulo) : null;
  const isReady = contract.status === 'READY';
  // «Datos recibidos»: el cliente ya envió su parte y falta generar el PDF; se trata como borrador para generarlo.
  const isDraft = contract.status === 'DRAFT' || contract.status === 'DATA_RECEIVED';
  const camposCliente = camposDelCliente(contract.template?.fields || [], contract.fieldValues || {});
  const clienteEnlace = camposCliente.filter((c) => c.donde === 'ENLACE').map((c) => c.label);
  const clienteFirma = camposCliente.filter((c) => c.donde === 'FIRMA').map((c) => c.label);

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{ padding: '16px 24px 8px', background: '#fff', borderBottom: '1px solid #e2e8f0', flexShrink: 0 }}>
        <VentasPageHeader
          title={`${subido ? 'Documento subido' : 'Documento'} ${contract.contractNumber || `#${contract.id}`}${nombreDoc ? ` · ${nombreDoc}` : ''} — ${contract.clientName}`}
          onVolver={() => navigate('/ventas/documentacion')}
          ayuda={null}
          description={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <span style={{ padding: '3px 10px', borderRadius: 12, background: statusColors[contract.status] || '#888', color: '#fff', fontSize: 11, fontWeight: 600 }}>{ESTADO_DOCUMENTO_LABELS[contract.status] || contract.status}</span>
              <span>
                Tipo:{' '}
                {etiquetaTipo
                  ? <span className="status-badge" style={{ backgroundColor: '#eef2f7', color: '#334155' }}>{etiquetaTipo}</span>
                  : <span style={{ color: '#a0aec0' }}>sin tipo</span>}{' '}
                <button type="button" className="enlace-tabla" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13 }}
                  onClick={() => { setTipoNuevo(contract.documentType || ''); setTipoOtroNuevo(contract.documentTypeOther || ''); setCambiandoTipo(true); }}>
                  Cambiar tipo
                </button>
              </span>
              <span>
                Contrato:{' '}
                {contratoDelDoc ? (
                  <a className="enlace-tabla" href={`/ventas/contratos/${contratoDelDoc.id}`}
                    title={`Ver el contrato «${nombreContratoDoc}» de ${contract.clientName}`}
                    onClick={(e) => { e.preventDefault(); navigate(`/ventas/contratos/${contratoDelDoc.id}`); }}>
                    {nombreContratoDoc}
                  </a>
                ) : <span style={{ color: '#a0aec0' }}>no está asociado a ningún contrato</span>}
              </span>
            </span>
          }
          actions={!subido && contract.status !== 'SIGNED' ? (
            <>
              <button className="btn-secondary" onClick={handleEditFieldsClick}>
                Editar campos
              </button>
              <button className="auth-btn" onClick={handleGenerateClick} disabled={generating}>
                {generating ? 'Generando PDF...' : contract.generatedPdfPath ? 'Regenerar PDF' : 'Generar PDF'}
              </button>
            </>
          ) : undefined}
        />
      </div>

      {cambiandoTipo && (
        <div className="modal-overlay" onClick={() => setCambiandoTipo(false)}>
          <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Cambiar el tipo del documento</h3>
              <button className="modal-close" onClick={() => setCambiandoTipo(false)} aria-label="Cerrar">✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 13, color: '#666', marginTop: 0 }}>
                Documento {contract.contractNumber || `#${contract.id}`} de {contract.clientName}
                {contratoDelDoc ? `, del contrato «${nombreContratoDoc}»` : ''}.
              </p>
              <div className="form-group">
                <label>Tipo de documento *</label>
                <TipoDocumentoSelect tipo={tipoNuevo} tipoOtro={tipoOtroNuevo} onChange={(t, o) => { setTipoNuevo(t); setTipoOtroNuevo(o); }} />
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setCambiandoTipo(false)}>Cancelar</button>
              <button className="auth-btn" onClick={guardarTipo} disabled={guardandoTipo}>{guardandoTipo ? 'Guardando...' : 'Guardar'}</button>
            </div>
          </div>
        </div>
      )}

      {pendingSentAction && (
        <ConfirmDialog
          title="Contrato ya enviado a firmar"
          message={SENT_WARNING}
          confirmLabel="Continuar de todas formas"
          danger
          onConfirm={handleConfirmSentAction}
          onCancel={() => setPendingSentAction(null)}
        />
      )}

      {contract.clientFillToken && (
        <div style={{ padding: '10px 24px', background: contract.clientFilledAt ? '#f0fdf4' : '#fffbeb', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', flexShrink: 0 }}>
          {contract.clientFilledAt ? (
            <>
            <span style={{ fontSize: 13, color: '#166534' }}>
              ✅ El cliente ya envió su información.{' '}
              {contract.status === 'DATA_RECEIVED' && 'Falta generar el PDF y enviarlo a firma.'}
              {contract.status === 'GENERATING' && 'Se está generando el PDF y enviándolo a firma.'}
              {contract.status === 'READY' && 'El PDF está listo: envíalo a firma.'}
            </span>
            {contract.status === 'DATA_RECEIVED' && (
              <button type="button" className="auth-btn" onClick={handleGenerarYEnviar} disabled={generandoYEnviando}>
                {generandoYEnviando ? 'Generando y enviando...' : 'Generar y enviar'}
              </button>
            )}
            </>
          ) : (
            <>
              <span style={{ fontSize: 13, color: '#92400e', flex: '1 1 320px' }}>
                {clienteEnlace.length > 0
                  ? <>Falta que el cliente complete <strong>{listaEnTexto(clienteEnlace)}</strong> en el enlace.</>
                  : 'El cliente todavía debe completar información antes de firmar.'}
                {clienteFirma.length > 0 && <> Después, al firmar, completará <strong>{listaEnTexto(clienteFirma)}</strong>.</>}
                {' '}Cuando termine, el documento se envía a firma solo.
              </span>
              <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                onClick={() => {
                  const url = `${window.location.origin}/ventas/contratos/completar/${contract.clientFillToken}`;
                  navigator.clipboard.writeText(url);
                  showToast('Link copiado al portapapeles', 'success');
                }}>
                <Copy size={14} /> Copiar link para el cliente
              </button>
              <button type="button" className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                onClick={() => { setEnlaceCorreo(contract.clientEmail || ''); setEnlaceError(''); setEnlaceAbierto(true); }}>
                <Mail size={14} /> Enviar enlace al cliente por correo
              </button>
            </>
          )}
        </div>
      )}

      {enlaceAbierto && (
        <div className="modal-overlay" onClick={() => !enviandoEnlace && setEnlaceAbierto(false)}>
          <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Enviar enlace al cliente</h3>
              <button className="modal-close" onClick={() => setEnlaceAbierto(false)} aria-label="Cerrar" disabled={enviandoEnlace}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 13, color: '#666', marginTop: 0 }}>
                Se le envía un correo con el enlace para que complete{clienteEnlace.length > 0 ? <> <strong>{listaEnTexto(clienteEnlace)}</strong></> : ' su información'}.
                Cuando termine, el documento se envía a firma automáticamente.
              </p>
              {enlaceError && (
                <div ref={enlaceErrorRef} role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 12 }}>
                  {enlaceError}
                </div>
              )}
              <div className="form-group">
                <label>Correo del cliente</label>
                <input type="email" value={enlaceCorreo} onChange={(e) => setEnlaceCorreo(e.target.value)} autoFocus />
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setEnlaceAbierto(false)} disabled={enviandoEnlace}>Cancelar</button>
              <button className="auth-btn" onClick={handleEnviarEnlace} disabled={enviandoEnlace}>{enviandoEnlace ? 'Enviando...' : 'Enviar enlace'}</button>
            </div>
          </div>
        </div>
      )}

      <div className="doc-firma-cuerpo" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Left: PDF viewer */}
        <div className="doc-firma-visor" style={{ flex: 1, overflow: 'auto', background: '#e8e8e8', display: 'flex', justifyContent: 'center', padding: 20 }}>
          {contract.generatedPdfPath ? (
            pdfObjectUrl ? (
              <iframe src={pdfObjectUrl} style={{ width: '100%', height: '100%', border: 'none', background: '#fff', minHeight: 600 }} title="PDF" />
            ) : pdfError ? (
              <div style={{ textAlign: 'center', padding: 80, color: '#888', maxWidth: 420 }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>⚠️</div>
                <div style={{ fontSize: 14, marginBottom: 16 }}>{pdfError}</div>
                {isDraft || contract.status === 'READY' ? (
                  <button className="auth-btn" onClick={handleGenerate} disabled={generating}>
                    {generating ? 'Generando...' : 'Regenerar PDF'}
                  </button>
                ) : null}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: 80, color: '#888' }}>Cargando PDF...</div>
            )
          ) : (
            <div style={{ textAlign: 'center', padding: 80, color: '#888' }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}>📄</div>
              <div style={{ fontSize: 14, marginBottom: 16 }}>El PDF aún no ha sido generado</div>
              {isDraft && (
                <button className="auth-btn" onClick={handleGenerate} disabled={generating}>
                  Generar PDF
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right: Email config */}
        <div className="doc-firma-panel" style={{ width: 380, background: '#fff', borderLeft: '1px solid #ddd', display: 'flex', flexDirection: 'column', overflow: 'hidden', flexShrink: 0 }}>
          <div className="doc-firma-panel-scroll" style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
          {/* Client fields — qué se le va a pedir al cliente, y cómo (antes o al firmar) */}
          {clientFields.length > 0 && (
            <div style={{ padding: 16, borderBottom: '1px solid #eee' }}>
              <div className="form-seccion-cab">
                <h3 className="form-seccion-titulo">Información que se le pedirá al cliente</h3>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #eee' }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px', color: '#888' }}>Campo</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px', color: '#888' }}>Cómo</th>
                  </tr>
                </thead>
                <tbody>
                  {clientFields.map(f => (
                    <tr key={f.id} style={{ borderBottom: '1px solid #f5f5f5' }}>
                      <td style={{ padding: '4px 6px' }}>{f.label}</td>
                      <td style={{ padding: '4px 6px', color: '#888' }}>
                        {f.fieldType === 'TABLE' ? 'Por link, antes de firmar' : 'Dentro del documento, al firmar (SignWell)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {subido && (
            <div style={{ padding: 16, borderBottom: '1px solid #eee', fontSize: 13, color: '#5a6678', lineHeight: 1.5 }}>
              <div className="form-seccion-cab">
                <h3 className="form-seccion-titulo">Documento subido ya hecho</h3>
              </div>
              Este PDF de <strong>{contract.salesClient?.name || contract.clientName}</strong> se subió tal cual: no sale de una plantilla,
              así que no se genera ni se envía a firma desde aquí.
            </div>
          )}

          {!subido && (<>
          <div style={{ padding: 16, borderBottom: '1px solid #eee' }}>
            <div className="form-seccion-cab">
              <h3 className="form-seccion-titulo">Envío de correo</h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group">
                <label>Para</label>
                <input value={emailTo} onChange={e => setEmailTo(e.target.value)} type="email" />
              </div>
              <div className="form-group">
                <label>Asunto</label>
                <input value={emailSubject} onChange={e => setEmailSubject(e.target.value)} />
              </div>
              <div className="form-group">
                <label>Mensaje</label>
                <textarea value={emailBody} onChange={e => setEmailBody(e.target.value)} rows={5} />
              </div>
            </div>
          </div>

          </>)}

          {/* Estado de la firma en SignWell — a demanda, no hay polling automático */}
          {contract.signwellDocumentId && (
            <div style={{ padding: 16, borderBottom: '1px solid #eee' }}>
              <div className="form-seccion-cab" style={{ marginBottom: 8 }}>
                <h3 className="form-seccion-titulo">Estado de la firma</h3>
                <button type="button" className="btn-secondary icon-btn" onClick={handleCheckStatus} disabled={checkingStatus}
                  title={checkingStatus ? 'Consultando...' : 'Actualizar estado de la firma'} aria-label="Actualizar estado de la firma">
                  <RefreshCw size={14} />
                </button>
              </div>
              {(() => {
                const paso = contract.status === 'SIGNED' ? 3 : pasoDeFirma([signatureStatus?.status, ...(signatureStatus?.recipients.map((r) => r.status) ?? []), contract.signwellStatus || 'Sent']);
                const mal = signatureStatus?.status === 'Declined' || signatureStatus?.status === 'Canceled' || signatureStatus?.status === 'Expired' || signatureStatus?.status === 'Bounced';
                return (
                  <>
                    <div className="doc-firma-pasos" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 10px' }} aria-label="Avance de la firma">
                      {PASOS_FIRMA.map((nombre, i) => {
                        const hecho = paso >= i + 1 && !mal;
                        return (
                          <div key={nombre} style={{ display: 'flex', alignItems: 'center', gap: 6, flex: i < 2 ? 1 : '0 0 auto' }}>
                            <span style={{ width: 22, height: 22, borderRadius: '50%', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, background: hecho ? '#059669' : '#e2e8f0', color: hecho ? '#fff' : '#64748b' }}>{hecho ? '✓' : i + 1}</span>
                            <span style={{ fontSize: 12, fontWeight: hecho ? 600 : 400, color: hecho ? '#065f46' : '#64748b' }}>{nombre}</span>
                            {i < 2 && <span style={{ flex: 1, height: 2, background: paso >= i + 2 && !mal ? '#059669' : '#e2e8f0' }} />}
                          </div>
                        );
                      })}
                    </div>
                    <div style={{ fontSize: 13, marginBottom: signatureStatus ? 8 : 0, color: mal ? '#c33' : undefined }}>
                      {checkingStatus ? 'Consultando...' : signatureStatus ? signwellStatusLabel(signatureStatus.status) : signwellStatusLabel(contract.signwellStatus || 'Sent')}
                    </div>
                  </>
                );
              })()}
              {signingUrl && contract.status !== 'SIGNED' && (
                <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 8 }}
                  title="Copiar link de firma del cliente (SignWell)"
                  onClick={() => {
                    navigator.clipboard.writeText(signingUrl);
                    showToast('Link de firma copiado al portapapeles', 'success');
                  }}>
                  <Copy size={14} /> Copiar link de firma
                </button>
              )}
              {signatureStatus && signatureStatus.recipients.length > 0 && (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                  <tbody>
                    {signatureStatus.recipients.map((r, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid #f5f5f5' }}>
                        <td style={{ padding: '4px 6px' }}>{r.name || r.email || '—'}</td>
                        <td style={{ padding: '4px 6px', color: r.bounced ? '#c33' : '#888' }}>
                          {r.bounced ? `No entregado${r.bouncedDetails ? `: ${r.bouncedDetails}` : ''}` : (r.status ? signwellStatusLabel(r.status) : '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Document history */}
          {documents.length > 0 && (
            <div style={{ padding: 16, borderBottom: '1px solid #eee' }}>
              <div className="form-seccion-cab">
                <h3 className="form-seccion-titulo">Historial de documentos</h3>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #eee' }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px', color: '#888' }}>Tipo</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px', color: '#888' }}>Fecha</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px', color: '#888' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map(d => (
                    <tr key={d.id} style={{ borderBottom: '1px solid #f5f5f5' }}>
                      <td style={{ padding: '4px 6px' }}>{DOCUMENT_TYPE_LABELS[d.type] || d.type}</td>
                      <td style={{ padding: '4px 6px', color: '#888' }}>{new Date(d.createdAt).toLocaleString('es-EC')}</td>
                      <td style={{ padding: '4px 6px', textAlign: 'right' }}>
                        <button type="button" className="btn-secondary icon-btn" onClick={() => handleOpenDocument(d.filePath)}
                          title="Ver documento" aria-label="Ver documento">
                          <Eye size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </div>

          {/* Send button — outside the scroll area so it's always reachable */}
          <div style={{ padding: 16, borderTop: '1px solid #eee', flexShrink: 0 }}>
            {!subido && signwellListo === false && (
              <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6, padding: '8px 10px', marginBottom: 8, fontSize: 12, color: '#7c2d12', lineHeight: 1.45 }}>
                <strong>Firma electrónica sin conectar.</strong> Falta registrar la clave de SignWell en el servidor (avisa a Sistemas), por eso no se puede enviar a firma
                el documento de {contract.salesClient?.name || contract.clientName}. Si ya lo firmaron por otro medio, sube el PDF firmado.
              </div>
            )}
            {!subido && estadoFirma?.signwellConfigurado && estadoFirma.modoPrueba && (
              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 6, padding: '8px 10px', marginBottom: 8, fontSize: 12, color: '#1e3a8a', lineHeight: 1.45 }}>
                <strong>Modo de prueba.</strong> Lo que se envíe es un documento de prueba, sin validez legal.
                {estadoFirma.permitidosEnPruebas.length > 0 && <> En este entorno solo se puede enviar a: {estadoFirma.permitidosEnPruebas.join(', ')}.</>}
              </div>
            )}
            {!subido && (
              <button className="auth-btn" onClick={handleSend} disabled={sending || !isReady || signwellListo === false}
                style={{ width: '100%', ...(isReady && signwellListo !== false ? { background: '#059669' } : {}) }}>
                {sending ? 'Enviando...' : signwellListo === false ? 'Enviar a firma · falta conectar SignWell' : isReady ? 'Enviar a firma electrónica (SignWell)' : contract.status === 'SENT' ? 'Ya se envió a firma' : contract.status === 'SIGNED' ? 'Documento firmado' : 'Genera el PDF primero'}
              </button>
            )}
            {!isDraft && contract.status !== 'SIGNED' && (
              <label className="btn-secondary" style={{ display: 'block', width: '100%', textAlign: 'center', marginTop: subido ? 0 : 8, cursor: uploadingSigned ? 'default' : 'pointer', boxSizing: 'border-box' }}>
                {uploadingSigned ? 'Subiendo...' : 'Subir PDF firmado'}
                <input type="file" accept="application/pdf" onChange={handleUploadSigned} disabled={uploadingSigned} style={{ display: 'none' }} />
              </label>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
