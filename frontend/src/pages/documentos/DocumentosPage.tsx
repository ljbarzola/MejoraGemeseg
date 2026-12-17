import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Plus, X } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';
import { getMisDocumentos, getPedidosMios } from '../../services/contratacion-publica.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import PageHeader from '../../components/common/PageHeader';
import PageTabs from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import PorEntregarTabla from '../../components/documentos/PorEntregarTabla';
import PedidosTabla from '../../components/documentos/PedidosTabla';
import PedirDocumentoModal, { type DocumentoCreado } from '../../components/documentos/PedirDocumentoModal';
import { mensajeError } from '../../utils/entregasCp';
import { avisarCambioDocumentos } from '../../utils/documentosEvento';

type Pestana = 'entregar' | 'pedidos';

/**
 * «Documentos» (ruta /documentos): para TODA persona de la empresa, sin permiso de Contratación Pública. Dos pestañas:
 * «Por entregar» (lo que le pidieron: entrega un archivo o un enlace, ve los rechazos y vuelve a entregar) y «Pedidos
 * por mí» (lo que pidió: estado, aprobar o rechazar lo entregado con motivo, recordar). Cualquier área puede pedirle un
 * documento a otra persona; solo Contratación Pública puede pedirlo para una entidad o un proceso.
 */
export default function DocumentosPage() {
  const { canWrite } = usePerm();
  const esCP = canWrite('CONTRATACION_PUBLICA');
  const [searchParams, setSearchParams] = useSearchParams();
  const pestana: Pestana = searchParams.get('pestana') === 'pedidos' ? 'pedidos' : 'entregar';

  const [porEntregar, setPorEntregar] = useState<CPDocumentoBandeja[]>([]);
  const [pedidos, setPedidos] = useState<CPDocumentoBandeja[]>([]);
  const [cargandoE, setCargandoE] = useState(true);
  const [cargandoP, setCargandoP] = useState(true);
  const [error, setError] = useState('');
  const [pidiendo, setPidiendo] = useState(false);
  const [creado, setCreado] = useState<DocumentoCreado | null>(null);

  const cargarEntregar = useCallback((silencioso = false) => {
    if (!silencioso) setCargandoE(true);
    getMisDocumentos()
      .then((r) => { setPorEntregar(r); setError(''); avisarCambioDocumentos(); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar tus documentos.')))
      .finally(() => setCargandoE(false));
  }, []);
  const cargarPedidos = useCallback((silencioso = false) => {
    if (!silencioso) setCargandoP(true);
    getPedidosMios()
      .then((r) => { setPedidos(r); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar tus pedidos.')))
      .finally(() => setCargandoP(false));
  }, []);
  useEffect(() => { cargarEntregar(); cargarPedidos(); }, [cargarEntregar, cargarPedidos]);

  const cambiarPestana = (p: Pestana) => setSearchParams(p === 'pedidos' ? { pestana: 'pedidos' } : {}, { replace: true });
  const porRevisar = pedidos.filter((p) => p.estado === 'ENTREGADO').length;

  return (
    <div className="page-container">
      <PageHeader
        title="Documentos"
        description="Entrega los documentos que te pidieron y sigue los que pediste tú. Cualquier área puede pedirle un documento a otra persona."
        actions={<button className="auth-btn" onClick={() => setPidiendo(true)}><Plus size={16} /> Pedir documento</button>}
      />

      <PageTabs
        label="Documentos"
        value={pestana}
        onChange={cambiarPestana}
        tabs={[
          { key: 'entregar', label: `Por entregar${porEntregar.length ? ` (${porEntregar.length})` : ''}` },
          { key: 'pedidos', label: `Pedidos por mí${porRevisar ? ` (${porRevisar} por revisar)` : ''}` },
        ]}
      />

      {creado && (
        <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <CheckCircle2 size={16} />
          <span style={{ flex: '1 1 260px' }}>
            Pediste <strong>{creado.nombre}</strong>
            {creado.paraNombre ? <> para <strong>{creado.paraNombre}</strong></> : null}.
            {creado.enviada ? ' Ya se avisó a quien debe entregarlo.' : ' Sigue en borrador: se avisa cuando envíes la solicitud desde la entidad.'}
          </span>
          <button type="button" className="btn-icon-toolbar" title="Cerrar aviso" aria-label="Cerrar aviso" onClick={() => setCreado(null)}><X size={14} /></button>
        </div>
      )}
      <ErrorBanner mensaje={error} />

      {pestana === 'entregar' ? (
        <PorEntregarTabla filas={porEntregar} loading={cargandoE} onRecargar={() => cargarEntregar(true)} />
      ) : (
        <PedidosTabla
          filas={pedidos}
          loading={cargandoP}
          onRecargar={() => cargarPedidos(true)}
          conPidio={false}
          conIA
          claveTabla="doc-pedidos-mios"
          vacio="Todavía no has pedido ningún documento. Pulsa «Pedir documento» para pedirle uno a otra persona."
        />
      )}

      {pidiendo && (
        <PedirDocumentoModal
          puedeElegirDestino={esCP}
          onCancel={() => setPidiendo(false)}
          onCreado={(r) => { setPidiendo(false); setCreado(r); cargarPedidos(true); cambiarPestana('pedidos'); }}
        />
      )}
    </div>
  );
}
