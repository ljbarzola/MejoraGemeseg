import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, HelpCircle } from 'lucide-react';
import PageTabs from '../../components/common/PageTabs';
import DocumentosTab from '../../components/personal/dashboard/DocumentosTab';
import RepartoTab from '../../components/personal/dashboard/RepartoTab';
import ResumenMesTab from '../../components/personal/dashboard/ResumenMesTab';
import FiltrosReportes, { type FiltrosPerfil } from '../../components/personal/dashboard/FiltrosReportes';
import ListaPersonasModal from '../../components/personal/dashboard/ListaPersonasModal';
import MovimientosTab from '../../components/personal/dashboard/MovimientosTab';
import PerfilTab from '../../components/personal/dashboard/PerfilTab';
import { exportarDashboardRrhh } from '../../components/personal/dashboard/exportarDashboardRrhh';
import { exportarPerfilRrhh } from '../../components/personal/dashboard/exportarPerfilRrhh';
import type { ListaAbierta } from '../../components/personal/dashboard/perfil';
import SelectorMes from '../../components/custodias/listas/SelectorMes';
import { mesActual, mesLegible, mesValido } from '../../components/personal/dashboard/util';
import RrhhHelpModal from '../../components/personal/RrhhHelpModal';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import { Cargando } from '../../components/ventas/dashboard/DashboardBits';
import CifraGerencia from '../../components/evolucion/CifraGerencia';
import { usePerm } from '../../contexts/PermissionsContext';
import { useToast } from '../../contexts/ToastContext';
import AvisoDatosPendientes from '../../components/datos-pendientes/AvisoDatosPendientes';
import { getDashboardRrhh, getPerfilRrhh, type DashboardRrhh, type EstadoPerfil, type PerfilRrhh } from '../../services/padron.service';

// Dashboard de RRHH (2026-12-09): reemplaza al informe mensual de personal. Cuatro pestañas (la elegida queda en la
// URL, ?tab=) y, en las del mes, el mes en ?mes=AAAA-MM. Las cuentas las hace el servidor (GET /personal/padron/dashboard);
// aquí solo se pinta. Es solo lectura: lo ve cualquier persona con acceso a Recursos Humanos.

// «Atención» se eliminó el 2026-12-10 a pedido de Leidy: lo único que se conservó (documentos vencidos o por vencer)
// está ahora en «Documentación digital». Un enlace viejo con ?tab=atencion cae en «Resumen del mes».
// 2026-12-15 (Fase 2): se suman «Perfil del personal» (sexo, edad, antigüedad, estado civil, provincia, cargo, entidad, puesto,
// entrenamiento) y «Altas y salidas» (mes a mes del año con el motivo de cada salida). Comparten los filtros de estado, entidad y provincia.
type Pestana = 'mes' | 'perfil' | 'movimientos' | 'reparto' | 'documentos';
const PESTANAS: { key: Pestana; label: string; title: string }[] = [
  { key: 'mes', label: 'Resumen del mes', title: 'Ingresos, salidas y rotación del mes elegido' },
  { key: 'perfil', label: 'Perfil del personal', title: 'Cuántas personas hay por sexo, edad, antigüedad, estado civil, provincia, cargo, entidad y entrenamiento' },
  { key: 'movimientos', label: 'Altas y salidas', title: 'Altas y salidas mes a mes del año, con el motivo de cada salida' },
  { key: 'reparto', label: 'Reparto', title: 'Cobertura de los puestos de servicio y cómo se reparte el personal' },
  { key: 'documentos', label: 'Documentación digital', title: 'Carpetas en Drive, documentos que faltan y documentos vencidos o por vencer' },
];

export default function PersonalDashboard() {
  const { showToast } = useToast();
  const { canView } = usePerm();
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

  // Reportes de perfil y de altas y salidas: filtros en la URL (?estado=&entidad=&provincia=&anio=).
  const esReporte = pestana === 'perfil' || pestana === 'movimientos';
  const estadoPedido = params.get('estado');
  const filtros: FiltrosPerfil = {
    estado: estadoPedido === 'inactivos' || estadoPedido === 'todos' ? (estadoPedido as EstadoPerfil) : 'activos',
    entidad: params.get('entidad') ?? '',
    provincia: params.get('provincia') ?? '',
    anio: /^\d{4}$/.test(params.get('anio') ?? '') ? Number(params.get('anio')) : null,
  };
  const cambiarFiltros = (c: Partial<FiltrosPerfil>) => setParams((prev) => {
    const n = new URLSearchParams(prev);
    const nuevo = { ...filtros, ...c };
    if (nuevo.estado === 'activos') n.delete('estado'); else n.set('estado', nuevo.estado);
    if (nuevo.entidad) n.set('entidad', nuevo.entidad); else n.delete('entidad');
    if (nuevo.provincia) n.set('provincia', nuevo.provincia); else n.delete('provincia');
    if (nuevo.anio) n.set('anio', String(nuevo.anio)); else n.delete('anio');
    return n;
  }, { replace: true });
  const [perfil, setPerfil] = useState<PerfilRrhh | null>(null);
  const [errorPerfil, setErrorPerfil] = useState(false);
  const [cargandoPerfil, setCargandoPerfil] = useState(false);
  const [lista, setLista] = useState<ListaAbierta | null>(null);
  const pedido = useRef(0);
  const cargarPerfil = useCallback(async () => {
    const n = ++pedido.current;
    setErrorPerfil(false);
    setCargandoPerfil(true);
    try {
      const r = await getPerfilRrhh({ estado: filtros.estado, entidad: filtros.entidad, provincia: filtros.provincia, anio: filtros.anio ?? undefined });
      if (n === pedido.current) setPerfil(r);
    } catch {
      if (n === pedido.current) setErrorPerfil(true);
    } finally {
      if (n === pedido.current) setCargandoPerfil(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtros.estado, filtros.entidad, filtros.provincia, filtros.anio]);
  useEffect(() => { if (esReporte) void cargarPerfil(); }, [esReporte, cargarPerfil]);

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
    if (exportando) return;
    if (esReporte ? !perfil : !data) return;
    setExportando(true);
    try {
      if (esReporte && perfil) {
        await exportarPerfilRrhh(perfil);
        showToast(`Se descargó Reportes-RRHH-${perfil.hoy}.xlsx`, 'success');
      } else if (data) {
        await exportarDashboardRrhh(data);
        showToast(`Se descargó Dashboard-RRHH-${data.mes}.xlsx`, 'success');
      }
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
        description="Cómo se mueve el personal (ingresos, salidas y rotación), quiénes son (sexo, edad, antigüedad), cómo se reparte, qué documentos digitales hay y cuáles vencen."
        actions={
          <>
            <button type="button" className="btn-icon-toolbar" onClick={() => setShowHelp(true)} title="Cómo funciona Recursos Humanos" aria-label="Ayuda">
              <HelpCircle size={18} />
            </button>
            <button
                type="button" className="btn-secondary" onClick={() => void exportar()} disabled={(esReporte ? !perfil : !data) || exportando}
                title={esReporte
                  ? (perfil ? 'Descarga estos reportes (cifras, lista de personas y altas y salidas) en un archivo de Excel' : 'Disponible cuando carguen los datos')
                  : (data ? `Descarga el dashboard de ${mesLegible(data.mes)} en un archivo de Excel` : 'Disponible cuando carguen los datos')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Download size={16} /> {exportando ? 'Generando…' : 'Exportar a Excel'}
              </button>
          </>
        }
      />

      {showHelp && <RrhhHelpModal onClose={() => setShowHelp(false)} />}

      <AvisoDatosPendientes area="RRHH" />

      <PageTabs label="Vistas del Dashboard de Personal" value={pestana} onChange={cambiarPestana} tabs={PESTANAS} />

      {esReporte && (
        <FiltrosReportes
          perfil={perfil} valor={filtros} onChange={cambiarFiltros} conEstado={pestana === 'perfil'} conAnio={pestana === 'movimientos'}
          nota={pestana === 'perfil'
            ? 'Cifras de hoy. Cada número abre la lista de personas.'
            : 'Cuenta los periodos laborales: un reingreso es una alta nueva. Filtra por la entidad y provincia actuales.'}
        />
      )}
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
          La documentación muestra cómo está hoy según la última lectura de Drive y los vencimientos de Cumplimiento; no cambia con el mes. Aquí se cuenta solo el personal en servicio; el listado de Guardias cuenta también a quienes ya salieron, por eso las cifras de carpetas pueden diferir.
        </p>
      )}

      {esReporte ? (
        !perfil ? (
          <Cargando error={errorPerfil} onReintentar={() => void cargarPerfil()} />
        ) : (
          <div style={{ opacity: cargandoPerfil ? 0.55 : 1, transition: 'opacity 0.2s' }}>
            {errorPerfil && (
              <div className="admin-section" role="alert" style={{ marginBottom: 16 }}>
                <p style={{ margin: 0, color: '#718096' }}>No se pudieron actualizar los reportes con estos filtros.</p>
                <button type="button" className="btn-secondary" onClick={() => void cargarPerfil()} style={{ marginTop: 10, padding: '8px 16px', fontSize: '0.9rem' }}>Reintentar</button>
              </div>
            )}
            {pestana === 'perfil'
              ? <PerfilTab perfil={perfil} estado={perfil.filtros.estado} onAbrir={setLista} />
              : <MovimientosTab perfil={perfil} onAbrir={setLista} />}
          </div>
        )
      ) : !data || data.mes !== mes ? (
        <Cargando error={error} onReintentar={() => void cargar()} />
      ) : pestana === 'mes' ? (
        <>
          {canView('GERENCIA') && (
            <div className="dash-grid" style={{ marginBottom: 16 }}>
              <CifraGerencia modulo="rrhh" clave="activos" serie="activos" />
            </div>
          )}
          <ResumenMesTab data={data} onCambio={() => void cargar()} />
        </>
      ) : pestana === 'reparto' ? (
        <RepartoTab data={data} />
      ) : (
        <DocumentosTab data={data} />
      )}
      {lista && <ListaPersonasModal lista={lista} onClose={() => setLista(null)} onCambio={() => void cargarPerfil()} />}
    </div>
  );
}
