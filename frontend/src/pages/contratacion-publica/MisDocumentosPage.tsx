import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Plus, X } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';
import { getPedidosCP } from '../../services/contratacion-publica.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import SolicitudSinRegistrarModal from '../../components/contratacion-publica/SolicitudSinRegistrarModal';
import ErrorBanner from '../../components/common/ErrorBanner';
import PedidosTabla from '../../components/documentos/PedidosTabla';
import PedirDocumentoModal, { type DocumentoCreado } from '../../components/documentos/PedirDocumentoModal';
import { mensajeError } from '../../utils/entregasCp';

/**
 * «Por entregar» de Contratación Pública (ruta /contratacion-publica/mis-documentos): la vista del personal de CP de
 * TODO lo que se pidió desde aquí (de una entidad, de un proceso o general): qué falta, qué se entregó, qué está
 * atrasado, a quién se le pidió, y aprobar o rechazar con motivo. Quien solo debe ENTREGAR un documento lo hace en
 * «Documentos» (/documentos), que no pide permiso de Contratación Pública. El enlace `?solicitud=ID` (avisos
 * guardados antes) abre el pedido de un proceso.
 */
export default function MisDocumentosPage() {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const esCP = canWrite('CONTRATACION_PUBLICA');
  const [filas, setFilas] = useState<CPDocumentoBandeja[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pidiendo, setPidiendo] = useState(false);
  const [creado, setCreado] = useState<DocumentoCreado | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const solicitudAbierta = Number(searchParams.get('solicitud')) || null;
  const abrirPedido = (id: number | null) => setSearchParams(id ? { solicitud: String(id) } : {}, { replace: !id });

  const load = useCallback((silencioso = false) => {
    if (!silencioso) setLoading(true);
    getPedidosCP()
      .then((r) => { setFilas(r); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los pedidos.')))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { if (esCP) load(); }, [esCP, load]);

  // Sin permiso de escribir en Contratación Pública esta vista no aplica: lo suyo está en «Documentos».
  if (!esCP) return <Navigate to="/documentos" replace />;

  const porRevisar = filas.filter((f) => f.estado === 'ENTREGADO').length;
  const atrasados = filas.filter((f) => f.vencida).length;

  return (
    <div className="page-container">
      <CPPageHeader
        pantalla="por-entregar"
        title="Por entregar"
        description={
          <>
            Todo lo que se pidió desde Contratación Pública, de cualquier entidad, proceso o general: qué falta, qué se entregó y qué está atrasado. Quien debe entregar un documento lo hace en <strong>Documentos</strong>.
            {!loading && filas.length > 0 && (
              <>
                {' '}<strong>{filas.length} en curso</strong>
                {porRevisar > 0 && <> · <strong>{porRevisar} por revisar</strong></>}
                {atrasados > 0 && <> · <strong style={{ color: '#c53030' }}>{atrasados} vencido(s)</strong></>}
              </>
            )}
          </>
        }
        actions={<button className="auth-btn" onClick={() => setPidiendo(true)}><Plus size={16} /> Pedir documento</button>}
      />

      {creado && (
        <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <CheckCircle2 size={16} />
          <span style={{ flex: '1 1 260px' }}>
            Pediste <strong>{creado.nombre}</strong>{creado.paraNombre ? <> para <strong>{creado.paraNombre}</strong></> : null}
            {creado.periodo ? <> ({creado.periodo})</> : null}.
            {creado.enviada ? ' Ya se avisó a quien debe entregarlo.' : ' Sigue en borrador: los responsables lo verán cuando envíes la solicitud desde la entidad.'}
          </span>
          {creado.entidadId !== null && (
            <button className="btn-secondary" style={{ padding: '4px 12px', fontSize: '0.8rem' }} onClick={() => navigate(`/contratacion-publica/entidades/${creado.entidadId}?solicitud=${creado.solicitudId}`)}>
              Abrir la solicitud
            </button>
          )}
          <button type="button" className="btn-icon-toolbar" title="Cerrar aviso" aria-label="Cerrar aviso" onClick={() => setCreado(null)}><X size={14} /></button>
        </div>
      )}
      <ErrorBanner mensaje={error} />

      <PedidosTabla
        filas={filas}
        loading={loading}
        onRecargar={() => load(true)}
        conPidio
        conIA
        claveTabla="cp-pedidos"
        vacio="No hay documentos pedidos en curso. Pulsa «Pedir documento» para pedirle uno a otra persona."
        onAbrirPedido={(f) => (f.entidadId === null ? abrirPedido(f.solicitudId) : navigate(`/contratacion-publica/entidades/${f.entidadId}?solicitud=${f.solicitudId}`))}
      />

      {pidiendo && (
        <PedirDocumentoModal
          puedeElegirDestino
          onCancel={() => setPidiendo(false)}
          onCreado={(r) => { setPidiendo(false); setCreado(r); load(true); }}
        />
      )}

      {solicitudAbierta && (
        <SolicitudSinRegistrarModal solicitudId={solicitudAbierta} onClose={() => abrirPedido(null)} onCambio={() => load(true)} />
      )}
    </div>
  );
}
