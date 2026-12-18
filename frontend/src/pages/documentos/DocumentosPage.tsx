import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Plus, X } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';
import { getMisDocumentos, getPedidosCP, getPedidosMios } from '../../services/contratacion-publica.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import PageHeader from '../../components/common/PageHeader';
import PageTabs from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import PorEntregarTabla from '../../components/documentos/PorEntregarTabla';
import PedidosTabla from '../../components/documentos/PedidosTabla';
import DocumentosTab from '../../components/documentos/biblioteca/DocumentosTab';
import PorProvinciaTab from '../../components/documentos/biblioteca/PorProvinciaTab';
import type { Documento } from '../../types/documentos';
import PedirDocumentoModal, { type DocumentoCreado } from '../../components/documentos/PedirDocumentoModal';
import { mensajeError } from '../../utils/entregasCp';
import { avisarCambioDocumentos } from '../../utils/documentosEvento';

type Pestana = 'entregar' | 'pedidos' | 'documentos' | 'provincia';

/**
 * «Documentos» (ruta /documentos): un solo módulo. Para TODA persona de la empresa: «Para mí» (lo que le pidieron: entrega un
 * archivo, un enlace o una nota, o usa el documento vigente) y «Pedidos» (lo que pidió: estado, aprobar o rechazar lo
 * entregado, recordar y enviar borradores; con los filtros «Por aprobar» y «Del mes»). El personal de Contratación Pública que
 * escribe ve en «Pedidos» también todo lo pedido desde CP. Quien ve Operaciones o Contratación Pública ve «Documentos»
 * (permisos, pólizas, convenios, uniformes, armas… con su vigencia y renovación) y «Por provincia».
 * Enlaces antiguos: `?pestana=cp` y `?pestana=empresa` siguen funcionando.
 */
export default function DocumentosPage() {
  const navigate = useNavigate();
  const { canView, canWrite } = usePerm();
  const esCP = canWrite('CONTRATACION_PUBLICA');
  const verDocumentos = canView('OPERACIONES') || canView('CONTRATACION_PUBLICA');
  // Subir y actualizar: Operaciones, y Contratación Pública si puede escribir en su módulo (la misma regla del servidor).
  const puedeEscribirDocumentos = canWrite('OPERACIONES') || canWrite('CONTRATACION_PUBLICA');
  const [searchParams, setSearchParams] = useSearchParams();
  const pedida = searchParams.get('pestana');
  const pestana: Pestana =
    pedida === 'pedidos' || pedida === 'cp' ? 'pedidos'
    : (pedida === 'documentos' || pedida === 'empresa') && verDocumentos ? 'documentos'
    : pedida === 'provincia' && verDocumentos ? 'provincia'
    : 'entregar';
  const filtro = searchParams.get('filtro');
  const soloPorAprobar = filtro === 'por-aprobar';
  const soloDelMes = filtro === 'del-mes';
  const resaltarId = Number(searchParams.get('documento')) || null;

  const [porEntregar, setPorEntregar] = useState<CPDocumentoBandeja[]>([]);
  const [pedidos, setPedidos] = useState<CPDocumentoBandeja[]>([]);
  const [pedidosCP, setPedidosCP] = useState<CPDocumentoBandeja[]>([]);
  const [cargandoE, setCargandoE] = useState(true);
  const [cargandoP, setCargandoP] = useState(true);
  const [cargandoCP, setCargandoCP] = useState(esCP);
  const [error, setError] = useState('');
  const [pidiendo, setPidiendo] = useState(false);
  const [creado, setCreado] = useState<DocumentoCreado | null>(null);
  const [renovando, setRenovando] = useState<Documento | null>(null);

  const cargarEntregar = useCallback((silencioso = false) => {
    if (!silencioso) setCargandoE(true);
    getMisDocumentos()
      .then((r) => { setPorEntregar(r); setError(''); avisarCambioDocumentos(); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar tus documentos.')); })
      .finally(() => setCargandoE(false));
  }, []);
  const cargarPedidos = useCallback((silencioso = false) => {
    if (!silencioso) setCargandoP(true);
    getPedidosMios()
      .then((r) => { setPedidos(r); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar tus pedidos.')); })
      .finally(() => setCargandoP(false));
  }, []);
  const cargarCP = useCallback((silencioso = false) => {
    if (!esCP) return;
    if (!silencioso) setCargandoCP(true);
    getPedidosCP()
      .then((r) => { setPedidosCP(r); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar los pedidos de Contratación Pública.')); })
      .finally(() => setCargandoCP(false));
  }, [esCP]);
  useEffect(() => { cargarEntregar(); cargarPedidos(); cargarCP(); }, [cargarEntregar, cargarPedidos, cargarCP]);

  const irA = (p: Pestana, extra?: Record<string, string>) =>
    setSearchParams(p === 'entregar' ? {} : { pestana: p, ...extra }, { replace: true });
  // «Pedidos»: lo que pedí yo y, si trabajo en Contratación Pública, todo lo pedido desde CP (sin repetir los míos).
  const todosPedidos = useMemo(() => {
    const vistos = new Set<number>();
    return [...pedidos, ...pedidosCP].filter((p) => (vistos.has(p.id) ? false : (vistos.add(p.id), true)));
  }, [pedidos, pedidosCP]);
  const porAprobar = todosPedidos.filter((p) => p.estado === 'ENTREGADO' && !p.borrador && p.puedeRevisar);
  const delMes = todosPedidos.filter((p) => p.tipoPedido === 'ENTIDAD');
  const filasPedidos = soloPorAprobar ? porAprobar : soloDelMes ? delMes : todosPedidos;

  const tabs: { key: Pestana; label: string }[] = [
    { key: 'entregar', label: `Para mí${porEntregar.length ? ` (${porEntregar.length})` : ''}` },
    { key: 'pedidos', label: `Pedidos${porAprobar.length ? ` (${porAprobar.length} por aprobar)` : ''}` },
    ...(verDocumentos ? [{ key: 'documentos' as const, label: 'Documentos' }, { key: 'provincia' as const, label: 'Por provincia' }] : []),
  ];

  return (
    <div className="page-container">
      <PageHeader
        title="Documentos"
        description="Entrega lo que te pidieron, sigue lo que pediste tú y consulta los documentos de la empresa con su vigencia. Cualquier área puede pedirle un documento a otra persona."
        actions={<button className="auth-btn" onClick={() => setPidiendo(true)}><Plus size={16} /> Pedir documento</button>}
      />

      <PageTabs label="Documentos" value={pestana} onChange={(p) => irA(p)} tabs={tabs} />

      {creado && (
        <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <CheckCircle2 size={16} />
          <span style={{ flex: '1 1 260px' }}>
            Pediste <strong>{creado.nombre}</strong>
            {creado.paraNombre ? <> para <strong>{creado.paraNombre}</strong></> : null}.
            {creado.adjuntado ? ' Se adjuntó el documento vigente: queda por aprobar en «Pedidos».' : creado.enviada ? ' Ya se avisó a quien debe entregarlo.' : ' Sigue en borrador: se avisa cuando lo envíes con el botón «Enviar» de la lista.'}
          </span>
          <button type="button" className="btn-icon-toolbar" title="Cerrar aviso" aria-label="Cerrar aviso" onClick={() => setCreado(null)}><X size={14} /></button>
        </div>
      )}
      {(pestana === 'entregar' || pestana === 'pedidos') && <ErrorBanner mensaje={error} />}

      {pestana === 'entregar' && (
        <PorEntregarTabla filas={porEntregar} loading={cargandoE} onRecargar={() => cargarEntregar(true)} />
      )}

      {pestana === 'pedidos' && (
        <>
          <div className="filter-bar" style={{ marginBottom: 8 }}>
            <div className="filter-bar-fields" style={{ gap: 8 }}>
              <button type="button" className={!soloPorAprobar && !soloDelMes ? 'btn-secondary active' : 'btn-secondary'} aria-pressed={!soloPorAprobar && !soloDelMes} onClick={() => irA('pedidos')}>
                Todos ({todosPedidos.length})
              </button>
              <button type="button" className={soloPorAprobar ? 'btn-secondary active' : 'btn-secondary'} aria-pressed={soloPorAprobar} onClick={() => irA('pedidos', { filtro: 'por-aprobar' })}>
                Por aprobar ({porAprobar.length})
              </button>
              <button type="button" className={soloDelMes ? 'btn-secondary active' : 'btn-secondary'} aria-pressed={soloDelMes} onClick={() => irA('pedidos', { filtro: 'del-mes' })} title="Los documentos mensuales que se piden a cada entidad">
                Del mes ({delMes.length})
              </button>
            </div>
          </div>
          <PedidosTabla
            filas={filasPedidos}
            loading={cargandoP || cargandoCP}
            onRecargar={() => { cargarPedidos(true); cargarCP(true); }}
            conPidio={esCP}
            conIA={esCP}
            claveTabla="doc-pedidos"
            vacio={soloPorAprobar ? 'No hay documentos por aprobar.' : soloDelMes ? 'No hay documentos del mes en curso.' : 'Todavía no hay pedidos. Pulsa «Pedir documento» para pedirle uno a otra persona.'}
            onAbrirPedido={esCP ? (f) => navigate(f.entidadId === null ? `/contratacion-publica/mis-documentos?solicitud=${f.solicitudId}` : `/contratacion-publica/entidades/${f.entidadId}?solicitud=${f.solicitudId}`) : undefined}
          />
        </>
      )}

      {pestana === 'documentos' && <DocumentosTab puedeEscribir={puedeEscribirDocumentos} onRenovar={setRenovando} resaltarId={resaltarId} />}
      {pestana === 'provincia' && <PorProvinciaTab puedeEscribir={puedeEscribirDocumentos} />}

      {(pidiendo || renovando) && (
        <PedirDocumentoModal
          puedeElegirDestino={esCP}
          renovar={renovando}
          onCancel={() => { setPidiendo(false); setRenovando(null); }}
          onCreado={(r) => { setPidiendo(false); setRenovando(null); setCreado(r); cargarPedidos(true); cargarCP(true); irA('pedidos'); }}
        />
      )}
    </div>
  );
}
