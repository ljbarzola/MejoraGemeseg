import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { usePerm } from '../../contexts/PermissionsContext';
import SolicitudSinRegistrarModal from '../../components/contratacion-publica/SolicitudSinRegistrarModal';
import DocumentosPage from '../documentos/DocumentosPage';

/**
 * Ruta vieja de «Por entregar» de Contratación Pública (/contratacion-publica/mis-documentos). Desde la maqueta v4
 * (2026-12-18) todo lo pedido se sigue en Documentos → «Por aprobar» (con las mismas cifras, columnas y acciones), así que
 * esta ruta solo redirige. Se conserva por los avisos ya enviados: `?solicitud=ID` todavía abre el pedido de un proceso
 * o general (encima de Documentos) y, al cerrarlo, se queda en «Por aprobar».
 */
export default function MisDocumentosPage() {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const [searchParams] = useSearchParams();
  const solicitud = Number(searchParams.get('solicitud')) || null;

  if (!canWrite('CONTRATACION_PUBLICA')) return <Navigate to="/documentos" replace />;
  if (!solicitud) return <Navigate to="/documentos?pestana=por-aprobar" replace />;

  return (
    <>
      <DocumentosPage />
      <SolicitudSinRegistrarModal
        solicitudId={solicitud}
        onClose={() => navigate('/documentos?pestana=por-aprobar', { replace: true })}
        onCambio={() => undefined}
      />
    </>
  );
}
