import './contabilidad-ux.css';
import { useSearchParams } from 'react-router-dom';
import { BellRing, Building2, Mail, Percent, Tag } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import EmpresasEmisorasPanel from '../../components/contabilidad/EmpresasEmisorasPanel';
import CodigosRetencionPanel from '../../components/contabilidad/CodigosRetencionPanel';
import RecordatoriosConfigPanel from '../../components/contabilidad/RecordatoriosConfigPanel';
import CorreoEnvioPanel from '../../components/personal/CorreoEnvioPanel';
import TarifasPage from './TarifasPage';
import CustodiaTarifasSection from '../../components/ventas/CustodiaTarifasSection';
import { usePermissions } from '../../hooks/usePermissions';

type Pestana = 'empresas' | 'tarifas' | 'retenciones' | 'recordatorios' | 'correo';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'empresas', label: 'Empresas', icon: Building2, title: 'Las empresas que emiten documentos: RUC, numeración, certificado para el SRI y logo' },
  { key: 'tarifas', label: 'Tarifas de custodia', icon: Tag, title: 'Pago por viaje a chofer y custodios, y costos del cotizador' },
  { key: 'retenciones', label: 'Retenciones', icon: Percent, title: 'Códigos de las retenciones que se emiten a proveedores y su próximo número por empresa' },
  { key: 'recordatorios', label: 'Recordatorios', icon: BellRing, title: 'Aviso al cliente cuando una factura está por vencer o vencida' },
  { key: 'correo', label: 'Correo', icon: Mail, title: 'Desde qué dirección salen las facturas y los recordatorios' },
];

/**
 * Configuración de Contabilidad: las empresas emisoras (cada una con su RUC, numeración y certificado), las tarifas de los viajes,
 * los códigos de retención, los recordatorios de cobro y el correo. Los enlaces antiguos `?pestana=sri` y `?pestana=numeracion`
 * (datos del emisor y numeración) ahora viven en «Empresas».
 */
export default function ContabilidadConfiguracionPage() {
  const [params, setParams] = useSearchParams();
  const p = params.get('pestana');
  const { canWrite, tieneModulo } = usePermissions();
  // Las tarifas son lo que se paga por viaje de custodia: solo con Custodias (2026-12-18). Para Gemeseg no cambia nada.
  const conCustodias = tieneModulo('CUSTODIAS');
  const pestanasVisibles = PESTANAS.filter((t) => t.key !== 'tarifas' || conCustodias);

  // `custodia-movil` era una pestaña aparte; ahora todo está en «Tarifas de custodia».
  const pedida = p === 'custodia-movil' ? 'tarifas' : p;
  const pestana: Pestana = pedida === 'tarifas' && conCustodias ? 'tarifas' : p === 'retenciones' || p === 'recordatorios' || p === 'correo' ? p : 'empresas';
  const irA = (k: Pestana) => setParams({ pestana: k }, { replace: true });

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Configuración"
        description={conCustodias ? 'Las empresas que emiten (con su RUC, numeración y certificado), cuánto se paga por cada viaje, los recordatorios de cobro y desde qué correo se envían.' : 'Las empresas que emiten (con su RUC, numeración y certificado), los recordatorios de cobro y desde qué correo se envían.'}
      />
      <PageTabs tabs={pestanasVisibles} value={pestana} onChange={irA} label="Secciones de Configuración" compacto style={{ display: 'flex', flexWrap: 'nowrap', width: 'fit-content' }} />
      {pestana === 'empresas' && <EmpresasEmisorasPanel />}
      {pestana === 'tarifas' && (
        <>
          <TarifasPage embebida />
          <CustodiaTarifasSection origen="contabilidad" puedeEditar={canWrite('CONTABILIDAD')} />
        </>
      )}
      {pestana === 'retenciones' && <CodigosRetencionPanel puedeEscribir={canWrite('CONTABILIDAD')} />}
      {pestana === 'recordatorios' && <RecordatoriosConfigPanel puedeEscribir={canWrite('CONTABILIDAD')} />}
      {pestana === 'correo' && <div style={{ marginTop: 16 }}><CorreoEnvioPanel modulo="CONTABILIDAD" /></div>}
    </div>
  );
}
