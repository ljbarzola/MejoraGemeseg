import { useState, useEffect, Suspense, lazy } from 'react';
import MemoriaVista from './components/layout/MemoriaVista';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import LoginPage from './pages/auth/LoginPage';
import DashboardPage from './pages/dashboard/DashboardPage';
import ProjectsListPage from './pages/projects/ProjectsListPage';
import CreateProjectPage from './pages/projects/CreateProjectPage';
import ProjectDetailPage from './pages/projects/ProjectDetailPage';
import KanbanPage from './pages/tasks/KanbanPage';
import CreateTaskPage from './pages/tasks/CreateTaskPage';
import TaskDetailPage from './pages/tasks/TaskDetailPage';
import ProtectedRoute from './components/ProtectedRoute';
import { PantallaSinAcceso, PantallaNoExiste } from './components/common/PantallaSinAcceso';
import Sidebar from './components/layout/Sidebar';
import ChatFloatingButton from './components/chat/ChatFloatingButton';
import ChatDrawer from './components/chat/ChatDrawer';
import { EVENTO_CHAT_VENTAS } from './services/chat.service';
import ReportarProblemaButton from './components/common/ReportarProblemaButton';
import CambioContrasenaObligatorio from './components/security/CambioContrasenaObligatorio';
import NotificationsBell from './components/common/NotificationsBell';
import MonitoreoGlobal from './components/custodias/MonitoreoGlobal';
import GuardiaAlarmaGlobal from './components/operaciones/guardia/GuardiaAlarmaGlobal';
import { CompanyProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { usePerm } from './contexts/PermissionsContext';
import { PermissionsProvider } from './contexts/PermissionsContext';
import { SidebarProvider, useSidebar } from './contexts/SidebarContext';
import { usePermissions } from './hooks/usePermissions';
import { isAuthenticated, getUser } from './services/auth.service';
import { esDominioDeQuejas } from './services/publicComplaint.service';

const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage'));
const CompaniesPage = lazy(() => import('./pages/admin/CompaniesPage'));
const CompanySettingsPage = lazy(() => import('./pages/admin/CompanySettingsPage'));
const ToolsPage = lazy(() => import('./pages/tools/ToolsPage'));
const ProfilePage = lazy(() => import('./pages/profile/ProfilePage'));
const AgentsPage = lazy(() => import('./pages/admin/AgentsPage'));
const KnowledgeBasePage = lazy(() => import('./pages/sistemas/KnowledgeBasePage'));
const BitacoraDashboardPage = lazy(() => import('./pages/bitacora/BitacoraDashboardPage'));
const BitacoraActividadPage = lazy(() => import('./pages/bitacora/BitacoraActividadPage'));
const MiHojaPage = lazy(() => import('./pages/bitacora/MiHojaPage'));
const BitacoraConfiguracionPage = lazy(() => import('./pages/bitacora/BitacoraConfiguracionPage'));
const SuperAdminPermissions = lazy(() => import('./pages/admin/SuperAdminPermissions'));
const CompanyAdminPermissions = lazy(() => import('./pages/admin/CompanyAdminPermissions'));
const CacaoDashboard = lazy(() => import('./pages/cacao/CacaoDashboard'));
const CacaoHelpGuide = lazy(() => import('./pages/cacao/CacaoHelpGuide'));
const SuppliersPage = lazy(() => import('./pages/cacao/suppliers/SuppliersPage'));
const ClientsPage = lazy(() => import('./pages/cacao/clients/ClientsPage'));
const ReceptionsList = lazy(() => import('./pages/cacao/receptions/ReceptionsList'));
const ReceptionForm = lazy(() => import('./pages/cacao/receptions/ReceptionForm'));
const LotsList = lazy(() => import('./pages/cacao/lots/LotsList'));
const LotDetail = lazy(() => import('./pages/cacao/lots/LotDetail'));
const SettlementsList = lazy(() => import('./pages/cacao/settlements/SettlementsList'));
const SettlementForm = lazy(() => import('./pages/cacao/settlements/SettlementForm'));
const SettlementDetail = lazy(() => import('./pages/cacao/settlements/SettlementDetail'));
const PriceFixingsList = lazy(() => import('./pages/cacao/price-fixings/PriceFixingsList'));
const ShipmentsList = lazy(() => import('./pages/cacao/shipments/ShipmentsList'));
const ShipmentForm = lazy(() => import('./pages/cacao/shipments/ShipmentForm'));
const ShipmentDetail = lazy(() => import('./pages/cacao/shipments/ShipmentDetail'));
const PayablesList = lazy(() => import('./pages/cacao/payables/PayablesList'));
const ReceivablesList = lazy(() => import('./pages/cacao/receivables/ReceivablesList'));
const ConfiguracionCacaoPage = lazy(() => import('./pages/cacao/configuracion/ConfiguracionCacaoPage'));
const ReportesCacao = lazy(() => import('./pages/cacao/reportes/ReportesCacao'));
const AnticiposPage = lazy(() => import('./pages/cacao/anticipos/AnticiposPage'));
const CustodiasList = lazy(() => import('./pages/custodias/CustodiasList'));
const CustodiasMonitoreo = lazy(() => import('./pages/custodias/MonitoreoPage'));
const CustodiasResumen = lazy(() => import('./pages/custodias/CustodiasDashboard'));
const CustodiasConfiguracion = lazy(() => import('./pages/custodias/CustodiasConfiguracionPage'));
const CustodiasProcedimientos = lazy(() => import('./pages/custodias/ProcedimientosPage'));
const CustodiasClientes = lazy(() => import('./pages/custodias/ClientesCustodiasPage'));
const PagosPage = lazy(() => import('./pages/contabilidad/PagosPage'));
const ContabilidadDashboard = lazy(() => import('./pages/contabilidad/ContabilidadDashboard'));
const ContabilidadConfiguracionPage = lazy(() => import('./pages/contabilidad/ContabilidadConfiguracionPage'));
const FacturasPage = lazy(() => import('./pages/contabilidad/FacturasPage'));
const CobrosPage = lazy(() => import('./pages/contabilidad/CobrosPage'));
const ConciliacionPage = lazy(() => import('./pages/contabilidad/ConciliacionPage'));
const GastosPage = lazy(() => import('./pages/contabilidad/GastosPage'));
const ProveedoresPage = lazy(() => import('./pages/contabilidad/ProveedoresPage'));
const ClientesContabPage = lazy(() => import('./pages/contabilidad/ClientesPage'));
const CajaChicaPage = lazy(() => import('./pages/contabilidad/CajaChicaPage'));
const PlanCuentasPage = lazy(() => import('./pages/contabilidad/PlanCuentasPage'));
const CPEntidadesPublicasList = lazy(() => import('./pages/contratacion-publica/EntidadesPublicasList'));
const CPDashboard = lazy(() => import('./pages/contratacion-publica/DashboardCPPage'));
const CPEntidadDetail = lazy(() => import('./pages/contratacion-publica/entidades/EntidadDetail'));
const DocumentosPage = lazy(() => import('./pages/documentos/DocumentosPage'));
const CPMisDocumentos = lazy(() => import('./pages/contratacion-publica/MisDocumentosPage'));
const CPInventario = lazy(() => import('./pages/contratacion-publica/InventarioCPPage'));
const OpContratosList = lazy(() => import('./pages/operaciones/contratos/ContratosList'));
const OpContratoDetail = lazy(() => import('./pages/operaciones/contratos/ContratoDetail'));
const OpHorarioMensualList = lazy(() => import('./pages/operaciones/horarios/HorarioMensualList'));
const OpHorarioMensualEditor = lazy(() => import('./pages/operaciones/horarios/HorarioMensualEditor'));
const OpResumen = lazy(() => import('./pages/operaciones/OperacionesResumenPage'));
const OpInventario = lazy(() => import('./pages/operaciones/inventario/InventarioPage'));
const OpConfiguracion = lazy(() => import('./pages/operaciones/config/ConfiguracionOperacionesPage'));
const OpSupervision = lazy(() => import('./pages/operaciones/supervision/SupervisionPage'));
const OpCronogramaEditor = lazy(() => import('./pages/operaciones/supervision/CronogramaEditor'));
// App del guardia (2026-12-07): PWA del celular del guardia, fuera del menú y sin la sesión de la app. La Puntualidad pasó a
// ser una pestaña de Operaciones › Resumen; «Llegué al puesto» salió de la oficina (ahora se marca en /guardia).
const GuardiaPage = lazy(() => import('./pages/guardia/GuardiaPage'));
const CPInformesList = lazy(() => import('./pages/contratacion-publica/informes/InformesList'));
const CPInformeForm = lazy(() => import('./pages/contratacion-publica/informes/InformeForm'));
const CPConfiguracion = lazy(() => import('./pages/contratacion-publica/config/ConfiguracionPage'));
const CPTextosInstitucionalesConfig = lazy(() => import('./pages/contratacion-publica/config/TextosInstitucionalesConfig'));
const OpBitacoras = lazy(() => import('./pages/operaciones/bitacoras/BitacorasPage'));
const OpBitacoraDetalle = lazy(() => import('./pages/operaciones/bitacoras/BitacoraDetallePage'));

// Contratación Pública: desde 2026-10-01 solo está visible "Entidades"
// (con el seguimiento de entregas de documentos). Informes y Textos Institucionales siguen
// en el código pero están ocultos, y sus rutas redirigen a Entidades. Para
// reactivarlos: poner esta bandera en true y devolver los ítems en Sidebar.tsx
// (contratacionPublicaItems). Ver "Submódulos ocultos" en .agents/modules/contratacion-publica.md.
// Contratos, Horarios y Bitácoras salieron de aquí al módulo Operaciones (2026-11-05).
const CP_MOSTRAR_SUBMODULOS_OCULTOS = false;

// Redirección que conserva el id y la búsqueda de la ruta vieja (p. ej. /contratacion-publica/
// bitacoras/12?x=1 -> /operaciones/bitacoras/12?x=1), para que los enlaces guardados en avisos,
// correos y marcadores sigan funcionando después de mover un módulo.
function RedirigirConParametros({ a }: { a: string }) {
  const params = useParams();
  const { search } = useLocation();
  const destino = Object.entries(params).reduce((ruta, [clave, valor]) => ruta.replace(`:${clave}`, String(valor ?? '')), a);
  // Si el destino ya trae parámetros, los de la URL guardada se suman a los suyos.
  return <Navigate to={`${destino}${destino.includes('?') ? search.replace('?', '&') : search}`} replace />;
}
const ConfiguracionRrhh = lazy(() => import('./pages/personal/ConfiguracionRrhhPage'));
const PersonalDashboard = lazy(() => import('./pages/personal/PersonalDashboard'));
const ReclutamientoPage = lazy(() => import('./pages/personal/ReclutamientoPage'));
const GuardiasList = lazy(() => import('./pages/personal/GuardiasList'));
// Listado propio de guardias de Operaciones y Custodias (2026-12-08), separado del padrón de RRHH.
const ListadoGuardiasOperaciones = lazy(() => import('./pages/operaciones/guardias/ListadoGuardiasOperaciones'));
const AdministrativeStaff = lazy(() => import('./pages/personal/AdministrativeStaff'));
const ContractsList = lazy(() => import('./pages/personal/contracts/ContractsList'));
const ContractTemplateConfig = lazy(() => import('./pages/personal/contracts/ContractTemplateConfig'));
const GenerarDocumento = lazy(() => import('./pages/personal/contracts/GenerarDocumento'));
const EntidadesList = lazy(() => import('./pages/personal/entidades/EntidadesList'));
const HistorialGuardia = lazy(() => import('./pages/personal/entidades/HistorialGuardia'));
const CumplimientoEntidades = lazy(() => import('./pages/personal/entidades/CumplimientoEntidades'));
const TrainingsPage = lazy(() => import('./pages/personal/TrainingsPage'));
const ComplaintsPage = lazy(() => import('./pages/personal/ComplaintsPage'));
const ComplaintsManagementPage = lazy(() => import('./pages/personal/ComplaintsManagementPage'));
const SurveysPage = lazy(() => import('./pages/personal/SurveysPage'));
const PublicSurveyPage = lazy(() => import('./pages/personal/PublicSurveyPage'));
const PublicComplaintPage = lazy(() => import('./pages/personal/PublicComplaintPage'));
const SurveyManagementPage = lazy(() => import('./pages/personal/SurveyManagementPage'));
const VentasDashboard = lazy(() => import('./pages/ventas/VentasDashboard'));
const VentasClientesPage = lazy(() => import('./pages/ventas/VentasClientesPage'));
const VisitasPage = lazy(() => import('./pages/ventas/VisitasPage'));
const LeadsPage = lazy(() => import('./pages/ventas/LeadsPage'));
const ConversacionesPage = lazy(() => import('./pages/ventas/ConversacionesPage'));
const OportunidadesPage = lazy(() => import('./pages/ventas/OportunidadesPage'));
const CotizadorPage = lazy(() => import('./pages/ventas/CotizadorPage'));
const ConfiguracionVentasPage = lazy(() => import('./pages/ventas/ConfiguracionVentasPage'));
const TemplateList = lazy(() => import('./pages/ventas/TemplateList'));
const TemplateConfig = lazy(() => import('./pages/ventas/TemplateConfig'));
// "Documentación" = generar y firmar documentos desde plantillas (antes se
// llamaba "Contratos"). "Contratos" ahora es el acuerdo comercial del cliente.
const ContratosList = lazy(() => import('./pages/ventas/ContratosList'));
const ContratosComercialesList = lazy(() => import('./pages/ventas/ContratosComercialesList'));
const ContratoComercialDetalle = lazy(() => import('./pages/ventas/ContratoComercialDetalle'));
const ContratoForm = lazy(() => import('./pages/ventas/ContratoForm'));
const ContratoResult = lazy(() => import('./pages/ventas/ContratoResult'));
const CompletarContrato = lazy(() => import('./pages/ventas/CompletarContrato'));
const CotizacionPublicaPage = lazy(() => import('./pages/ventas/CotizacionPublicaPage'));
// Custodias en campo (Fase 2): la pantalla del celular del custodio y el enlace público de fotos. Sin sesión de la app.
const CampoPage = lazy(() => import('./pages/custodias/CampoPage'));
const GuiaFotosPublicaPage = lazy(() => import('./pages/custodias/GuiaFotosPublicaPage'));
// Portal de clientes de Custodias (2026-12-04): sesión y token propios, sin menú ni chat de la app.
const PortalLayout = lazy(() => import('./pages/portal-custodias/PortalLayout'));
const PortalIngresarPage = lazy(() => import('./pages/portal-custodias/PortalIngresarPage'));
const PortalOlvidePage = lazy(() => import('./pages/portal-custodias/PortalOlvidePage'));
const PortalDefinirContrasenaPage = lazy(() => import('./pages/portal-custodias/PortalDefinirContrasenaPage'));
const PortalEnCursoPage = lazy(() => import('./pages/portal-custodias/PortalEnCursoPage'));
const PortalHistorialPage = lazy(() => import('./pages/portal-custodias/PortalHistorialPage'));
const PortalProcedimientosPage = lazy(() => import('./pages/portal-custodias/PortalProcedimientosPage'));
const SoporteTecnicoPage = lazy(() => import('./pages/sistemas/SoporteTecnicoPage'));
const SistemasDashboardPage = lazy(() => import('./pages/sistemas/SistemasDashboardPage'));
const MejoraContinuaPage = lazy(() => import('./pages/sistemas/MejoraContinuaPage'));
const NovedadesPage = lazy(() => import('./pages/sistemas/NovedadesPage'));
const MarketingPage = lazy(() => import('./pages/marketing/MarketingPage'));
const MarketingCampaniaPage = lazy(() => import('./pages/marketing/MarketingCampaniaPage'));
const MarketingBibliotecaPage = lazy(() => import('./pages/marketing/MarketingBibliotecaPage'));
const MarketingConfiguracionPage = lazy(() => import('./pages/marketing/MarketingConfiguracionPage'));
const MarketingInicioPage = lazy(() => import('./pages/marketing/MarketingInicioPage'));
const MarketingCalendarioPage = lazy(() => import('./pages/marketing/MarketingCalendarioPage'));
const MarketingRadarPage = lazy(() => import('./pages/marketing/MarketingRadarPage'));
const MarketingIntegracionesPage = lazy(() => import('./pages/marketing/MarketingIntegracionesPage'));
// «Prospectos» (MarketingProspectosPage) queda oculto por decisión de Leidy 2026-12-08: se cruza con el Directorio de Ventas y el CRM de Planificación y Campo. El código sigue en pages/marketing; para reactivarlo, restaurar este import, la ruta y el ítem del menú.
// const MarketingProspectosPage = lazy(() => import('./pages/marketing/MarketingProspectosPage'));
// Tablero global de las tareas de Inicio: se abre con el botón «Ver tablero», sin entrada en el menú.
const MiTableroPage = lazy(() => import('./pages/tasks/MiTableroPage'));
const GerenciaDashboardPage = lazy(() => import('./pages/gerencia/GerenciaDashboardPage'));
const GerenciaModuloPage = lazy(() => import('./pages/gerencia/GerenciaModuloPage'));

// Redirección que conserva los parámetros de la ruta (":id" del destino se
// llena con el ":id" de la URL vieja).
function RedirectTo({ to }: { to: string }) {
  const params = useParams();
  return <Navigate to={to.replace(/:(\w+)/g, (_, k: string) => params[k] ?? '')} replace />;
}

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { collapsed } = useSidebar();
  return (
    <ProtectedRoute>
      <div className="no-print"><Sidebar /></div>
      <div className={`main-content${collapsed ? ' content-expanded' : ''}`}>
        {children}
      </div>
      <div className="no-print"><ReportarProblemaButton /></div>
      <div className="no-print"><NotificationsBell /></div>
      {/* La alarma de Custodias (Monitoreo): suena y se ve en cualquier pantalla, solo para quien ve Operaciones. */}
      <div className="no-print"><MonitoreoGlobal /></div>
      {/* El pánico de la app del guardia: alarma sonora y visual en cualquier pantalla, solo para quien ve Operaciones. */}
      <div className="no-print"><GuardiaAlarmaGlobal /></div>
      <CambioContrasenaObligatorio />
    </ProtectedRoute>
  );
}

function SectionRoute({ section, children }: { section: string; children: React.ReactNode }) {
  const { canView, loading, landingRoute } = usePerm();
  if (loading) return <LoadingFallback />;
  if (!canView(section)) {
    // Una pantalla concreta abierta por dirección: se dice que no tiene acceso, con botón para volver al Inicio,
    // en vez de saltar a otra en silencio (2026-12-22). El Dashboard sigue redirigiendo: es la pantalla a la que se
    // llega por defecto y, si no la tiene, debe caer en la primera que sí puede ver.
    if (section !== 'DASHBOARD' && landingRoute) return <PantallaSinAcceso />;
    // Se redirige a la primera seccion que este usuario SI puede ver, nunca
    // a una fija. Antes esto mandaba siempre a /dashboard, y como el
    // Dashboard tambien es una seccion que se puede negar por usuario, a
    // quien la tuviera en "no" lo dejaba en un bucle de redirecciones con la
    // pantalla en blanco (reportado por el usuario: "a unas cuentas les sale
    // el bienvenido y a otras no").
    if (!landingRoute) return <SinSeccionesDisponibles />;
    return <Navigate to={landingRoute} replace />;
  }
  return <>{children}</>;
}

// Avisos guardados de documentos por entregar (2026-12-17): apuntaban a «Por entregar» de Contratación Pública o a una
// entidad con `?solicitud=`. Quien NO tiene Contratación Pública va a «Documentos» (su página de entrega); la
// redirección va ANTES del permiso de sección, que si no lo mandaría a Inicio.
function EnlaceDeEntrega({ children }: { children: React.ReactNode }) {
  const { canView, loading } = usePerm();
  const loc = useLocation();
  if (loading) return <LoadingFallback />;
  const esDeEntrega = loc.pathname.endsWith('/mis-documentos') || new URLSearchParams(loc.search).has('solicitud');
  if (esDeEntrega && !canView('CONTRATACION_PUBLICA')) return <Navigate to="/documentos" replace />;
  return <>{children}</>;
}

// «Documentos» (2026-12-18): quien ve Contratación Pública lo tiene dentro de su módulo; los demás, en /documentos.
function DocumentosSegunUsuario() {
  const { canView, loading } = usePerm();
  const loc = useLocation();
  if (loading) return <LoadingFallback />;
  if (canView('CONTRATACION_PUBLICA')) return <Navigate to={`/contratacion-publica/documentos${loc.search}`} replace />;
  return <DocumentosPage />;
}

// Sistemas → Agentes: la ve quien tenga SISTEMAS; el administrador de empresa y el gerente (rol MANAGER) entran
// aunque no tengan Sistemas, pero AgentsPage les muestra solo la pestaña «Oficina» (el servidor aplica la misma regla).
function OficinaRoute({ children }: { children: React.ReactNode }) {
  const { canView, loading, landingRoute } = usePerm();
  if (loading) return <LoadingFallback />;
  const rol = getUser()?.role;
  if (!canView('SISTEMAS') && rol !== 'ADMIN' && rol !== 'MANAGER') {
    return landingRoute ? <PantallaSinAcceso /> : <SinSeccionesDisponibles />;
  }
  return <>{children}</>;
}

// Caso límite: a este usuario le negaron TODAS las secciones. Sin esto
// quedaría en un bucle de redirecciones sin explicación.
function SinSeccionesDisponibles() {
  return (
    <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ maxWidth: 420, textAlign: 'center' }}>
        <h2 style={{ fontSize: '1.15rem', color: '#1a202c', marginBottom: 8 }}>
          Tu usuario todavía no tiene ningún módulo habilitado
        </h2>
        <p style={{ color: '#718096', fontSize: '0.9rem', margin: 0 }}>
          Pídele al administrador de tu empresa que te active al menos una
          sección desde Administración &rarr; Permisos de usuario.
        </p>
      </div>
    </div>
  );
}

// Cuando el backend lleva un rato sin tráfico, Cloud Run lo apaga y la primera
// petición del día espera su arranque en frío (en producción: ~15-20 s, con
// picos de más de un minuto). Antes la pantalla se quedaba en un "Cargando..."
// mudo y parecía que la app se había roto. La espera se explica por etapas; la
// petición en curso NO se toca (no hay timeout: operaciones como la
// sincronización con Drive tardan legítimamente más de 30 s).
const ESPERA_AVISO_MS = 4_000;
const ESPERA_LARGA_MS = 15_000;
const ESPERA_SIN_RESPUESTA_MS = 45_000;

function LoadingFallback() {
  const [etapa, setEtapa] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setEtapa(1), ESPERA_AVISO_MS),
      setTimeout(() => setEtapa(2), ESPERA_LARGA_MS),
      setTimeout(() => setEtapa(3), ESPERA_SIN_RESPUESTA_MS),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  const textos = [
    { titulo: 'Cargando...', detalle: null },
    {
      titulo: 'Preparando tu espacio de trabajo…',
      detalle: 'La primera vez del día toma unos segundos.',
    },
    {
      titulo: 'Esto está tardando más de lo normal.',
      detalle: 'Sigue en marcha, no cierres esta ventana.',
    },
    {
      titulo: 'Todavía no logramos conectar.',
      detalle: 'Revisa tu conexión e inténtalo de nuevo. Si el problema continúa, escribe a Sistemas.',
    },
  ][etapa];

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', color: '#718096' }}>
      <div role="status" aria-live="polite" style={{ textAlign: 'center', maxWidth: 360, padding: '0 16px' }}>
        <div style={{ fontSize: '24px', marginBottom: '8px', animation: 'spin 1s linear infinite' }}>&#8635;</div>
        <div>{textos.titulo}</div>
        {textos.detalle && (
          <div style={{ fontSize: '0.85rem', marginTop: 6, color: '#a0aec0' }}>{textos.detalle}</div>
        )}
        {etapa === 3 && (
          <button
            type="button"
            className="btn-secondary"
            style={{ marginTop: 16, padding: '10px 20px', fontSize: '0.9rem', border: '1px solid #cbd5e0' }}
            onClick={() => window.location.reload()}
          >
            Reintentar
          </button>
        )}
      </div>
    </div>
  );
}

// La raíz manda a la primera sección que el usuario puede ver, no a
// /dashboard fijo (ver SectionRoute).
function RootRedirect() {
  const { loading, landingRoute } = usePerm();
  // quejas.gemeseg.com (QR de la inducción) abre directo el formulario público, sin login.
  if (esDominioDeQuejas()) return <Navigate to="/quejas" replace />;
  if (!isAuthenticated()) return <Navigate to="/login" replace />;
  if (loading) return <LoadingFallback />;
  if (!landingRoute) {
    return (
      <ProtectedLayout>
        <SinSeccionesDisponibles />
      </ProtectedLayout>
    );
  }
  return <Navigate to={landingRoute} replace />;
}

function AppInner() {
  const perms = usePermissions();
  const [chatOpen, setChatOpen] = useState(false);
  // En las páginas públicas (quejas de la inducción, cotización del cliente) no se muestra el chat del agente,
  // aunque quien la abra tenga sesión (el vendedor revisando lo que verá el cliente).
  const ruta = useLocation().pathname;
  const enFormularioPublico = ruta === '/quejas' || ruta.startsWith('/cotizacion/') || ruta === '/campo' || ruta === '/guardia' || ruta.startsWith('/guia-fotos/') || ruta === '/portal' || ruta.startsWith('/portal/');

  // «Preguntar al agente» desde la ficha de un cliente (chat.service.ts → abrirChatDeVentas):
  // abre el cajón del chat; ChatDrawer se encarga de elegir al Agente de Ventas y mandar la pregunta.
  useEffect(() => {
    const abrir = () => setChatOpen(true);
    window.addEventListener(EVENTO_CHAT_VENTAS, abrir);
    return () => window.removeEventListener(EVENTO_CHAT_VENTAS, abrir);
  }, []);

  return (
    <PermissionsProvider value={perms}>
      <SidebarProvider>
      <MemoriaVista />
      <Suspense fallback={<LoadingFallback />}>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        {/* El registro público se eliminó (2026-10-14): las cuentas las crea un
            administrador. La ruta vieja lleva al login en vez de quedar en blanco. */}
        <Route path="/register" element={<Navigate to="/login" replace />} />
        <Route path="/ventas/contratos/completar/:token" element={<CompletarContrato />} />
        {/* Encuesta por enlace público: la responde gente SIN cuenta (incluido
            desde el celular), por eso va fuera de ProtectedLayout y sin
            SectionRoute. El token de la URL es la única credencial. */}
        <Route path="/encuesta/:token" element={<PublicSurveyPage />} />
        {/* Quejas de la inducción (personal nuevo o en reinducción, sin cuenta): se llega con el QR a
            quejas.gemeseg.com, que abre esta misma pantalla. */}
        <Route path="/quejas" element={<PublicComplaintPage />} />
        {/* Cotización que el asesor le manda al cliente por enlace (Cotizador → «Enviar al cliente»).
            Sin sesión: el código al azar de la URL es la única credencial, y solo trae precios de venta. */}
        <Route path="/cotizacion/:token" element={<CotizacionPublicaPage />} />
        {/* Pantalla del celular del custodio (Custodias en campo): sin menú, sin chat y sin la sesión de la app; entra con
            el token del celular y la cédula + PIN de quien viaja. */}
        <Route path="/campo" element={<CampoPage />} />
        {/* App del guardia (PWA): sin menú ni sesión de la app; entra con el token del celular y la cédula + PIN del guardia. */}
        <Route path="/guardia" element={<GuardiaPage />} />
        {/* Fotos del recorrido para el cliente, por el enlace del correo de la guía. El código del enlace es la credencial. */}
        <Route path="/guia-fotos/:token" element={<GuiaFotosPublicaPage />} />
        {/* Portal de clientes de Custodias: fuera de ProtectedLayout y del menú. El cliente entra con su propio token
            (`cp_…`, localStorage `portalCustodiasToken`), nunca con el JWT de la app; un 401 lo lleva a /portal/ingresar. */}
        <Route path="/portal/ingresar" element={<PortalIngresarPage />} />
        <Route path="/portal/olvide" element={<PortalOlvidePage />} />
        <Route path="/portal/definir-contrasena" element={<PortalDefinirContrasenaPage />} />
        <Route path="/portal" element={<PortalLayout />}>
          <Route index element={<PortalEnCursoPage />} />
          <Route path="historial" element={<PortalHistorialPage />} />
          <Route path="procedimientos" element={<PortalProcedimientosPage />} />
          <Route path="*" element={<Navigate to="/portal" replace />} />
        </Route>
        <Route
          path="/dashboard"
          element={
            <ProtectedLayout>
              <SectionRoute section="DASHBOARD"><DashboardPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        {/* Gerencia (2026-12-15): módulo con un solo submódulo, «Dashboard» = evolución mes a mes de los demás módulos
            (mini-líneas y el detalle de cada uno). Lo gobierna el permiso GERENCIA; el backend además filtra los gráficos por los módulos que la persona puede ver. */}
        <Route path="/gerencia" element={<ProtectedLayout><SectionRoute section="GERENCIA"><GerenciaDashboardPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/gerencia/:modulo" element={<ProtectedLayout><SectionRoute section="GERENCIA"><GerenciaModuloPage /></SectionRoute></ProtectedLayout>} />
        {/* Las direcciones del primer nombre («Evolución») siguen funcionando. */}
        <Route path="/evolucion" element={<Navigate to="/gerencia" replace />} />
        <Route path="/evolucion/:modulo" element={<RedirectTo to="/gerencia/:modulo" />} />
        {/* Tablero global de las tareas de Inicio. Se gobierna por DASHBOARD porque muestra lo
            mismo que Inicio (no es el Kanban de un proyecto, que vive en /projects/:id/tasks). */}
        <Route
          path="/kanban"
          element={
            <ProtectedLayout>
              <SectionRoute section="DASHBOARD"><MiTableroPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/projects"
          element={
            <ProtectedLayout>
              <SectionRoute section="PROJECTS"><ProjectsListPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/projects/new"
          element={
            <ProtectedLayout>
              <SectionRoute section="PROJECTS"><CreateProjectPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/projects/:id"
          element={
            <ProtectedLayout>
              <SectionRoute section="PROJECTS"><ProjectDetailPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/projects/:id/tasks"
          element={
            <ProtectedLayout>
              <SectionRoute section="PROJECTS"><KanbanPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/projects/:id/tasks/new"
          element={
            <ProtectedLayout>
              <SectionRoute section="PROJECTS"><CreateTaskPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/tasks/:id"
          element={
            <ProtectedLayout>
              <SectionRoute section="PROJECTS"><TaskDetailPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/tasks/new"
          element={
            <ProtectedLayout>
              <SectionRoute section="PROJECTS"><CreateTaskPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedLayout>
              <SectionRoute section="ADMIN"><AdminDashboardPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/admin/companies"
          element={
            <ProtectedLayout>
              <SectionRoute section="COMPANIES"><CompaniesPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/admin/company-settings"
          element={
            <ProtectedLayout>
              <SectionRoute section="COMPANY_SETTINGS"><CompanySettingsPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/admin/permissions"
          element={
            <ProtectedLayout>
              <SuperAdminPermissions />
            </ProtectedLayout>
          }
        />
        <Route
          path="/admin/user-permissions"
          element={
            <ProtectedLayout>
              <SectionRoute section="ADMIN"><CompanyAdminPermissions /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/bitacora"
          element={
            <ProtectedLayout>
              <SectionRoute section="BITACORA"><BitacoraDashboardPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/bitacora/actividad"
          element={
            <ProtectedLayout>
              <SectionRoute section="BITACORA"><BitacoraActividadPage /></SectionRoute>
            </ProtectedLayout>
          }
        />
        <Route
          path="/bitacora/configuracion"
          element={
            <ProtectedLayout>
              <BitacoraConfiguracionPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/bitacora/mi-hoja"
          element={
            <ProtectedLayout>
              <MiHojaPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/tools"
          element={
            <ProtectedLayout>
              <Navigate to="/sistemas/herramientas" replace />
            </ProtectedLayout>
          }
        />
        <Route
          path="/admin/agents"
          element={
            <ProtectedLayout>
              <Navigate to="/sistemas/agentes" replace />
            </ProtectedLayout>
          }
        />
        {/* Documentos (2026-12-17): cualquier persona entrega lo que le pidieron y pide documentos a otras. Sin
            SectionRoute a propósito: no depende de ningún módulo; el servidor solo deja ver y entregar lo asignado. */}
        {/* Documentos (2026-12-18): quien ve CP lo usa dentro de su módulo; /documentos le redirige conservando pestaña y filtros. */}
        <Route path="/documentos" element={<ProtectedLayout><DocumentosSegunUsuario /></ProtectedLayout>} />
        <Route path="/contratacion-publica/documentos" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><DocumentosPage enCP /></SectionRoute></ProtectedLayout>} />
        <Route
          path="/profile"
          element={
            <ProtectedLayout>
              <ProfilePage />
            </ProtectedLayout>
          }
        />
        <Route path="/cacao" element={<ProtectedLayout><SectionRoute section="CACAO"><CacaoDashboard /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/reportes" element={<ProtectedLayout><SectionRoute section="CACAO"><ReportesCacao /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/guia" element={<ProtectedLayout><SectionRoute section="CACAO"><CacaoHelpGuide /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/suppliers" element={<ProtectedLayout><SectionRoute section="CACAO"><SuppliersPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/clients" element={<ProtectedLayout><SectionRoute section="CACAO"><ClientsPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/receptions" element={<ProtectedLayout><SectionRoute section="CACAO"><ReceptionsList /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/receptions/new" element={<ProtectedLayout><SectionRoute section="CACAO"><ReceptionForm /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/lots" element={<ProtectedLayout><SectionRoute section="CACAO"><LotsList /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/lots/:id" element={<ProtectedLayout><SectionRoute section="CACAO"><LotDetail /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/settlements" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><SettlementsList /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/settlements/new" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><SettlementForm /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/settlements/:id" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><SettlementDetail /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/price-fixings" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><PriceFixingsList /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/shipments" element={<ProtectedLayout><SectionRoute section="CACAO"><ShipmentsList /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/shipments/new" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><ShipmentForm /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/shipments/:id" element={<ProtectedLayout><SectionRoute section="CACAO"><ShipmentDetail /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/anticipos" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><AnticiposPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/payables" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><PayablesList /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/receivables" element={<ProtectedLayout><SectionRoute section="CACAO_PAGOS"><ReceivablesList /></SectionRoute></ProtectedLayout>} />
        <Route path="/cacao/configuracion" element={<ProtectedLayout><SectionRoute section="CACAO"><ConfiguracionCacaoPage /></SectionRoute></ProtectedLayout>} />
        {/* La pantalla de calidades pasó a Configuración (2026-10-23); la URL vieja sigue funcionando. */}
        <Route path="/cacao/qualities" element={<ProtectedLayout><SectionRoute section="CACAO"><Navigate to="/cacao/configuracion?tab=calidades" replace /></SectionRoute></ProtectedLayout>} />
        {/* Custodias tiene su propio menú (Resumen, Viajes, Configuración), aparte de Operaciones, y sigue gobernado por el
            permiso OPERACIONES. Las direcciones de cuando vivía dentro de Operaciones llevan a su lugar nuevo, conservando
            la búsqueda (?nueva=1, ?id=, filtros, ?sub=). */}
        <Route path="/custodias" element={<ProtectedLayout><SectionRoute section="CUSTODIAS"><CustodiasResumen /></SectionRoute></ProtectedLayout>} />
        {/* «Resumen» del menú vive en /custodias; esta dirección sola quedaba en blanco (2026-12-22). */}
        <Route path="/custodias/resumen" element={<Navigate to="/custodias" replace />} />
        <Route path="/custodias/viajes" element={<ProtectedLayout><SectionRoute section="CUSTODIAS"><CustodiasList /></SectionRoute></ProtectedLayout>} />
        <Route path="/custodias/monitoreo" element={<ProtectedLayout><SectionRoute section="CUSTODIAS"><CustodiasMonitoreo /></SectionRoute></ProtectedLayout>} />
        <Route path="/custodias/configuracion" element={<ProtectedLayout><SectionRoute section="CUSTODIAS"><CustodiasConfiguracion /></SectionRoute></ProtectedLayout>} />
        <Route path="/custodias/procedimientos" element={<ProtectedLayout><SectionRoute section="CUSTODIAS"><CustodiasProcedimientos /></SectionRoute></ProtectedLayout>} />
        <Route path="/custodias/clientes" element={<ProtectedLayout><SectionRoute section="CUSTODIAS"><CustodiasClientes /></SectionRoute></ProtectedLayout>} />
        {/* Custodias y Operaciones comparten su listado propio de guardias (no el de RRHH): la misma pantalla en los dos menús. */}
        <Route path="/custodias/guardias" element={<ProtectedLayout><SectionRoute section="CUSTODIAS"><ListadoGuardiasOperaciones /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/clientes" element={<Navigate to="/custodias/clientes" replace />} />
        <Route path="/operaciones/viajes" element={<RedirigirConParametros a="/custodias/viajes" />} />
        <Route path="/operaciones/viajes/configuracion" element={<RedirigirConParametros a="/custodias/configuracion" />} />
        <Route path="/custodias/dashboard" element={<Navigate to="/custodias" replace />} />
        <Route path="/custodias/new" element={<Navigate to="/custodias/viajes?nueva=1" replace />} />
        <Route path="/custodias/trabajador" element={<Navigate to="/custodias/viajes" replace />} />
        <Route path="/custodias/nomina" element={<Navigate to="/contabilidad/pagos" replace />} />
        <Route path="/custodias/gemebot" element={<Navigate to="/custodias" replace />} />
        <Route path="/contabilidad" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><ContabilidadDashboard /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/pagos" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><PagosPage /></SectionRoute></ProtectedLayout>} />
        {/* Los extras y descuentos ya no son una pestaña: se abren desde «Pagos» (2026-11-16). */}
        <Route path="/contabilidad/ajustes" element={<Navigate to="/contabilidad/pagos" replace />} />
        <Route path="/contabilidad/nomina" element={<Navigate to="/contabilidad/pagos" replace />} />
        <Route path="/contabilidad/trabajador" element={<Navigate to="/contabilidad/pagos" replace />} />
        <Route path="/contabilidad/facturas" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><FacturasPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/clientes" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><ClientesContabPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/cobros" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><CobrosPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/conciliacion" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><ConciliacionPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/gastos" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><GastosPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/proveedores" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><ProveedoresPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/plan-cuentas" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><PlanCuentasPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/caja-chica" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><CajaChicaPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/reportes" element={<Navigate to="/contabilidad?pestana=reportes" replace />} />
        <Route path="/contabilidad/configuracion" element={<ProtectedLayout><SectionRoute section="CONTABILIDAD"><ContabilidadConfiguracionPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/contabilidad/tarifas" element={<RedirigirConParametros a="/contabilidad/configuracion?pestana=tarifas" />} />
        {/* Dashboard (2026-11-18): primero del submenú; el encabezado del módulo abre aquí. */}
        <Route path="/contratacion-publica" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPDashboard /></SectionRoute></ProtectedLayout>} />
        <Route path="/contratacion-publica/entidades" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPEntidadesPublicasList /></SectionRoute></ProtectedLayout>} />
        <Route path="/contratacion-publica/entidades/:id" element={<ProtectedLayout><EnlaceDeEntrega><SectionRoute section="CONTRATACION_PUBLICA"><CPEntidadDetail /></SectionRoute></EnlaceDeEntrega></ProtectedLayout>} />
        <Route path="/contratacion-publica/mis-documentos" element={<ProtectedLayout><EnlaceDeEntrega><SectionRoute section="CONTRATACION_PUBLICA"><CPMisDocumentos /></SectionRoute></EnlaceDeEntrega></ProtectedLayout>} />
        {/* «Por aprobar» de CP (revisión con IA) se unió a Documentos → «Por aprobar» (2026-12-18): la ruta vieja redirige. */}
        <Route path="/contratacion-publica/por-revisar" element={<Navigate to="/documentos?pestana=por-aprobar" replace />} />
        {/* Inventario de Operaciones visto desde Contratación Pública (2026-12-17): solo lectura. */}
        <Route path="/contratacion-publica/inventario" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPInventario /></SectionRoute></ProtectedLayout>} />
        {/* Configuración de Contratación Pública (2026-11-05): campos de la entidad y carpeta de Drive. Los códigos de turno y su horario pasaron a Operaciones. */}
        <Route path="/contratacion-publica/configuracion" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPConfiguracion /></SectionRoute></ProtectedLayout>} />
        {/* Operaciones (2026-11-05): contratos, horarios y bitácoras de guardianía, con su propia sección de permisos. */}
        <Route path="/operaciones" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpResumen /></SectionRoute></ProtectedLayout>} />
        {/* Entidades en Operaciones (2026-12-08): la misma pantalla de Contratación Pública, solo para ver y crear. */}
        <Route path="/operaciones/entidades" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><CPEntidadesPublicasList modo="operaciones" /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/contratos" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpContratosList /></SectionRoute></ProtectedLayout>} />
        {/* Crear y editar un contrato abren una ventana (2026-11-06); estas direcciones quedan para enlaces guardados. */}
        <Route path="/operaciones/contratos/nuevo" element={<Navigate to="/operaciones/contratos?nuevo=1" replace />} />
        <Route path="/operaciones/contratos/:id" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpContratoDetail /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/contratos/:id/editar" element={<RedirigirConParametros a="/operaciones/contratos/:id?editar=1" />} />
        <Route path="/operaciones/horarios" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpHorarioMensualList /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/horarios/:id" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpHorarioMensualEditor /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/bitacoras" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpBitacoras /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/bitacoras/:id" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpBitacoraDetalle /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/supervision" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpSupervision /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/supervision/:id" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpCronogramaEditor /></SectionRoute></ProtectedLayout>} />
        {/* Puntualidad es ahora una pestaña del Resumen; el enlace viejo (avisos de la campana ya guardados) lleva allá. */}
        <Route path="/operaciones/puntualidad" element={<Navigate to="/operaciones?vista=puntualidad" replace />} />
        {/* «Llegué al puesto» se reemplazó por la app del guardia; un acceso guardado lleva allá. */}
        <Route path="/operaciones/llegue" element={<Navigate to="/guardia" replace />} />
        <Route path="/operaciones/guardias" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><ListadoGuardiasOperaciones /></SectionRoute></ProtectedLayout>} />
        <Route path="/operaciones/inventario" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpInventario /></SectionRoute></ProtectedLayout>} />
        {/* Los permisos de la empresa pasaron al módulo Documentos (2026-12-18): las rutas viejas (avisos y marcadores guardados) llevan a su pestaña. */}
        <Route path="/operaciones/permisos" element={<Navigate to="/documentos?pestana=documentos" replace />} />
        <Route path="/contratacion-publica/permisos" element={<Navigate to="/documentos?pestana=documentos" replace />} />
        <Route path="/operaciones/configuracion" element={<ProtectedLayout><SectionRoute section="OPERACIONES"><OpConfiguracion /></SectionRoute></ProtectedLayout>} />
        {/* Las URLs de antes de mover el módulo siguen funcionando (avisos, correos y marcadores guardados). */}
        {/* Contratos con sus puestos y turnos también en Contratación Pública (2026-11-16): mismas pantallas que Operaciones. */}
        <Route path="/contratacion-publica/contratos" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><OpContratosList /></SectionRoute></ProtectedLayout>} />
        <Route path="/contratacion-publica/contratos/nuevo" element={<Navigate to="/contratacion-publica/contratos?nuevo=1" replace />} />
        <Route path="/contratacion-publica/contratos/:id" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><OpContratoDetail /></SectionRoute></ProtectedLayout>} />
        <Route path="/contratacion-publica/contratos/:id/editar" element={<RedirigirConParametros a="/contratacion-publica/contratos/:id?editar=1" />} />
        <Route path="/contratacion-publica/horarios" element={<RedirigirConParametros a="/operaciones/horarios" />} />
        <Route path="/contratacion-publica/horarios/:id" element={<RedirigirConParametros a="/operaciones/horarios/:id" />} />
        <Route path="/contratacion-publica/bitacoras" element={<RedirigirConParametros a="/operaciones/bitacoras" />} />
        <Route path="/contratacion-publica/bitacoras/:id" element={<RedirigirConParametros a="/operaciones/bitacoras/:id" />} />
        <Route path="/contratacion-publica/config/codigos-turno" element={<Navigate to="/operaciones/configuracion?pestana=codigos" replace />} />
        {/* Informes: se llega desde la pestaña «Informes» del contrato (Operaciones). Ya no están ocultos (2026-11-10). */}
        <Route path="/contratacion-publica/informes" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPInformesList /></SectionRoute></ProtectedLayout>} />
        <Route path="/contratacion-publica/informes/nuevo" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPInformeForm /></SectionRoute></ProtectedLayout>} />
        <Route path="/contratacion-publica/informes/:id" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPInformeForm /></SectionRoute></ProtectedLayout>} />
        {CP_MOSTRAR_SUBMODULOS_OCULTOS && (
          <>
            <Route path="/contratacion-publica/config/textos-institucionales" element={<ProtectedLayout><SectionRoute section="CONTRATACION_PUBLICA"><CPTextosInstitucionalesConfig /></SectionRoute></ProtectedLayout>} />
          </>
        )}
        {!CP_MOSTRAR_SUBMODULOS_OCULTOS && (
          <Route path="/contratacion-publica/*" element={<Navigate to="/contratacion-publica/entidades" replace />} />
        )}
        <Route path="/rrhh" element={<ProtectedLayout><SectionRoute section="RRHH"><PersonalDashboard /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/reclutamiento" element={<ProtectedLayout><SectionRoute section="RRHH"><ReclutamientoPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/guardias" element={<ProtectedLayout><SectionRoute section="RRHH"><GuardiasList /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/administrativo" element={<ProtectedLayout><SectionRoute section="RRHH"><AdministrativeStaff /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/contracts" element={<ProtectedLayout><SectionRoute section="RRHH"><ContractsList /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/contracts/plantillas/nueva" element={<ProtectedLayout><SectionRoute section="RRHH"><ContractTemplateConfig /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/contracts/plantillas/:id" element={<ProtectedLayout><SectionRoute section="RRHH"><ContractTemplateConfig /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/contracts/generar" element={<ProtectedLayout><SectionRoute section="RRHH"><GenerarDocumento /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/entidades" element={<ProtectedLayout><SectionRoute section="RRHH"><EntidadesList /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/cumplimiento" element={<ProtectedLayout><SectionRoute section="RRHH"><CumplimientoEntidades /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/configuracion" element={<ProtectedLayout><SectionRoute section="RRHH"><ConfiguracionRrhh /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/historial" element={<ProtectedLayout><SectionRoute section="RRHH"><HistorialGuardia /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/capacitaciones" element={<ProtectedLayout><SectionRoute section="RRHH"><TrainingsPage /></SectionRoute></ProtectedLayout>} />
        {/* Sin SectionRoute("RRHH") a propósito: cualquier empleado autenticado
            puede enviar una queja, tenga o no acceso al módulo de RRHH. Solo
            es un formulario de envío — la gestión vive aparte, gateada por
            RRHH, en /rrhh/quejas/gestion. */}
        <Route path="/rrhh/quejas" element={<ProtectedLayout><SectionRoute section="QUEJAS"><ComplaintsPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/quejas/gestion" element={<ProtectedLayout><SectionRoute section="RRHH"><ComplaintsManagementPage /></SectionRoute></ProtectedLayout>} />
        {/* Sin SectionRoute("RRHH") a propósito, mismo motivo que Enviar una queja:
            cualquier empleado con cuenta puede tener encuestas pendientes. */}
        <Route path="/rrhh/encuestas" element={<ProtectedLayout><SectionRoute section="ENCUESTAS"><SurveysPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/rrhh/encuestas/gestion" element={<ProtectedLayout><SectionRoute section="RRHH"><SurveyManagementPage /></SectionRoute></ProtectedLayout>} />
        {/* Asignaciones y Movimientos se unieron en /rrhh/historial — se conservan como redirect por si hay enlaces guardados. */}
        <Route path="/rrhh/asignaciones" element={<Navigate to="/rrhh/historial" replace />} />
        <Route path="/rrhh/movimientos" element={<Navigate to="/rrhh/historial" replace />} />
        <Route path="/ventas" element={<ProtectedLayout><SectionRoute section="VENTAS"><VentasDashboard /></SectionRoute></ProtectedLayout>} />
        {/* Planificación y Campo (Visitas) está activa desde 2026-10-23 (su pestaña «Resultados» es VentasReportes).
            Reportes y Config Webhook siguen "Próximamente": sus pantallas están en el código (VentasReportes como
            pestaña, WebhookConfig) pero sin ruta propia — quien llegue por un enlace guardado vuelve al Dashboard. */}
        <Route path="/ventas/visitas" element={<ProtectedLayout><SectionRoute section="VENTAS"><VisitasPage /></SectionRoute></ProtectedLayout>} />
        {['reportes', 'webhook-config'].map((p) => (
          <Route key={p} path={`/ventas/${p}`} element={<Navigate to="/ventas" replace />} />
        ))}
        {/* Leads (2026-10-07): bandeja de contactos entrantes. Reemplaza al viejo "Prospectos CRM" apagado. */}
        <Route path="/ventas/leads" element={<ProtectedLayout><SectionRoute section="VENTAS"><LeadsPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/conversaciones" element={<ProtectedLayout><SectionRoute section="VENTAS"><ConversacionesPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/oportunidades" element={<ProtectedLayout><SectionRoute section="VENTAS"><OportunidadesPage /></SectionRoute></ProtectedLayout>} />
  <Route path="/ventas/cotizador" element={<ProtectedLayout><SectionRoute section="VENTAS"><CotizadorPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/configuracion" element={<ProtectedLayout><SectionRoute section="VENTAS"><ConfiguracionVentasPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/clientes" element={<ProtectedLayout><SectionRoute section="VENTAS"><VentasClientesPage /></SectionRoute></ProtectedLayout>} />
        {/* Contratos: el acuerdo comercial de cada cliente (servicios, vigencia, renovaciones). */}
        <Route path="/ventas/contratos" element={<ProtectedLayout><SectionRoute section="VENTAS"><ContratosComercialesList /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/contratos/:id" element={<ProtectedLayout><SectionRoute section="VENTAS"><ContratoComercialDetalle /></SectionRoute></ProtectedLayout>} />
        {/* Documentación: generar y firmar documentos desde plantillas (antes "Contratos"). */}
        <Route path="/ventas/documentacion" element={<ProtectedLayout><SectionRoute section="VENTAS"><ContratosList /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/documentacion/nuevo" element={<ProtectedLayout><SectionRoute section="VENTAS"><ContratoForm /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/documentacion/nuevo/:templateId" element={<ProtectedLayout><SectionRoute section="VENTAS"><ContratoForm /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/documentacion/:contractId/editar" element={<ProtectedLayout><SectionRoute section="VENTAS"><ContratoForm /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/documentacion/:id" element={<ProtectedLayout><SectionRoute section="VENTAS"><ContratoResult /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/documentacion/configuracion" element={<ProtectedLayout><SectionRoute section="VENTAS"><TemplateConfig /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/documentacion/configuracion/:id" element={<ProtectedLayout><SectionRoute section="VENTAS"><TemplateConfig /></SectionRoute></ProtectedLayout>} />
        <Route path="/ventas/documentacion/plantillas" element={<ProtectedLayout><SectionRoute section="VENTAS"><TemplateList /></SectionRoute></ProtectedLayout>} />
        {/* Direcciones viejas (favoritos) de lo que antes se llamaba "Contratos". /ventas/contratos/:id ya
            es el detalle del contrato nuevo, así que esa no se puede redirigir. */}
        <Route path="/ventas/contratos/nuevo" element={<RedirectTo to="/ventas/documentacion/nuevo" />} />
        <Route path="/ventas/contratos/nuevo/:templateId" element={<RedirectTo to="/ventas/documentacion/nuevo/:templateId" />} />
        <Route path="/ventas/contratos/:contractId/editar" element={<RedirectTo to="/ventas/documentacion/:contractId/editar" />} />
        <Route path="/ventas/contratos/configuracion" element={<RedirectTo to="/ventas/documentacion/configuracion" />} />
        <Route path="/ventas/contratos/configuracion/:id" element={<RedirectTo to="/ventas/documentacion/configuracion/:id" />} />
        <Route path="/ventas/contratos/plantillas" element={<RedirectTo to="/ventas/documentacion/plantillas" />} />
        {/* La oficina fue una página propia unas horas (2026-12-14); hoy es una pestaña de Agentes. */}
        <Route path="/sistemas/oficina" element={<Navigate to="/sistemas/agentes?pestana=oficina" replace />} />
        <Route path="/sistemas/dashboard" element={<ProtectedLayout><SectionRoute section="SISTEMAS"><SistemasDashboardPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/sistemas/herramientas" element={<ProtectedLayout><SectionRoute section="SISTEMAS"><ToolsPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/sistemas/agentes" element={<ProtectedLayout><OficinaRoute><AgentsPage /></OficinaRoute></ProtectedLayout>} />
        <Route path="/sistemas/mejora-continua" element={<ProtectedLayout><SectionRoute section="SISTEMAS"><MejoraContinuaPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/sistemas/base-conocimiento" element={<ProtectedLayout><SectionRoute section="SISTEMAS"><KnowledgeBasePage /></SectionRoute></ProtectedLayout>} />
        <Route path="/sistemas/soporte" element={<ProtectedLayout><SectionRoute section="SISTEMAS"><SoporteTecnicoPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/sistemas/novedades" element={<ProtectedLayout><SectionRoute section="SISTEMAS"><NovedadesPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/marketing" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingInicioPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/marketing/campanias" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/marketing/calendario" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingCalendarioPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/marketing/radar" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingRadarPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/marketing/integraciones" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingIntegracionesPage /></SectionRoute></ProtectedLayout>} />
        {/* El cliente ideal ahora es una pestaña de Marketing → Configuración (2026-12-08). */}
        <Route path="/marketing/cliente-ideal" element={<Navigate to="/marketing/configuracion?tab=cliente-ideal" replace />} />
        {/* Prospectos: oculto por decisión de Leidy 2026-12-08 (la pantalla y el backend siguen en el código, sin entrada). */}
        <Route path="/marketing/prospectos" element={<Navigate to="/marketing" replace />} />
        <Route path="/marketing/campanias/:id" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingCampaniaPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/marketing/biblioteca" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingBibliotecaPage /></SectionRoute></ProtectedLayout>} />
        <Route path="/marketing/configuracion" element={<ProtectedLayout><SectionRoute section="MARKETING"><MarketingConfiguracionPage /></SectionRoute></ProtectedLayout>} />
        {/* Dirección que no es de la app: aviso dentro del menú en vez de una página en blanco (2026-12-22). */}
        <Route path="*" element={<ProtectedLayout><PantallaNoExiste /></ProtectedLayout>} />
      </Routes>
      </Suspense>

      {isAuthenticated() && !enFormularioPublico && (
        <>
          <ChatFloatingButton onClick={() => setChatOpen(true)} />
          <ChatDrawer isOpen={chatOpen} onClose={() => setChatOpen(false)} />
        </>
      )}
      </SidebarProvider>
      </PermissionsProvider>
    );
}

function App() {
  return (
    <BrowserRouter>
      <CompanyProvider>
        <ToastProvider>
          <AppInner />
        </ToastProvider>
      </CompanyProvider>
    </BrowserRouter>
  );
}

export default App;
