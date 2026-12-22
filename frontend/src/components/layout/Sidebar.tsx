import { useState, useEffect, Fragment } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getUser, removeToken } from '../../services/auth.service';
import { useCompany } from '../../contexts/ThemeContext';
import { usePerm } from '../../contexts/PermissionsContext';
import { useSidebar } from '../../contexts/SidebarContext';
import { getBitacoraEstado, type EstadoBitacora } from '../../services/bitacora.service';
import { alarmasAbiertas, useMonitoreo } from '../../services/monitoreo.store';
import { agruparAlertas } from '../custodias/monitoreo/agruparAlertas';
import '../../styles/custodiaMonitoreo.css';

interface SubItem {
  label: string;
  path: string;
  icon: string;
  disabled?: boolean;
  /** Título (no clicable) que se pinta justo antes de este ítem y abre un grupo. */
  grupo?: string;
  /** Línea que separa este ítem de los anteriores. */
  separadorAntes?: boolean;
  /** Número rojo a la derecha del ítem (p. ej. las alarmas sin atender de Monitoreo); 0 o ausente = nada. */
  insignia?: number;
}

// «Planificación y Campo» (visitas de campo): ENCENDIDA el 2026-10-23 por decisión de la usuaria. Hasta entonces
// estuvo en gris («Próximamente»). Para apagarla otra vez basta ponerla en false (el ítem vuelve a gris y
// sin clic); la ruta /ventas/visitas de App.tsx queda registrada.
const PLANIFICACION_Y_CAMPO_ACTIVA = true;

// «Procedimientos» de Custodias: la pantalla y su ruta /custodias/procedimientos (App.tsx) ya existen (2026-12-02). Con false
// el ítem queda oculto del menú.
const PROCEDIMIENTOS_LISTO = true;

// Mismo corte que el @media (max-width: 768px) de styles.css.
const MOBILE_QUERY = '(max-width: 768px)';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}

export default function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme } = useCompany();
  const { canView, canWrite, tieneModulo, isSuperAdmin, sections, permissions, error: permError, reload: reloadPerms } = usePerm();
  const user = getUser();
  const { collapsed: collapsedPref, setCollapsed } = useSidebar();
  // Colapsar a iconos es una preferencia de escritorio (se guarda en
  // localStorage). En movil el cajon siempre va expandido: si se respetara,
  // quedaria solo con iconos y sin boton para volver a expandirlo.
  const isMobile = useIsMobile();
  const collapsed = collapsedPref && !isMobile;
  // En movil el sidebar es un cajon deslizante: arranca cerrado para no
  // tapar el contenido, y se cierra solo al navegar.
  const [mobileOpen, setMobileOpen] = useState(false);
  const [personalOpen, setPersonalOpen] = useState(false);
  const [custodiosOpen, setCustodiosOpen] = useState(false);
  const [ventasOpen, setVentasOpen] = useState(false);
  // Abierto desde el inicio si se entra directo a una pantalla de Cacao (si no, se veía cerrado y sin pista de dónde estás).
  const [cacaoOpen, setCacaoOpen] = useState(() => location.pathname.startsWith('/cacao'));
  const [contabilidadOpen, setContabilidadOpen] = useState(() => location.pathname.startsWith('/contabilidad'));
  const [sistemasOpen, setSistemasOpen] = useState(false);
  const [marketingOpen, setMarketingOpen] = useState(() => location.pathname.startsWith('/marketing'));
  // Grupos plegables del menú de Cacao (2026-12-18): por defecto solo se ve abierto el grupo de la pantalla donde estás;
  // lo que cada persona abre o cierra se recuerda en este navegador.
  const [gruposAbiertos, setGruposAbiertos] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('sidebar-grupos-cacao') || '{}'); } catch { return {}; }
  });
  const alternarGrupo = (grupo: string, abiertoAhora: boolean) => {
    setGruposAbiertos((prev) => {
      const next = { ...prev, [grupo]: !abiertoAhora };
      try { localStorage.setItem('sidebar-grupos-cacao', JSON.stringify(next)); } catch { /* sin almacenamiento: solo dura la visita */ }
      return next;
    });
  };
  const [gerenciaOpen, setGerenciaOpen] = useState(() => location.pathname.startsWith('/gerencia'));
  // Abiertos desde el inicio si se entra directo a una pantalla del módulo (si no, se ve cerrado y sin pista de dónde está cada cosa).
  const [contratacionPublicaOpen, setContratacionPublicaOpen] = useState(() => location.pathname.startsWith('/contratacion-publica'));
  // Operaciones y Custodias son dos menús (Custodias volvió a tener el suyo, aparte de Operaciones). Cada uno se
  // gobierna con su propio permiso (OPERACIONES y CUSTODIAS). Las direcciones viejas /operaciones/viajes redirigen a /custodias/viajes.
  const enOperaciones = (ruta: string) => ruta.startsWith('/operaciones');
  const enCustodias = (ruta: string) => ruta === '/custodias' || ruta.startsWith('/custodias/');
  const [operacionesOpen, setOperacionesOpen] = useState(() => enOperaciones(location.pathname));
  const [custodiasOpen, setCustodiasOpen] = useState(() => enCustodias(location.pathname));
  const [bitacoraOpen, setBitacoraOpen] = useState(false);

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => { if (enOperaciones(location.pathname)) setOperacionesOpen(true); }, [location.pathname]);
  useEffect(() => { if (enCustodias(location.pathname)) setCustodiasOpen(true); }, [location.pathname]);
  useEffect(() => { if (location.pathname.startsWith('/contratacion-publica')) setContratacionPublicaOpen(true); }, [location.pathname]);

  // Bitácora del equipo: qué ve esta persona en el menú depende de si su empresa la tiene encendida y de si a
  // ella le activaron la hoja o puede activar hojas. Se vuelve a pedir al entrar a las pantallas de la bitácora
  // (ahí es donde cambia), no en cada navegación.
  const bitacoraEnEmpresa = !isSuperAdmin && sections.includes('BITACORA');
  const enBitacora = location.pathname.startsWith('/bitacora');
  const [bitacora, setBitacora] = useState<EstadoBitacora | null>(null);
  useEffect(() => {
    if (!bitacoraEnEmpresa) {
      setBitacora(null);
      return;
    }
    let vigente = true;
    getBitacoraEstado()
      .then((e) => vigente && setBitacora(e))
      .catch(() => vigente && setBitacora(null));
    return () => {
      vigente = false;
    };
  }, [bitacoraEnEmpresa, enBitacora]);
  // Quien llega a una pantalla de la Bitácora (por un aviso de la campana, por ejemplo) la ve abierta en el menú.
  useEffect(() => { if (enBitacora) setBitacoraOpen(true); }, [enBitacora]);

  // Alarmas de Custodias sin atender: la insignia de «Monitoreo». Las lee el componente global de la alarma.
  const monitoreo = useMonitoreo();
  const alarmasSinAtender = agruparAlertas(alarmasAbiertas(monitoreo.datos)).length;

  const handleLogout = () => {
    removeToken();
    localStorage.removeItem('company_theme');
    navigate('/login');
  };

  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/');
  const isPersonalActive = location.pathname.startsWith('/rrhh');
  const isVentasActive = location.pathname.startsWith('/ventas');
  const isCacaoActive = location.pathname.startsWith('/cacao');
  const isContabilidadActive = location.pathname.startsWith('/contabilidad');
  const isSistemasActive = location.pathname.startsWith('/sistemas');
  const isContratacionPublicaActive = location.pathname.startsWith('/contratacion-publica');
  const isOperacionesActive = enOperaciones(location.pathname);
  const isCustodiasActive = enCustodias(location.pathname);
  const isBitacoraActive = location.pathname.startsWith('/bitacora');

  // Báscula de Cacao (2026-12-22): empleado de una empresa con Cacao que ve Cacao pero no maneja dinero
  // (sin CACAO_PAGOS) y no tiene ningún otro módulo de trabajo. Para esa persona «Proyectos» solo sumaba ruido al
  // menú (su día es Recepciones); se oculta la ENTRADA del menú, la pantalla y la ruta /projects siguen igual y
  // sus tareas se siguen viendo en Inicio. Quien tenga otro módulo (Ventas, Contabilidad…) o sea admin/gerente
  // sigue viendo «Proyectos».
  const OTROS_MODULOS_DE_TRABAJO = ['RRHH', 'CONTABILIDAD', 'VENTAS', 'OPERACIONES', 'CUSTODIAS', 'CONTRATACION_PUBLICA', 'SISTEMAS', 'MARKETING', 'GERENCIA'];
  const esBasculaCacao = !isSuperAdmin && user?.role === 'EMPLOYEE' && tieneModulo('CACAO') && canView('CACAO')
    && !canView('CACAO_PAGOS') && !OTROS_MODULOS_DE_TRABAJO.some((s) => canView(s));

  const navItems = [
    { label: 'Inicio', path: '/dashboard', icon: '⌂', show: true },
    // Buzón y Encuestas las asigna el super administrador a cada empresa; si las tiene, las ve toda su gente.
    { label: 'Buzón de Quejas y Sugerencias', path: '/rrhh/quejas', icon: '📮', show: canView('QUEJAS') },
    { label: 'Encuestas', path: '/rrhh/encuestas', icon: '📝', show: canView('ENCUESTAS') },
    { label: 'Proyectos', path: '/projects', icon: '📁', show: canView('PROJECTS') && !esBasculaCacao },
    { label: 'Administración', path: '/admin', icon: '👥', show: canView('ADMIN') },
    { label: 'Empresas', path: '/admin/companies', icon: '🏢', show: isSuperAdmin && canView('COMPANIES') },
    { label: 'Mi Empresa', path: '/admin/company-settings', icon: '🎨', show: !isSuperAdmin && canView('COMPANY_SETTINGS') },
    { label: 'Permisos', path: '/admin/permissions', icon: '🔐', show: isSuperAdmin },
    { label: 'Permisos Usuarios', path: '/admin/user-permissions', icon: '🔑', show: !isSuperAdmin && canView('ADMIN') },
  ];

  // Se marca UN solo ítem: el de la ruta más específica. «Administración» (/admin) es prefijo de
  // /admin/user-permissions, /admin/companies…, y sin esto quedaba marcada junto con su hermano
  // (mismo problema que ya estaba resuelto en los submenús, ver renderSubItems).
  const itemsVisibles = navItems.filter((item) => item.show);
  const rutaPrincipalActiva = itemsVisibles
    .filter((i) => isActive(i.path))
    .reduce<string | null>((best, i) => (best === null || i.path.length > best.length ? i.path : best), null);

  // Bitácora (2026-10-27): módulo propio con submenú. Por defecto NADIE tiene hoja, y cada persona ve solo lo
  // suyo: «Dashboard» (métricas) y «Actividad del día» (el detalle de un día) solo quien tenga fila de permiso
  // con «Ver» (sección cerrada por defecto), «Mi hoja del día» quien la tiene o la tuvo activada, y
  // «Configuración» los administradores y gerentes. Si no le toca ninguna, el módulo no aparece.
  const verBitacoraDelEquipo = bitacoraEnEmpresa && !!permissions['BITACORA']?.canView;
  const bitacoraItems: SubItem[] = [
    ...(verBitacoraDelEquipo
      ? [
          { label: 'Dashboard', path: '/bitacora', icon: '📊' },
          { label: 'Actividad del día', path: '/bitacora/actividad', icon: '📅' },
        ]
      : []),
    ...(bitacora?.registrada ? [{ label: 'Mi hoja del día', path: '/bitacora/mi-hoja', icon: '🗒️' }] : []),
    ...(bitacora?.puedeAdministrar
      ? [{ label: 'Configuración', path: '/bitacora/configuracion', icon: '⚙️', separadorAntes: true }]
      : []),
  ];

  const personalMainItems = [
    { label: 'Dashboard', path: '/rrhh', icon: '📊' },
    { label: 'Reclutamiento', path: '/rrhh/reclutamiento', icon: '🎯' },
    { label: 'Personal Administrativo', path: '/rrhh/administrativo', icon: '📋' },
    { label: 'Capacitaciones', path: '/rrhh/capacitaciones', icon: '🎓' },
    { label: 'Gestión de Quejas y Sugerencias', path: '/rrhh/quejas/gestion', icon: '📮' },
    { label: 'Gestión de Encuestas', path: '/rrhh/encuestas/gestion', icon: '📝' },
  ];

  const custodiosItems = [
    { label: 'Listado de Guardias', path: '/rrhh/guardias', icon: '👮' },
    { label: 'Contratos', path: '/rrhh/contracts', icon: '📄' },
    { label: 'Entidades y Requisitos', path: '/rrhh/entidades', icon: '🏢' },
    { label: 'Cumplimiento', path: '/rrhh/cumplimiento', icon: '📊' },
    { label: 'Historial', path: '/rrhh/historial', icon: '🔄' },
  ];

  // "Bitácoras" (plantillas de texto libre para dejar constancia de permisos,
  // novedades y respuestas administrativas por guardia) se quitaron del menú
  // a pedido del cliente: no se estaban usando. Se eliminaron por completo el
  // 2026-09-22 (código y tablas, ver .agents/modules/recursos-humanos.md
  // punto 16a).

  // Ventas/CRM: Dashboard, Posibles clientes, Oportunidades, Directorio, Contratos, Documentación y Configuración están activos.
  // Desde 2026-10-16 los nombres de pantalla son los que conoce Ventas desde Zoho
  // (Leads -> Posibles clientes, Clientes -> Directorio; Documentación se queda
  // igual). Las URLs NO cambiaron (/ventas/leads, /ventas/clientes,
  // /ventas/documentacion): hay notificaciones guardadas que apuntan a ellas.
  // Planificación y Campo está activa desde 2026-10-23 (ver PLANIFICACION_Y_CAMPO_ACTIVA arriba).
  // «Reportes» se quitó del menú (2026-10-08): sus cifras de visitas viven en la pestaña
  // «Resultados» de VisitasPage y el embudo de marketing, en el Dashboard. Tampoco las conoce el
  // asistente de IA (system-guide.util.ts / ai.processor.ts). Al reactivar uno, hay que
  // devolverle la ruta en App.tsx, quitar `disabled` aquí y explicarlo en la guía del asistente.
  // Agrupado «por etapa de la venta» (2026-10-20, opción A elegida por la usuaria): Captar ->
  // Negociar -> Cerrar. Directorio y Configuración no son una etapa: van al final, bajo una línea.
  // `grupo` pinta un título (no clicable) antes del ítem; `separadorAntes` una línea.
  const ventasItems: SubItem[] = [
    { label: 'Dashboard', path: '/ventas', icon: '📊' },
    { label: 'Posibles clientes', path: '/ventas/leads', icon: '📥', grupo: 'Captar' },
    { label: 'Conversaciones', path: '/ventas/conversaciones', icon: '💬' },
    { label: 'Oportunidades', path: '/ventas/oportunidades', icon: '🎯', grupo: 'Negociar' },
    { label: 'Planificación y Campo', path: '/ventas/visitas', icon: '📍', disabled: !PLANIFICACION_Y_CAMPO_ACTIVA },
    { label: 'Cotizador', path: '/ventas/cotizador', icon: '🧾' },
    { label: 'Contratos', path: '/ventas/contratos', icon: '📑', grupo: 'Cerrar' },
    { label: 'Documentación', path: '/ventas/documentacion', icon: '📄' },
    { label: 'Directorio', path: '/ventas/clientes', icon: '👤', separadorAntes: true },
    { label: 'Configuración', path: '/ventas/configuracion', icon: '⚙️' },
  ];

  // Cacao: el Dashboard va primero (regla de todos los módulos) y luego tres grupos en el orden en que fluye el
  // negocio: Acopio (lo que entra y se guarda), Pagos a proveedores (el dinero que se paga) y Ventas (lo que se
  // vende y se cobra). Reportes, Configuración y Guía van al final. Desde 2026-12-18 el dinero tiene su propio
  // permiso (CACAO_PAGOS): quien solo tiene CACAO ve Acopio y Ventas sin pagos ni cobros. Las URLs no cambiaron;
  // «Lotes» ya muestra el inventario y el kárdex de cada lote.
  const pagosCacao = canView('CACAO_PAGOS');
  const cacaoItems: SubItem[] = [
    { label: 'Dashboard', path: '/cacao', icon: '📊' },
    { label: 'Proveedores', path: '/cacao/suppliers', icon: '🤝', grupo: 'Acopio' },
    { label: 'Recepciones', path: '/cacao/receptions', icon: '🚚' },
    { label: 'Lotes e inventario', path: '/cacao/lots', icon: '📦' },
    ...(pagosCacao
      ? [
          { label: 'Liquidaciones', path: '/cacao/settlements', icon: '🧾', grupo: 'Pagos a proveedores' },
          { label: 'Anticipos', path: '/cacao/anticipos', icon: '🪙' },
          { label: 'Cuentas por pagar', path: '/cacao/payables', icon: '📤' },
          { label: 'Fijaciones de precio', path: '/cacao/price-fixings', icon: '💲' },
        ]
      : []),
    // Clientes (RUC, correo, teléfono), Embarques y Configuración son del permiso de dinero: quien opera la báscula no los ve.
    ...(pagosCacao
      ? [
          { label: 'Clientes', path: '/cacao/clients', icon: '🏢', grupo: 'Ventas' },
          { label: 'Embarques', path: '/cacao/shipments', icon: '🚢' },
          { label: 'Cuentas por cobrar', path: '/cacao/receivables', icon: '💵' },
        ]
      : []),
    { label: 'Reportes', path: '/cacao/reportes', icon: '📈', separadorAntes: true },
    ...(pagosCacao ? [{ label: 'Configuración', path: '/cacao/configuracion', icon: '⚙️' }] : []),
    { label: 'Guía del módulo', path: '/cacao/guia', icon: '📖' },
  ];

  // Contabilidad (2026-11-16): el dinero de las custodias, con su propio permiso. Por ahora solo cubre eso.
  const contabilidadItemsTodos: SubItem[] = [
    { label: 'Dashboard', path: '/contabilidad', icon: '📊' },
    // Grupos del submenú (2026-12-10): títulos pequeños con el `grupo` genérico de los ítems.
    { label: 'Facturas', path: '/contabilidad/facturas', icon: '🧾', grupo: 'Facturación y cobro' },
    { label: 'Cobros', path: '/contabilidad/cobros', icon: '🏦' },
    { label: 'Conciliación bancaria', path: '/contabilidad/conciliacion', icon: '⚖️' },
    { label: 'Pagos', path: '/contabilidad/pagos', icon: '💰', grupo: 'Pagos y gastos' },
    { label: 'Gastos', path: '/contabilidad/gastos', icon: '🧮' },
    { label: 'Proveedores', path: '/contabilidad/proveedores', icon: '🚚' },
    { label: 'Caja chica', path: '/contabilidad/caja-chica', icon: '👛' },
    { label: 'Plan de cuentas', path: '/contabilidad/plan-cuentas', icon: '📒', grupo: 'Contabilidad general' },
    { label: 'Configuración', path: '/contabilidad/configuracion', icon: '⚙️', separadorAntes: true },
  ];
  // Contabilidad la puede usar una empresa que no es de seguridad (p. ej. una acopiadora, 2026-12-18): «Pagos» son los
  // pagos de custodia (chofer y custodios por viaje), así que solo sale si la empresa tiene Custodias. Para Gemeseg no cambia nada.
  // Si se quita el ítem que abría un grupo, el título pasa al siguiente para que el grupo no desaparezca.
  const contabilidadSubItems: SubItem[] = (() => {
    if (tieneModulo('CUSTODIAS')) return contabilidadItemsTodos;
    const salida: SubItem[] = [];
    let grupoPendiente: string | undefined;
    for (const item of contabilidadItemsTodos) {
      if (item.path === '/contabilidad/pagos') { grupoPendiente = item.grupo; continue; }
      salida.push(grupoPendiente && !item.grupo ? { ...item, grupo: grupoPendiente } : item);
      grupoPendiente = undefined;
    }
    return salida;
  })();

  // Contratación Pública: Entidades con sus entregas de documentos y su Configuración (campos de la
  // entidad y carpeta de Drive). Informes y Textos Institucionales siguen ocultos (ver
  // CP_MOSTRAR_SUBMODULOS_OCULTOS en App.tsx). Contratos, Horarios y Bitácoras pasaron a Operaciones (2026-11-05).
  const contratacionPublicaItems = [
    // Dashboard primero, como en los demás módulos (2026-11-18).
    { label: 'Dashboard', path: '/contratacion-publica', icon: '📊' },
    // Orden según el flujo de trabajo (2026-12-09): primero con quién y bajo qué contrato se trabaja, luego los
    // documentos del mes (se entregan y después se aprueban). «Entidades» incluye públicas y privadas (antes se
    // llamaba «Entidades Públicas»; la URL y las claves no cambian).
    { label: 'Entidades', path: '/contratacion-publica/entidades', icon: '🏛️', grupo: 'Clientes' },
    // Contratos con sus puestos y turnos (2026-11-16): Contratación Pública los crea y Operaciones ve lo mismo.
    { label: 'Contratos', path: '/contratacion-publica/contratos', icon: '📑' },
    { label: 'Por entregar', path: '/contratacion-publica/mis-documentos', icon: '📥', grupo: 'Documentos del mes' },
    // Solo el personal de Contratación Pública aprueba; el resto tiene "Por entregar".
    ...(canWrite('CONTRATACION_PUBLICA')
      ? [{ label: 'Por aprobar', path: '/contratacion-publica/por-revisar', icon: '🔎' }]
      : []),
    { label: 'Configuración', path: '/contratacion-publica/configuracion', icon: '⚙️', separadorAntes: true },
  ];

  // Operaciones (2026-11-05): lo que hacen los guardias en cada puesto. El Resumen va primero, como en los demás módulos.
  // Custodias (viajes, su resumen y su configuración) tiene su PROPIO menú y su PROPIO permiso (CUSTODIAS).
  const verOperaciones = canView('OPERACIONES');
  const verCustodias = canView('CUSTODIAS');
  const inicioOperaciones = '/operaciones';
  const inicioCustodias = '/custodias';
  const operacionesItems: SubItem[] = [
    ...(verOperaciones
      ? [
          { label: 'Resumen', path: '/operaciones', icon: '📊' },
          { label: 'Entidades', path: '/operaciones/entidades', icon: '🏛️', grupo: 'Puestos y horarios' },
          { label: 'Contratos', path: '/operaciones/contratos', icon: '📑' },
          { label: 'Horarios', path: '/operaciones/horarios', icon: '🗓️' },
          { label: 'Bitácoras', path: '/operaciones/bitacoras', icon: '📒', grupo: 'Seguimiento' },
          { label: 'Supervisión', path: '/operaciones/supervision', icon: '🧭' },
          { label: 'Inventario', path: '/operaciones/inventario', icon: '🎒', grupo: 'Armas y dotación' },
          // Los guardias se ven desde Operaciones (fecha de ingreso y estado se pueden corregir); la ficha completa sigue en Recursos Humanos.
          { label: 'Guardias', path: '/operaciones/guardias', icon: '👮', grupo: 'Personal' },
          { label: 'Configuración', path: '/operaciones/configuracion', icon: '⚙️', separadorAntes: true },
        ]
      : []),
  ];

  // Custodias: escoltas de carga. «Procedimientos» está oculto hasta que exista la pantalla (PROCEDIMIENTOS_LISTO).
  const custodiasItems: SubItem[] = [
    ...(verCustodias
      ? [
          { label: 'Resumen', path: '/custodias', icon: '📊' },
          { label: 'Viajes', path: '/custodias/viajes', icon: '🚚' },
          // La insignia cuenta las alarmas sin atender (las lee MonitoreoGlobal; sin lectura activa no hay número).
          { label: 'Monitoreo', path: '/custodias/monitoreo', icon: '📡', insignia: alarmasSinAtender },
          // Solo los clientes de custodias (agregados aquí, con viajes o llegados de Ventas), no el Directorio completo.
          { label: 'Clientes', path: '/custodias/clientes', icon: '🤝' },
          ...(PROCEDIMIENTOS_LISTO ? [{ label: 'Procedimientos', path: '/custodias/procedimientos', icon: '📘' }] : []),
          // Los guardias son lo único que comparten Custodias y Operaciones: misma pantalla, abierta desde este menú.
          { label: 'Guardias', path: '/custodias/guardias', icon: '👮' },
          { label: 'Configuración', path: '/custodias/configuracion', icon: '⚙️', separadorAntes: true },
        ]
      : []),
  ];

  // La pestaña «Oficina» de Agentes la ve también el administrador de empresa y el gerente (MANAGER) aunque no
  // tengan la sección SISTEMAS: a ellos el bloque Sistemas les muestra solo «Agentes». Mismo criterio que OficinaRoute (App.tsx).
  const verSistemas = canView('SISTEMAS');
  const verOficina = verSistemas || user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const sistemasInicio = verSistemas ? '/sistemas/dashboard' : '/sistemas/agentes';
  const sistemasSubItems: SubItem[] = [
    ...(verOficina && !verSistemas ? [{ label: 'Agentes', path: '/sistemas/agentes', icon: '🤖' }] : []),
    ...(verSistemas
      ? [
          { label: 'Dashboard', path: '/sistemas/dashboard', icon: '📊' },
          { label: 'Herramientas', path: '/sistemas/herramientas', icon: '🔧' },
          { label: 'Agentes', path: '/sistemas/agentes', icon: '🤖' },
          { label: 'Mejora continua', path: '/sistemas/mejora-continua', icon: '🔄' },
          { label: 'Base de Conocimiento', path: '/sistemas/base-conocimiento', icon: '📚' },
          { label: 'Soporte Técnico', path: '/sistemas/soporte', icon: '🛠️' },
          { label: 'Novedades', path: '/sistemas/novedades', icon: '📣' },
        ]
      : []),
  ];

  // Gerencia (2026-12-15): un solo submódulo, «Dashboard» (evolución mes a mes de los demás módulos). Lo gobierna el permiso GERENCIA.
  const gerenciaSubItems: SubItem[] = [{ label: 'Dashboard', path: '/gerencia', icon: '📊' }];

  const marketingSubItems: SubItem[] = [
    { label: 'Inicio', path: '/marketing', icon: '📊' },
    { label: 'Campañas', path: '/marketing/campanias', icon: '✨' },
    { label: 'Calendario', path: '/marketing/calendario', icon: '📅' },
    { label: 'Radar de competencia', path: '/marketing/radar', icon: '📡' },
    { label: 'Biblioteca', path: '/marketing/biblioteca', icon: '📚' },
    { label: 'Integraciones', path: '/marketing/integraciones', icon: '🔌' },
    { label: 'Configuración', path: '/marketing/configuracion', icon: '⚙️', separadorAntes: true },
  ];

  // Dentro de un submenú se marca UN solo ítem: el de la ruta más específica. Sin esto,
  // «Dashboard» (/ventas) quedaba marcado también en /ventas/leads, porque es prefijo de ella;
  // lo mismo pasaba con «Lista de Operaciones» (/custodias) y sus hermanas.
  const renderSubItems = (items: SubItem[], depth: number = 0, plegables: boolean = false) => {
    const activePath = items
      .filter((i) => isActive(i.path))
      .reduce<string | null>((best, i) => (best === null || i.path.length > best.length ? i.path : best), null);
    // Grupo de cada ítem (para los menús plegables): el último título visto; un separador cierra el grupo.
    const grupoDe = new Map<string, string | null>();
    let grupoActual: string | null = null;
    for (const it of items) {
      if (it.separadorAntes) grupoActual = null;
      if (it.grupo) grupoActual = it.grupo;
      grupoDe.set(it.path, grupoActual);
    }
    // Pantalla bloqueada, sin acceso o que no existe (ningún ítem del menú le corresponde; el Dashboard solo la cubre por prefijo): el
    // primer grupo —Acopio— queda abierto en vez de plegarse todos. En una pantalla real (aunque no sea de un grupo) todo sigue igual.
    const primerGrupo = items.find((i) => i.grupo)?.grupo;
    const sinPantalla = activePath === null || (activePath === items[0]?.path && location.pathname !== activePath);
    const abierto = (g: string) => gruposAbiertos[g] ?? (sinPantalla ? g === primerGrupo : items.some((i) => i.path === activePath && grupoDe.get(i.path) === g));
    return items.map((child) => {
      const g = grupoDe.get(child.path) ?? null;
      const plegado = plegables && g !== null && !abierto(g);
      return (
      <Fragment key={child.path}>
      {child.separadorAntes && <div className="sidebar-sub-separador" role="separator" />}
      {child.grupo && (plegables ? (
        <button
          type="button"
          className="sidebar-sub-grupo sidebar-sub-grupo-btn"
          aria-expanded={abierto(child.grupo)}
          onClick={() => alternarGrupo(child.grupo as string, abierto(child.grupo as string))}
        >
          <span>{child.grupo}</span>
          <span className="sidebar-sub-grupo-flecha" aria-hidden="true">{abierto(child.grupo) ? '▾' : '▸'}</span>
        </button>
      ) : <div className="sidebar-sub-grupo" role="presentation">{child.grupo}</div>)}
      {!plegado && <button
        className={`sidebar-link sidebar-link-sub ${child.path === activePath ? 'sidebar-link-active' : ''}`}
        onClick={child.disabled ? undefined : () => navigate(child.path)}
        disabled={child.disabled}
        aria-disabled={child.disabled}
        title={child.disabled ? 'Próximamente' : undefined}
        style={{
          fontSize: '0.82rem',
          padding: `7px 6px 7px ${16 + depth * 16}px`,
          ...(child.disabled ? { opacity: 0.45, cursor: 'not-allowed' } : {}),
        }}
      >
        <span className="sidebar-icon" style={{ fontSize: '0.85rem' }}>{child.icon}</span>
        <span className="sidebar-label">{child.label}</span>
        {!!child.insignia && child.insignia > 0 && (
          <span className="sidebar-insignia" role="status" aria-label={`${child.insignia} sin atender`}>{child.insignia > 99 ? '99+' : child.insignia}</span>
        )}
      </button>}
      </Fragment>
      );
    });
  };

  return (
    <>
      {/* Con el cajon abierto el boton taparia el logo; cerrar se hace
          tocando el fondo o navegando. */}
      {!mobileOpen && (
        <button
          className="sidebar-fab"
          onClick={() => setMobileOpen(true)}
          aria-label="Abrir menu"
        >
          ☰
        </button>
      )}
      {mobileOpen && (
        <button
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-label="Cerrar menu"
        />
      )}
    <aside className={`sidebar ${collapsed ? 'sidebar-collapsed' : ''} ${mobileOpen ? 'sidebar-mobile-open' : ''}`}>
      <div className="sidebar-header">
        {!collapsed && (
          <div className="sidebar-brand" onClick={() => navigate('/dashboard')}>
            {theme.logoUrl && (
              <img
                src={theme.logoUrl}
                alt={theme.name}
                className="sidebar-logo-img"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            )}
          </div>
        )}
        <button className="sidebar-toggle" onClick={() => setCollapsed(!collapsed)} title={collapsed ? 'Expandir' : 'Contraer'}>
          {collapsed ? '»' : '«'}
        </button>
      </div>

      <nav className="sidebar-nav">
        {permError && !collapsed && (
          <div className="sidebar-perm-error" role="alert">
            No se pudieron cargar todos tus módulos.
            <button type="button" onClick={() => reloadPerms()}>Reintentar</button>
          </div>
        )}
        {itemsVisibles.map(item => (
          <button
            key={item.path}
            className={`sidebar-link ${item.path === rutaPrincipalActiva ? 'sidebar-link-active' : ''}`}
            onClick={() => navigate(item.path)}
            title={collapsed ? item.label : undefined}
          >
            <span className="sidebar-icon">{item.icon}</span>
            {!collapsed && <span className="sidebar-label">{item.label}</span>}
          </button>
        ))}

        {canView('GERENCIA') && (
          <>
            <button
              className={`sidebar-link ${location.pathname.startsWith('/gerencia') ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate('/gerencia');
                } else {
                  setGerenciaOpen(!gerenciaOpen);
                  if (!gerenciaOpen) navigate('/gerencia');
                }
              }}
              title={collapsed ? 'Gerencia' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">📈</span>
                {!collapsed && <span className="sidebar-label">Gerencia</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: gerenciaOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>▶</span>
              )}
            </button>
            {!collapsed && gerenciaOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(gerenciaSubItems)}
              </div>
            )}
          </>
        )}

        {canView('RRHH') && (
          <>
            <button
              className={`sidebar-link ${isPersonalActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate('/rrhh');
                } else {
                  setPersonalOpen(!personalOpen);
                  if (!personalOpen) navigate('/rrhh');
                }
              }}
              title={collapsed ? 'Recursos Humanos' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">👤</span>
                {!collapsed && <span className="sidebar-label">Recursos Humanos</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: personalOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && personalOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(personalMainItems)}

                <button
                  className={`sidebar-link sidebar-link-sub ${custodiosItems.some(i => isActive(i.path)) ? 'sidebar-link-active' : ''}`}
                  onClick={() => setCustodiosOpen(!custodiosOpen)}
                  style={{ fontSize: '0.82rem', padding: '7px 12px 7px 16px', justifyContent: 'space-between' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span className="sidebar-icon" style={{ fontSize: '0.85rem' }}>🛡️</span>
                    <span className="sidebar-label">Guardias</span>
                  </span>
                  <span style={{ fontSize: '0.65rem', transition: 'transform 0.2s', transform: custodiosOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                    ▶
                  </span>
                </button>
                {custodiosOpen && renderSubItems(custodiosItems, 1)}
                {/* Los avisos de vencimientos, el correo de envío y los requisitos generales viven aquí (2026-10-30). */}
                {renderSubItems([{ label: 'Configuración', path: '/rrhh/configuracion', icon: '⚙️', separadorAntes: true }])}
              </div>
            )}
          </>
        )}

        {canView('CONTABILIDAD') && (
          <>
            <button
              className={`sidebar-link ${isContabilidadActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate('/contabilidad');
                } else {
                  setContabilidadOpen(!contabilidadOpen);
                  if (!contabilidadOpen) navigate('/contabilidad');
                }
              }}
              title={collapsed ? 'Contabilidad' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">🧾</span>
                {!collapsed && <span className="sidebar-label">Contabilidad</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: contabilidadOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && contabilidadOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(contabilidadSubItems)}
              </div>
            )}
          </>
        )}

        {canView('VENTAS') && (
          <>
            <button
              className={`sidebar-link ${isVentasActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate('/ventas/clientes');
                } else {
                  setVentasOpen(!ventasOpen);
                }
              }}
              title={collapsed ? 'Ventas' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">💼</span>
                {!collapsed && <span className="sidebar-label">Ventas y CRM</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: ventasOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && ventasOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(ventasItems)}
              </div>
            )}
          </>
        )}

        {canView('CACAO') && (
          <>
            <button
              className={`sidebar-link ${isCacaoActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate('/cacao');
                } else {
                  setCacaoOpen(!cacaoOpen);
                  if (!cacaoOpen) navigate('/cacao');
                }
              }}
              title={collapsed ? 'Cacao' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">🫘</span>
                {!collapsed && <span className="sidebar-label">Cacao</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: cacaoOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && cacaoOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(cacaoItems, 0, true)}
              </div>
            )}
          </>
        )}

        {verOperaciones && (
          <>
            <button
              className={`sidebar-link ${isOperacionesActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate(inicioOperaciones);
                } else {
                  setOperacionesOpen(!operacionesOpen);
                  if (!operacionesOpen) navigate(inicioOperaciones);
                }
              }}
              title={collapsed ? 'Operaciones' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">🗂️</span>
                {!collapsed && <span className="sidebar-label">Operaciones</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: operacionesOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && operacionesOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(operacionesItems)}
              </div>
            )}
          </>
        )}

        {verCustodias && (
          <>
            <button
              className={`sidebar-link ${isCustodiasActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate(inicioCustodias);
                } else {
                  setCustodiasOpen(!custodiasOpen);
                  if (!custodiasOpen) navigate(inicioCustodias);
                }
              }}
              title={collapsed ? 'Custodias' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">🛡️</span>
                {!collapsed && <span className="sidebar-label">Custodias</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: custodiasOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && custodiasOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(custodiasItems)}
              </div>
            )}
          </>
        )}

        {canView('CONTRATACION_PUBLICA') && (
          <>
            <button
              className={`sidebar-link ${isContratacionPublicaActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate('/contratacion-publica');
                } else {
                  setContratacionPublicaOpen(!contratacionPublicaOpen);
                  if (!contratacionPublicaOpen) navigate('/contratacion-publica');
                }
              }}
              title={collapsed ? 'Contratación Pública' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">🏛️</span>
                {!collapsed && <span className="sidebar-label">Contratación Pública</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: contratacionPublicaOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && contratacionPublicaOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(contratacionPublicaItems)}
              </div>
            )}
          </>
        )}

        {verOficina && (
          <>
            <button
              className={`sidebar-link ${isSistemasActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate(sistemasInicio);
                } else {
                  setSistemasOpen(!sistemasOpen);
                  if (!sistemasOpen) navigate(sistemasInicio);
                }
              }}
              title={collapsed ? 'Sistemas' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">🛠️</span>
                {!collapsed && <span className="sidebar-label">Sistemas</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: sistemasOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && sistemasOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(sistemasSubItems)}
              </div>
            )}
          </>
        )}

        {canView('MARKETING') && (
          <>
            <button
              className={`sidebar-link ${marketingSubItems.some((i) => isActive(i.path)) ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate('/marketing');
                } else {
                  setMarketingOpen(!marketingOpen);
                  if (!marketingOpen) navigate('/marketing');
                }
              }}
              title={collapsed ? 'Marketing' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">📣</span>
                {!collapsed && <span className="sidebar-label">Marketing</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: marketingOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>▶</span>
              )}
            </button>
            {!collapsed && marketingOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(marketingSubItems)}
              </div>
            )}
          </>
        )}

        {bitacoraItems.length > 0 && (
          <>
            <button
              className={`sidebar-link ${isBitacoraActive ? 'sidebar-link-active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  navigate(bitacoraItems[0].path);
                } else {
                  setBitacoraOpen(!bitacoraOpen);
                  if (!bitacoraOpen && !isBitacoraActive) navigate(bitacoraItems[0].path);
                }
              }}
              title={collapsed ? 'Bitácora' : undefined}
              style={{ justifyContent: 'space-between' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="sidebar-icon">🧭</span>
                {!collapsed && <span className="sidebar-label">Bitácora</span>}
              </span>
              {!collapsed && (
                <span style={{ fontSize: '0.7rem', transition: 'transform 0.2s', transform: bitacoraOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                  ▶
                </span>
              )}
            </button>

            {!collapsed && bitacoraOpen && (
              <div style={{ marginLeft: '12px', borderLeft: '2px solid #e2e8f0', paddingLeft: '0' }}>
                {renderSubItems(bitacoraItems)}
              </div>
            )}
          </>
        )}
      </nav>

      <div className="sidebar-footer">
        {!collapsed && user && (
          <div className="sidebar-user" onClick={() => navigate('/profile')}>
            <div className="sidebar-avatar">{user.fullName.charAt(0)}</div>
            <div className="sidebar-user-info">
              <div className="sidebar-user-name" title={user.fullName}>{user.fullName}</div>
              {/* El CARGO de la persona, no su rol del sistema. "EMPLOYEE"
                   debajo del nombre no le decía nada a nadie. Si todavía no
                   tiene cargo cargado se muestra el correo, que al menos
                   sirve para saber con qué cuenta se entró. */}
              <div className="sidebar-user-role" title={user.email}>{user.position || user.email}</div>
            </div>
          </div>
        )}
        <button className="sidebar-logout" onClick={handleLogout} title="Cerrar sesión">
          <span className="sidebar-icon">⏻</span>
          {!collapsed && <span className="sidebar-label">Salir</span>}
        </button>
      </div>
    </aside>
    </>
  );
}
