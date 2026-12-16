import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePerm } from '../../contexts/PermissionsContext';
import { useSidebar } from '../../contexts/SidebarContext';
import { useConsolaCustodias } from '../../hooks/useConsolaCustodias';
import {
  alarmasAbiertas, reactivarAlarma, registrarLecturaMonitoreo, silenciarAlarma, useMonitoreo,
} from '../../services/monitoreo.store';
import { desbloquearSonido, detenerAlarma, iniciarAlarma, useEstadoSonido } from '../../utils/alertaSonora';
import AlertaOverlay from './AlertaOverlay';
import AtenderGrupoModal from './monitoreo/AtenderGrupoModal';
import { agruparAlertas, type GrupoAlerta } from './monitoreo/agruparAlertas';
import SoloAdminDialog from '../common/SoloAdminDialog';
import '../../styles/custodiaMonitoreo.css';

const SILENCIO_MS = 5 * 60_000;

// Qué alarmas (grupos: una por viaje y marcación perdida, no por reaviso) ya vio la oficina y si dejó el aviso en la franja: se guardan en la sesión del navegador para que cambiar
// de pantalla (o recargar) no vuelva a abrir el aviso grande. Solo una alarma NUEVA lo abre otra vez.
const CLAVE_VISTAS = 'custodias.alarma.gruposVistos';
const CLAVE_MINIMIZADA = 'custodias.alarma.minimizada';

function leerVistas(): Set<string> {
  try {
    const crudo = JSON.parse(sessionStorage.getItem(CLAVE_VISTAS) ?? '[]') as unknown;
    return new Set(Array.isArray(crudo) ? crudo.filter((n): n is string => typeof n === 'string') : []);
  } catch {
    return new Set();
  }
}
function guardarVistas(v: Set<string>) {
  try { sessionStorage.setItem(CLAVE_VISTAS, JSON.stringify([...v])); } catch { /* sin almacenamiento: queda en memoria */ }
}
function leerMinimizada(): boolean {
  try { return sessionStorage.getItem(CLAVE_MINIMIZADA) === '1'; } catch { return false; }
}
function guardarMinimizada(v: boolean) {
  try {
    if (v) sessionStorage.setItem(CLAVE_MINIMIZADA, '1');
    else sessionStorage.removeItem(CLAVE_MINIMIZADA);
  } catch { /* igual que arriba */ }
}

function MonitoreoGlobalActivo({ puedeEscribir }: { puedeEscribir: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { collapsed } = useSidebar();
  const enMonitoreo = pathname === '/custodias/monitoreo';

  // Lectura cada 30 s con la pestaña a la vista (la pantalla de Monitoreo pide cada 15 s y manda la más rápida).
  useEffect(() => registrarLecturaMonitoreo(30_000), []);

  const { datos, silenciadaHasta } = useMonitoreo();
  const alarmas = useMemo(() => alarmasAbiertas(datos), [datos]);
  const grupos = useMemo(() => agruparAlertas(alarmas), [alarmas]);
  const sonido = useEstadoSonido();
  const [, repintar] = useState(0);
  const [minimizada, setMinimizadaEstado] = useState(leerMinimizada);
  const vistas = useRef<Set<string>>(leerVistas());
  const [atendiendo, setAtendiendo] = useState<GrupoAlerta | null>(null);
  const [sinPermiso, setSinPermiso] = useState(false);

  // Cuando termina el silencio, la sirena vuelve sola.
  useEffect(() => {
    const falta = silenciadaHasta - Date.now();
    if (falta <= 0) return;
    const t = window.setTimeout(() => repintar((n) => n + 1), falta + 50);
    return () => window.clearTimeout(t);
  }, [silenciadaHasta]);

  const debeSonar = alarmas.length > 0 && silenciadaHasta <= Date.now();
  useEffect(() => {
    if (debeSonar) iniciarAlarma();
    else detenerAlarma();
  }, [debeSonar]);
  useEffect(() => () => detenerAlarma(), []);

  const setMinimizada = (v: boolean) => { guardarMinimizada(v); setMinimizadaEstado(v); };

  // El aviso grande se abre solo con un GRUPO nuevo (otro viaje u otra marcación perdida). Los reavisos del servidor de
  // una marcación ya vista no lo reabren (la sirena sí sigue repitiendo). Dentro de Monitoreo no se abre: la lista ya
  // está a la vista; ese grupo cuenta como visto y, al salir, queda en la franja.
  useEffect(() => {
    if (!datos) return; // aún no hay lectura: no se puede saber qué alarmas hay
    const ids = new Set(grupos.map((g) => g.clave));
    const hayNueva = grupos.some((g) => !vistas.current.has(g.clave));
    // Solo se recuerdan los grupos que siguen abiertos (uno atendido ya no ocupa lugar).
    const siguen = new Set([...vistas.current].filter((id) => ids.has(id)));
    if (hayNueva || siguen.size !== vistas.current.size) {
      vistas.current = new Set([...siguen, ...ids]);
      guardarVistas(vistas.current);
    }
    if (ids.size === 0) { if (minimizada) setMinimizada(false); return; }
    // Estar en Monitoreo ya es haberlas visto: al salir quedan en la franja, no en el aviso grande.
    if (enMonitoreo) { if (!minimizada) setMinimizada(true); } else if (hayNueva) setMinimizada(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, grupos, enMonitoreo]);

  const atender = (a: GrupoAlerta) => (puedeEscribir ? setAtendiendo(a) : setSinPermiso(true));

  return (
    <>
      {alarmas.length > 0 && !enMonitoreo && (
        <AlertaOverlay
          grupos={grupos}
          expandido={!minimizada}
          onExpandir={() => setMinimizada(false)}
          onMinimizar={() => setMinimizada(true)}
          sonido={sonido}
          silenciadaHasta={silenciadaHasta}
          onSilenciar={() => silenciarAlarma(SILENCIO_MS)}
          onReactivar={reactivarAlarma}
          onDesbloquear={desbloquearSonido}
          onAtender={atender}
          izquierdaMenu={collapsed ? 64 : 240}
          onIrAMonitoreo={() => { setMinimizada(true); navigate('/custodias/monitoreo'); }}
        />
      )}
      {atendiendo && <AtenderGrupoModal grupo={atendiendo} onClose={() => setAtendiendo(null)} />}
      {sinPermiso && (
        <div className="monitoreo-capa-modal">
          <SoloAdminDialog accion="atienda esta alerta por ti (o te marque como consola en Custodias → Configuración)" onClose={() => setSinPermiso(false)} />
        </div>
      )}
    </>
  );
}

/**
 * La alarma de la oficina, montada UNA vez en el marco de la app (ProtectedLayout). Solo para quien ve Operaciones
 * dentro de una empresa. Lee el monitoreo cada 30 s (con la pestaña a la vista), hace sonar la sirena mientras haya
 * alarmas sin atender y pinta el aviso rojo (`AlertaOverlay`) en cualquier pantalla de la app menos Monitoreo: grande
 * cuando llega una alarma nueva y, al minimizarlo, como una franja delgada arriba que empuja el contenido.
 */
export default function MonitoreoGlobal() {
  const { canView, canWrite, isSuperAdmin, loading } = usePerm();
  if (loading || isSuperAdmin || !canView('CUSTODIAS')) return null;
  return <MonitoreoGlobalConsola puedeEscribir={canWrite('CUSTODIAS')} />;
}

/** M-086: quien es consola atiende alertas aunque no pueda editar viajes. */
function MonitoreoGlobalConsola({ puedeEscribir }: { puedeEscribir: boolean }) {
  const esConsola = useConsolaCustodias(!puedeEscribir);
  return <MonitoreoGlobalActivo puedeEscribir={puedeEscribir || esConsola} />;
}
