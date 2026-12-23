import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePerm } from '../../contexts/PermissionsContext';
import { useSidebar } from '../../contexts/SidebarContext';
import { useConsolaCustodias } from '../../hooks/useConsolaCustodias';
import { getUser } from '../../services/auth.service';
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

// Qué alarmas (grupos: una por viaje y marcación perdida, no por reaviso) ya atendió con la vista la persona: las que minimizó
// o vio en Monitoreo. Se guardan en el navegador POR PERSONA (localStorage, con su id) y por alarma, así recargar la página,
// cerrar la pestaña o volver mañana no vuelve a tapar la pantalla por una alarma que ya minimizó. Solo una alarma NUEVA y
// distinta (otro viaje u otra marcación perdida) abre el aviso grande otra vez. La sirena, en cambio, sigue sonando mientras
// la alarma no se atienda: minimizar solo cambia lo que se ve, no el sonido.
const claveVistas = () => `custodias.alarma.vistas.${getUser()?.id ?? 'anonimo'}`;

function leerVistas(): Set<string> {
  try {
    const crudo = JSON.parse(localStorage.getItem(claveVistas()) ?? '[]') as unknown;
    return new Set(Array.isArray(crudo) ? crudo.filter((n): n is string => typeof n === 'string') : []);
  } catch {
    return new Set();
  }
}
function guardarVistas(v: Set<string>) {
  try { localStorage.setItem(claveVistas(), JSON.stringify([...v])); } catch { /* sin almacenamiento: queda en memoria */ }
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
  const [vistas, setVistas] = useState<Set<string>>(leerVistas);
  // «Ver detalle» de la franja abre el aviso grande a mano; no se recuerda (es solo para mirar ahora).
  const [abiertaAMano, setAbiertaAMano] = useState(false);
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

  const marcarVistas = (claves: string[]) => {
    setVistas((prev) => {
      if (claves.every((c) => prev.has(c))) return prev;
      const next = new Set([...prev, ...claves]);
      guardarVistas(next);
      return next;
    });
  };
  const minimizar = () => { setAbiertaAMano(false); marcarVistas(grupos.map((g) => g.clave)); };

  // El aviso grande se abre solo con un GRUPO que la persona todavía no vio (otro viaje u otra marcación perdida). Los
  // reavisos del servidor de una marcación ya vista no lo reabren. Dentro de Monitoreo no se abre: la lista ya está a la
  // vista; esos grupos cuentan como vistos y, al salir, quedan en la franja.
  useEffect(() => {
    if (!datos) return; // aún no hay lectura: no se puede saber qué alarmas hay
    const ids = new Set(grupos.map((g) => g.clave));
    // Solo se recuerdan los grupos que siguen abiertos (uno atendido ya no ocupa lugar).
    const siguen = [...vistas].filter((id) => ids.has(id));
    const agregar = enMonitoreo ? [...ids].filter((id) => !vistas.has(id)) : [];
    if (siguen.length !== vistas.size || agregar.length > 0) {
      const next = new Set([...siguen, ...agregar]);
      guardarVistas(next);
      setVistas(next);
    }
    if (ids.size === 0 && abiertaAMano) setAbiertaAMano(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, grupos, enMonitoreo]);

  const hayNuevaSinVer = grupos.some((g) => !vistas.has(g.clave));
  const expandido = hayNuevaSinVer || abiertaAMano;

  const atender = (a: GrupoAlerta) => (puedeEscribir ? setAtendiendo(a) : setSinPermiso(true));

  return (
    <>
      {alarmas.length > 0 && !enMonitoreo && (
        <AlertaOverlay
          grupos={grupos}
          expandido={expandido}
          onExpandir={() => setAbiertaAMano(true)}
          onMinimizar={minimizar}
          sonido={sonido}
          silenciadaHasta={silenciadaHasta}
          onSilenciar={() => silenciarAlarma(SILENCIO_MS)}
          onReactivar={reactivarAlarma}
          onDesbloquear={desbloquearSonido}
          onAtender={atender}
          izquierdaMenu={collapsed ? 64 : 240}
          onIrAMonitoreo={() => { minimizar(); navigate('/custodias/monitoreo'); }}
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
