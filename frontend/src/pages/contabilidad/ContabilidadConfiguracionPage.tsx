import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BellRing, FileCheck2, Hash, Mail, Percent, Tag } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import ConfigFacturacionModal from '../../components/contabilidad/ConfigFacturacionModal';
import SriConfigPanel from '../../components/contabilidad/SriConfigPanel';
import CodigosRetencionPanel from '../../components/contabilidad/CodigosRetencionPanel';
import RecordatoriosConfigPanel from '../../components/contabilidad/RecordatoriosConfigPanel';
import CorreoEnvioPanel from '../../components/personal/CorreoEnvioPanel';
import TarifasPage from './TarifasPage';
import { getFacturacionConfig, type FacturacionConfig } from '../../services/contabilidad.service';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { mensajeDe } from '../../utils/facturacion';

type Pestana = 'tarifas' | 'numeracion' | 'sri' | 'retenciones' | 'recordatorios' | 'correo';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'tarifas', label: 'Tarifas', icon: Tag, title: 'Lo que se paga a chofer y custodios por cada viaje' },
  { key: 'numeracion', label: 'Numeración', icon: Hash, title: 'Cómo se numeran las facturas al emitirlas' },
  { key: 'sri', label: 'Factura electrónica', icon: FileCheck2, title: 'Datos del emisor y certificado para el SRI (ambiente de pruebas)' },
  { key: 'retenciones', label: 'Retenciones', icon: Percent, title: 'Numeración y códigos de las retenciones que se emiten a proveedores' },
  { key: 'recordatorios', label: 'Recordatorios', icon: BellRing, title: 'Aviso al cliente cuando una factura está por vencer o vencida' },
  { key: 'correo', label: 'Correo', icon: Mail, title: 'Desde qué dirección salen las facturas y los recordatorios' },
];

/** Configuración de Contabilidad: las reglas que usan las demás pantallas (tarifas de los viajes y numeración de las facturas). */
export default function ContabilidadConfiguracionPage() {
  const [params, setParams] = useSearchParams();
  const p = params.get('pestana');
  const pestana: Pestana = p === 'numeracion' || p === 'sri' || p === 'retenciones' || p === 'recordatorios' || p === 'correo' ? p : 'tarifas';
  const { canWrite } = usePermissions();
  const irA = (p: Pestana) => setParams({ pestana: p }, { replace: true });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Contabilidad"
        title="Configuración"
        description="Las reglas que usa Contabilidad: cuánto se paga por cada viaje, cómo se numeran las facturas, los recordatorios de cobro y desde qué correo se envían."
      />
      <div className="tabs-una-linea"><PageTabs tabs={PESTANAS} value={pestana} onChange={irA} label="Secciones de Configuración" /></div>
      {pestana === 'tarifas' ? <TarifasPage embebida /> : pestana === 'sri' ? <SriConfigPanel /> : pestana === 'retenciones' ? <CodigosRetencionPanel puedeEscribir={canWrite('CONTABILIDAD')} /> : pestana === 'recordatorios' ? <RecordatoriosConfigPanel puedeEscribir={canWrite('CONTABILIDAD')} /> : pestana === 'correo' ? <div style={{ marginTop: 16 }}><CorreoEnvioPanel modulo="CONTABILIDAD" /></div> : <NumeracionFacturas />}
    </div>
  );
}

function NumeracionFacturas() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const [config, setConfig] = useState<FacturacionConfig | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState(false);

  const cargar = useCallback(() => {
    getFacturacionConfig()
      .then((c) => { setConfig(c); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar la numeración. Inténtalo de nuevo.')));
  }, []);
  useEffect(cargar, [cargar]);

  const siguiente = config ? `${config.establecimiento}-${config.puntoEmision}-${String(config.siguienteSecuencial).padStart(9, '0')}` : '';

  return (
    <div style={{ marginTop: 16 }}>
      <ErrorBanner mensaje={error} />
      <div className="admin-section" style={{ padding: 20 }}>
        <p style={{ margin: '0 0 16px', color: '#718096', fontSize: 14, maxWidth: 680 }}>
          Cada factura emitida recibe un número con el formato del SRI: <strong>establecimiento – punto de emisión – secuencial</strong>.
          Los borradores no tienen número hasta que se emiten.
        </p>
        {!config ? (
          <div className="loading-state">Cargando numeración...</div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 16 }}>
              <Dato titulo="Próxima factura" valor={siguiente} mono />
              <Dato titulo="Establecimiento / punto" valor={`${config.establecimiento} / ${config.puntoEmision}`} mono />
              <Dato titulo="Días de crédito" valor={config.diasCredito === 0 ? 'Vence el mismo día' : `${config.diasCredito} días`} />
            </div>
            {puedeEscribir && (
              <button className="btn-secondary" onClick={() => setEditando(true)}>Editar numeración</button>
            )}
          </>
        )}
      </div>
      {editando && (
        <ConfigFacturacionModal
          onClose={() => setEditando(false)}
          onGuardado={() => { setEditando(false); showToast('Numeración guardada', 'success'); cargar(); }}
        />
      )}
    </div>
  );
}

function Dato({ titulo, valor, mono }: { titulo: string; valor: string; mono?: boolean }) {
  return (
    <div style={{ padding: 16, border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff' }}>
      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#718096', textTransform: 'uppercase' }}>{titulo}</div>
      <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#100F31', marginTop: 4, fontFamily: mono ? 'monospace' : undefined }}>{valor}</div>
    </div>
  );
}
