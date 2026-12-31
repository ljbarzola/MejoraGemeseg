import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BellRing, ChevronUp, VolumeX, Volume2, WifiOff } from 'lucide-react';
import { Prioridad } from './Etiquetas';
import { usePerm } from '../../contexts/PermissionsContext';
import { useSidebar } from '../../contexts/SidebarContext';
import { ahoraCentral, reactivarCentral, registrarLecturaCentral, silenciarCentral, sonando, useCentral } from '../../services/central.store';
import { desbloquearSonido, detenerAlarma, iniciarAlarma, useEstadoSonido } from '../../utils/alertaSonora';
import { antiguedad, useFocoAtrapado } from '../../utils/central';
import '../../styles/central.css';

const SILENCIO_MS = 5 * 60_000;

const SIN_CONEXION = 'Sin conexión con la Central. Las alarmas nuevas no se están viendo.';

/** Deja sitio arriba a las franjas según lo que midan (en el celular ocupan dos renglones). */
function useFranja() {
  const [nodo, setNodo] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!nodo) return;
    const { body } = document;
    body.classList.add('central-franja-activa');
    const medir = () => body.style.setProperty('--central-franja-alto', `${nodo.offsetHeight}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(nodo);
    return () => {
      observador.disconnect();
      body.classList.remove('central-franja-activa');
      body.style.removeProperty('--central-franja-alto');
    };
  }, [nodo]);
  return setNodo;
}

function CentralGlobalActiva({ atiende }: { atiende: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { collapsed } = useSidebar();
  const enConsola = pathname === '/central/consola';

  // Cada 10 s en toda la app (la Consola pide cada 4 s y manda la más rápida). Leer también calcula las reglas por hora.
  useEffect(() => registrarLecturaCentral(10_000), []);

  const { datos, silenciadaHasta, viejos, fallos } = useCentral();
  const urgentes = useMemo(() => sonando(datos), [datos]);
  const sonido = useEstadoSonido();
  const [, repintar] = useState(0);
  const [minimizada, setMinimizada] = useState(false);
  const vistas = useRef<Set<number>>(new Set());

  useEffect(() => {
    const falta = silenciadaHasta - Date.now();
    if (falta <= 0) return;
    const t = window.setTimeout(() => repintar((n) => n + 1), falta + 50);
    return () => window.clearTimeout(t);
  }, [silenciadaHasta]);

  const silenciada = silenciadaHasta > Date.now();
  const debeSonar = atiende && urgentes.length > 0 && !silenciada;
  useEffect(() => {
    if (debeSonar) iniciarAlarma('central');
    else detenerAlarma('central');
  }, [debeSonar]);
  useEffect(() => () => detenerAlarma('central'), []);

  // El aviso grande solo por algo NUEVO (UX §34); en la Consola no sale: la bandeja ya lo muestra.
  useEffect(() => {
    if (!datos) return;
    const nueva = urgentes.some((e) => !vistas.current.has(e.id));
    urgentes.forEach((e) => vistas.current.add(e.id));
    if (enConsola) setMinimizada(true);
    else if (nueva) setMinimizada(false);
  }, [datos, urgentes, enConsola]);

  const hay = atiende && urgentes.length > 0 && !enConsola;
  const sinConexion = atiende && (viejos || fallos >= 2);
  const franjas = useFranja();
  const capa = useRef<HTMLDivElement>(null);
  useFocoAtrapado(capa, hay && !minimizada, () => { setMinimizada(true); return true; });
  if (!hay && !sinConexion) return null;

  const titulo = `${urgentes.length} ${urgentes.length === 1 ? 'alarma con sirena sin tomar' : 'alarmas con sirena sin tomar'}`;
  const ir = () => { setMinimizada(true); navigate('/central/consola'); };
  const botonSonido = silenciada
    ? <button type="button" className="btn-secondary" onClick={reactivarCentral}><Volume2 size={15} /> Reactivar sonido</button>
    : sonido === 'bloqueada'
      ? <button type="button" className="btn-secondary" onClick={desbloquearSonido}><Volume2 size={15} /> Activar sonido</button>
      : <button type="button" className="btn-secondary" onClick={() => silenciarCentral(SILENCIO_MS)}><VolumeX size={15} /> Silenciar 5 min</button>;

  return (
    <>
      {(sinConexion || (hay && minimizada)) && (
        <div className="central-franjas" ref={franjas} style={{ ['--franja-izq' as string]: `${collapsed ? 64 : 240}px` }}>
          {sinConexion && (
            <div className="central-franja central-franja--sin-conexion" role="alert">
              <span className="central-franja-mensaje"><WifiOff size={17} aria-hidden="true" /><strong>{SIN_CONEXION}</strong></span>
            </div>
          )}
          {hay && minimizada && (
            <div className="central-franja" role="alert">
              <span className="central-franja-mensaje"><BellRing size={17} aria-hidden="true" /><strong>Central: {titulo}</strong></span>
              <span className="central-franja-botones">
                {botonSonido}
                <button type="button" className="btn-secondary" onClick={() => setMinimizada(false)}><ChevronUp size={15} /> Ver detalle</button>
                <button type="button" className="btn-secondary" onClick={ir}>Ir a la Consola</button>
              </span>
            </div>
          )}
        </div>
      )}
      {hay && !minimizada && (
    <div className="central-alarma-capa" role="alertdialog" aria-modal="true" aria-label="Alarmas sin tomar" ref={capa}>
      <div className="central-alarma" tabIndex={-1} data-foco>
        <h3><BellRing size={20} aria-hidden="true" /> {titulo}</h3>
        {sinConexion && <p className="central-aviso">{SIN_CONEXION}</p>}
        <ul>
          {urgentes.slice(0, 5).map((e) => (
            <li key={e.id}>
              <Prioridad valor={e.prioridad} />
              <span><strong>{e.titulo}</strong><small>Cuenta {e.cuentaNumero}{e.cuentaNombre ? ` · ${e.cuentaNombre}` : ''} · {antiguedad(e.creadoEn, ahoraCentral())}</small></span>
            </li>
          ))}
        </ul>
        {urgentes.length > 5 && <p>y {urgentes.length - 5} más en la bandeja.</p>}
        <div className="central-alarma-botones">
          {botonSonido}
          <button type="button" className="btn-secondary" onClick={() => setMinimizada(true)}>Minimizar</button>
          <button type="button" className="auth-btn" onClick={ir}>Ir a la Consola</button>
        </div>
      </div>
    </div>
      )}
    </>
  );
}

/**
 * La alarma de la Central, montada una vez en el marco de la app (ProtectedLayout). Suena solo para quien puede
 * atender («Escribir»); quien solo ve mantiene la lectura (y con ella el aviso al supervisor).
 */
export default function CentralGlobal() {
  const { canView, canWrite, isSuperAdmin, loading } = usePerm();
  if (loading || isSuperAdmin || !canView('CENTRAL')) return null;
  return <CentralGlobalActiva atiende={canWrite('CENTRAL')} />;
}
