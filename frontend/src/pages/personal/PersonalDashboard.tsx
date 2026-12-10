import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, HelpCircle } from 'lucide-react';
import PageTabs from '../../components/common/PageTabs';
import DocumentosTab from '../../components/personal/dashboard/DocumentosTab';
import RepartoTab from '../../components/personal/dashboard/RepartoTab';
import ResumenMesTab from '../../components/personal/dashboard/ResumenMesTab';
import { exportarDashboardRrhh } from '../../components/personal/dashboard/exportarDashboardRrhh';
import SelectorMes from '../../components/custodias/listas/SelectorMes';
import { mesActual, mesLegible, mesValido } from '../../components/personal/dashboard/util';
import RrhhHelpModal from '../../components/personal/RrhhHelpModal';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import { Cargando } from '../../components/ventas/dashboard/DashboardBits';
import { useToast } from '../../contexts/ToastContext';
import { getDashboardRrhh, type DashboardRrhh } from '../../services/padron.service';

// Dashboard de RRHH (2026-12-09): reemplaza al informe mensual de personal. Cuatro pestañas (la elegida queda en la
// URL, ?tab=) y, en las del mes, el mes en ?mes=AAAA-MM. Las cuentas las hace el servidor (GET /personal/padron/dashboard);
// aquí solo se pinta. Es solo lectura: lo ve cualquier persona con acceso a Recursos Humanos.

// «Atención» se eliminó el 2026-12-10 a pedido de Leidy: lo único que se conservó (documentos vencidos o por vencer)
// está ahora en «Documentación digital». Un enlace viejo con ?tab=atencion cae en «Resumen del mes».
type Pestana = 'mes' | 'reparto' | 'documentos';
const PESTANAS: { key: Pestana; label: string; title: string }[] = [
  { key: 'mes', label: 'Resumen del mes', title: 'Ingresos, salidas y rotación del mes elegido' },
  { key: 'reparto', label: 'Reparto', title: 'Cobertura de los puestos de servicio y cómo se reparte el personal' },
  { key: 'documentos', label: 'Documentación digital', title: 'Carpetas en Drive, documentos que faltan y documentos vencidos o por vencer' },
];

export default function PersonalDashboard() {
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const pedida = params.get('tab');
  const pestana: Pestana = PESTANAS.some((p) => p.key === pedida) ? (pedida as Pestana) : 'mes';
  const maximo = mesActual();
  const mesPedido = params.get('mes');
  const mes = mesValido(mesPedido) ? mesPedido : maximo;

  const cambiarPestana = (p: Pestana) => setParams((prev) => { const n = new URLSearchParams(prev); n.set('tab', p); return n; }, { replace: true });
  const cambiarMes = (m: string) => {
    if (!mesValido(m)) return; // el cuadro vacío no cambia nada: se queda el mes anterior
    setParams((prev) => { const n = new URLSearchParams(prev); n.set('mes', m); return n; }, { replace: true });
  };

  const [data, setData] = useState<DashboardRrhh | null>(null);
  const [error, setError] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [exportando, setExportando] = useState(false);

  const cargar = useCallback(async () => {
    setError(false);
    try {
      setData(await getDashboardRrhh(mes));
    } catch {
      setError(true);
    }
  }, [mes]);
  // Se vuelve a pedir al cambiar de mes.
  useEffect(() => {
    setData((d) => (d && d.mes === mes ? d : null));
    void cargar();
  }, [cargar, mes]);

  const exportar = async () => {
    if (!data || exportando) return;
    setExportando(true);
    try {
      await exportarDashboardRrhh(data);
      showToast(`Se descargó Dashboard-RRHH-${data.mes}.xlsx`, 'success');
    } catch {
      showToast('No se pudo generar el Excel. Inténtalo de nuevo.', 'error');
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Dashboard de Personal"
        description="Cómo se mueve el personal cada mes (ingresos, salidas y rotación), cómo se reparte, qué documentos digitales hay y cuáles vencen."
        actions={
          <>
            <button type="button" className="btn-icon-toolbar" onClick={() => setShowHelp(true)} title="Cómo funciona Recursos Humanos" aria-label="Ayuda">
              <HelpCircle size={18} />
            </button>
            <button
                type="button" className="btn-secondary" onClick={() => void exportar()} disabled={!data || exportando}
                title={data ? `Descarga el dashboard de ${mesLegible(data.mes)} en un archivo de Excel` : 'Disponible cuando carguen los datos'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Download size={16} /> {exportando ? 'Generando…' : 'Exportar a Excel'}
              </button>
          </>
        }
      />

      {showHelp && <RrhhHelpModal onClose={() => setShowHelp(false)} />}

      <PageTabs label="Vistas del Dashboard de Personal" value={pestana} onChange={cambiarPestana} tabs={PESTANAS} />

      {(pestana === 'mes' || pestana === 'reparto') && (
        <div className="dash-barra">
          <SelectorMes mes={mes} onChange={cambiarMes} />
          <p className="dash-barra-nota">
            {pestana === 'mes'
              ? 'Ingresos, salidas y rotación se calculan sobre el mes elegido.'
              : 'El reparto en puestos es el de hoy; el personal por cargo y área es el del cierre del mes elegido.'}
          </p>
        </div>
      )}
      {pestana === 'documentos' && (
        <p style={{ margin: '0 0 16px', fontSize: '0.82rem', color: '#718096' }}>
          La documentación muestra cómo está hoy según la última lectura de Drive y los vencimientos de Cumplimiento; no cambia con el mes.
        </p>
      )}

      {!data || data.mes !== mes ? (
        <Cargando error={error} onReintentar={() => void cargar()} />
      ) : pestana === 'mes' ? (
        <ResumenMesTab data={data} onCambio={() => void cargar()} />
      ) : pestana === 'reparto' ? (
        <RepartoTab data={data} />
      ) : (
        <DocumentosTab data={data} />
      )}
    </div>
  );
}
