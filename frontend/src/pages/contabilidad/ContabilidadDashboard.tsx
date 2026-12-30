import './contabilidad-ux.css';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, Landmark, Receipt, Truck } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import FiltroFecha from '../../components/common/FiltroFecha';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import { SEGMENTO_VACIO, SelectFiltro, type OpcionesSegmento, type Segmento } from '../../components/contabilidad/dashboardComun';
import { getCamposClientesContab } from '../../services/contabilidad.service';
import ResumenGeneral from '../../components/contabilidad/ResumenGeneral';
import ResumenFacturacion, { type FiltrosLista } from '../../components/contabilidad/ResumenFacturacion';
import ResumenCustodias from '../../components/contabilidad/ResumenCustodias';
import ReportesPage from './ReportesPage';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import CifraGerencia from '../../components/evolucion/CifraGerencia';
import { usePerm } from '../../contexts/PermissionsContext';
import ContabilidadComoFunciona from '../../components/contabilidad/ContabilidadComoFunciona';
import { formatoDia } from '../../components/ventas/dashboard/DashboardBits';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';

type Pestana = 'resumen' | 'facturacion' | 'custodias' | 'reportes';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'resumen', label: 'Resumen', icon: Landmark, title: 'Todo Contabilidad en un vistazo' },
  { key: 'facturacion', label: 'Facturación', icon: Receipt, title: 'Lo que se factura a los clientes y cuánto han pagado' },
  { key: 'custodias', label: 'Pagos de custodia', icon: Truck, title: 'Lo que se paga a chofer y custodios por los viajes' },
  { key: 'reportes', label: 'Reportes', icon: FileText, title: 'Ventas, cartera, estado de cuenta, notas de crédito, retenciones y anexo para el SRI, con Excel' },
];

// Mismo periodo que el Dashboard comercial (components/common/FiltroFecha + utils/rangoFechas.ts): un solo periodo para las tres pestañas.
const PERIODO_INICIAL: FiltroFechaValor = { atajo: 'mes', ...rangoDeAtajo('mes') };

/** Dashboard de Contabilidad: resumen general y el detalle de facturación y de pagos de custodia, con un solo periodo. */
export default function ContabilidadDashboard() {
  const navigate = useNavigate();
  const { canView, tieneModulo } = usePerm();
  // «Pagos de custodia» solo existe en una empresa con Custodias (2026-12-18); para Gemeseg no cambia nada.
  const conCustodias = tieneModulo('CUSTODIAS');
  const pestanasVisibles = PESTANAS.filter((t) => t.key !== 'custodias' || conCustodias);
  const [params, setParams] = useSearchParams();
  const p = params.get('pestana');
  const pestana: Pestana = p === 'facturacion' || (p === 'custodias' && conCustodias) || p === 'reportes' ? p : 'resumen';
  const irA = (t: Pestana) => setParams(t === 'resumen' ? {} : { pestana: t }, { replace: true });

  // Público/privado y tipo de negocio: datos del cliente del Directorio (se corrigen en Contabilidad → Clientes). Valen para las tres pestañas.
  const [segmento, setSegmento] = useEstadoRecordado<Segmento>('segmento', SEGMENTO_VACIO);
  const [opciones, setOpciones] = useState<OpcionesSegmento>({ sector: [], tipoNegocio: [] });
  useEffect(() => {
    getCamposClientesContab()
      .then((fs) => setOpciones({
        sector: fs.find((f) => f.key === 'sector')?.options ?? [],
        tipoNegocio: fs.find((f) => f.key === 'tipo_negocio')?.options ?? [],
      }))
      .catch(() => undefined);
  }, []);

  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo', PERIODO_INICIAL);
  // Mientras se escribe un rango incompleto se sigue midiendo el último periodo completo.
  const [valido, setValido] = useEstadoRecordado('valido', { desde: PERIODO_INICIAL.desde, hasta: PERIODO_INICIAL.hasta });
  const cambiar = (v: FiltroFechaValor) => {
    setPeriodo(v);
    if (v.desde && v.hasta && v.desde <= v.hasta) setValido({ desde: v.desde, hasta: v.hasta });
  };

  const verFacturas = (filtros: FiltrosLista) => {
    const q = new URLSearchParams({ pestana: 'facturas', todas: '1' });
    if (filtros.cobro) q.set('cobro', filtros.cobro.join(','));
    if (filtros.estado) q.set('estado', filtros.estado.join(','));
    for (const k of ['cliente', 'origen', 'desde', 'hasta', 'atraso'] as const) if (filtros[k]) q.set(k, filtros[k]!);
    navigate(`/contabilidad/facturas?${q.toString()}`);
  };
  const porFacturar = () => navigate('/contabilidad/facturas?pestana=por-facturar');

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Dashboard"
        description={conCustodias ? 'Lo que se factura y se cobra a los clientes, y lo que se paga al personal de custodia.' : 'Lo que se factura y se cobra a los clientes.'}
        actions={<><ContabilidadComoFunciona pantalla="resumen" /><FiltroEmpresas /></>}
      />

      <PageTabs tabs={pestanasVisibles} value={pestana} onChange={irA} label="Secciones del dashboard" />

      {pestana !== 'reportes' && (
      <div className="dash-barra">
        <FiltroFecha propio
          label="Periodo" valor={periodo} onChange={cambiar} sinVacio etiquetaPersonalizado="Personalizado"
          atajos={['semana', 'quincena', 'mes', 'mes_pasado', '90', 'anio']}
          title="Un solo periodo para todas las pestañas. Lo que se debe y lo vencido son de hoy y no lo usan"
        />
        <SelectFiltro etiqueta="Público / Privado" valor={segmento.sector} onChange={(v) => setSegmento((s) => ({ ...s, sector: v }))}
          opciones={opciones.sector.map((o) => ({ valor: o.key, etiqueta: o.label }))} ayuda="Dato del cliente: se corrige en Contabilidad → Clientes" />
        <SelectFiltro etiqueta="Tipo de negocio" valor={segmento.tipoNegocio} onChange={(v) => setSegmento((s) => ({ ...s, tipoNegocio: v }))}
          opciones={opciones.tipoNegocio.map((o) => ({ valor: o.key, etiqueta: o.label }))} ayuda="Dato del cliente: se corrige en Contabilidad → Clientes" />
        <ClearFiltersButton onClear={() => setSegmento(SEGMENTO_VACIO)} disabled={!segmento.sector && !segmento.tipoNegocio} />
        <p className="dash-barra-rango" title="Periodo que están usando todas las pestañas">
          <strong>{formatoDia(valido.desde)} – {formatoDia(valido.hasta)}</strong>
        </p>
        <p className="dash-barra-nota">Los viajes se cuentan con la tarifa vigente el día en que se hicieron. Las facturas son internas: el SRI se sigue emitiendo por fuera de esta app.</p>
      </div>
      )}

      {pestana === 'resumen' && canView('GERENCIA') && (
        <div className="dash-grid" style={{ marginBottom: 16 }}>
          <CifraGerencia modulo="contabilidad" clave="facturado-cobrado" serie="facturado" />
          <CifraGerencia modulo="contabilidad" clave="cartera" serie="porCobrar" />
        </div>
      )}
      {pestana === 'resumen' && (
        <ResumenGeneral {...valido} segmento={segmento} opciones={opciones} onVerLista={verFacturas} onDetalle={irA} onGastos={() => navigate(`/contabilidad/gastos?desde=${valido.desde}&hasta=${valido.hasta}`)} />
      )}
      {pestana === 'facturacion' && <ResumenFacturacion {...valido} segmento={segmento} opciones={opciones} onVerLista={verFacturas} onPorFacturar={porFacturar} />}
      {pestana === 'custodias' && <ResumenCustodias {...valido} segmento={segmento} />}
      {pestana === 'reportes' && <ReportesPage />}
    </div>
  );
}
