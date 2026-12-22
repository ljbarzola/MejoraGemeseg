import { useEffect, useRef, useState } from 'react';
import { BellRing, ChevronDown, ChevronUp, MapPinned, Volume2, VolumeX } from 'lucide-react';
import { ahoraServidor } from '../../services/monitoreo.store';
import { haceDeIso } from '../../utils/monitoreoCustodias';
import { horaEC } from '../../utils/formatoCampo';
import type { EstadoSonido } from '../../utils/alertaSonora';
import type { GrupoAlerta } from './monitoreo/agruparAlertas';
import '../../styles/custodiaMonitoreo.css';

interface Props {
  /** Una por marcación perdida (los reavisos del servidor ya vienen juntos): ver `agruparAlertas`. */
  grupos: GrupoAlerta[];
  /** true = tarjeta grande en el centro (llegó una alarma nueva); false = franja delgada pegada arriba. */
  expandido: boolean;
  onExpandir: () => void;
  onMinimizar: () => void;
  sonido: EstadoSonido;
  /** Hasta cuándo está silenciada la sirena (ms, reloj local); 0 = no. */
  silenciadaHasta: number;
  onSilenciar: () => void;
  onReactivar: () => void;
  onDesbloquear: () => void;
  onAtender: (grupo: GrupoAlerta) => void;
  /** Ancho del menú lateral (px): la franja arranca donde empieza el contenido. */
  izquierdaMenu: number;
  onIrAMonitoreo: () => void;
}

/** Clase que se pone en <body> mientras la franja está a la vista; el CSS usa `--franja-alarma-alto` (40 px). */
const CLASE_FRANJA_ACTIVA = 'monitoreo-franja-activa';

/** Mientras la franja está a la vista, el contenido de la app baja su alto para que no la tape (ver el CSS). */
function useEmpujarContenido() {
  useEffect(() => {
    document.body.classList.add(CLASE_FRANJA_ACTIVA);
    return () => document.body.classList.remove(CLASE_FRANJA_ACTIVA);
  }, []);
}

function Franja({ grupos, sonido, silenciadaHasta, onExpandir, onSilenciar, onReactivar, onDesbloquear, izquierdaMenu, onIrAMonitoreo }: Props) {
  useEmpujarContenido();
  const silenciada = silenciadaHasta > Date.now();
  const bloqueado = sonido === 'bloqueada' && !silenciada;
  const titulo = `${grupos.length} ${grupos.length === 1 ? 'alarma sin atender' : 'alarmas sin atender'}`;
  const guias = [...new Set(grupos.map((g) => g.principal.numeroGuia))];
  return (
    <div className="monitoreo-franja" role="alert" style={{ ['--franja-izq' as string]: `${izquierdaMenu}px` }}>
      <BellRing size={18} aria-hidden="true" className="monitoreo-campana" />
      <span className="monitoreo-franja-texto">
        <strong>{titulo}</strong>
        <span className="monitoreo-franja-guias"> · {guias.slice(0, 3).join(', ')}{guias.length > 3 ? ` y ${guias.length - 3} más` : ''}</span>
      </span>
      <div className="monitoreo-franja-botones">
        {bloqueado && (
          <button type="button" className="monitoreo-franja-btn monitoreo-franja-btn--aviso" onClick={onDesbloquear}>
            <VolumeX size={14} aria-hidden="true" /> <span className="monitoreo-franja-etiqueta">Activar sonido</span>
          </button>
        )}
        <button type="button" className="monitoreo-franja-btn" onClick={onExpandir} title="Ver las alarmas en grande, con su botón «Atendido»">
          <ChevronUp size={14} aria-hidden="true" /> <span className="monitoreo-franja-etiqueta">Ver detalle</span>
        </button>
        <button type="button" className="monitoreo-franja-btn monitoreo-franja-btn--fuerte" onClick={onIrAMonitoreo}>
          <MapPinned size={14} aria-hidden="true" /> Monitoreo
        </button>
        {silenciada ? (
          <button type="button" className="monitoreo-franja-btn" onClick={onReactivar}><Volume2 size={14} aria-hidden="true" /> <span className="monitoreo-franja-etiqueta">Reactivar sonido</span></button>
        ) : (
          <button type="button" className="monitoreo-franja-btn" onClick={onSilenciar} title="La sirena calla 5 minutos; una alarma nueva la vuelve a activar" aria-label="Silenciar 5 minutos">
            <VolumeX size={14} aria-hidden="true" /> <span className="monitoreo-franja-etiqueta">Silenciar 5 min</span>
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * La alarma de la oficina (Fase C): mientras haya alarmas sin atender, un aviso rojo que no se puede pasar por alto.
 * Aparece grande y centrado SOLO cuando llega una alarma nueva; al minimizarlo queda una franja delgada pegada arriba,
 * con el contenido de la app empujado hacia abajo (no tapa botones ni tablas). No se pinta en la pantalla de Monitoreo.
 */
export default function AlertaOverlay({
  grupos, expandido, onExpandir, onMinimizar, sonido, silenciadaHasta, onSilenciar, onReactivar, onDesbloquear, onAtender, izquierdaMenu, onIrAMonitoreo,
}: Props) {
  // Los «hace N min» se renuevan solos aunque no llegue una lectura nueva.
  const [, repintar] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => repintar((n) => n + 1), 20_000);
    return () => window.clearInterval(t);
  }, []);
  const ahora = ahoraServidor();
  const silenciada = silenciadaHasta > Date.now();
  const tarjetaRef = useRef<HTMLDivElement>(null);

  // Al abrirse en grande, el foco va a la tarjeta (el lector de pantalla la anuncia) sin robar el teclado de otra ventana abierta.
  useEffect(() => { if (expandido) tarjetaRef.current?.focus({ preventScroll: true }); }, [expandido]);

  const bloqueado = sonido === 'bloqueada' && !silenciada;
  const estadoSonido = silenciada ? (
    <span className="monitoreo-sonido-nota">
      <VolumeX size={14} aria-hidden="true" /> Sonido silenciado hasta las {horaEC(new Date(silenciadaHasta).toISOString())}.{' '}
      <button type="button" className="monitoreo-enlace-btn" onClick={onReactivar}>Reactivar</button>
    </span>
  ) : null;

  const botonDesbloquear = bloqueado ? (
    <button type="button" className="monitoreo-sonido-bloqueado" onClick={onDesbloquear}>
      <VolumeX size={16} aria-hidden="true" /> Sonido bloqueado: pulsa para activarlo
    </button>
  ) : null;

  const lista = (max?: number) => (
    <ul className="monitoreo-alarma-lista">
      {(max ? grupos.slice(0, max) : grupos).map((g) => (
        <li key={g.clave} className="monitoreo-alarma-item">
          <div className="monitoreo-alarma-texto">
            <strong>{g.principal.numeroGuia}</strong>
            <span>{g.principal.texto}</span>
            <small>
              {g.cantidad > 1
                ? `avisado ${g.cantidad} veces · último ${haceDeIso(g.principal.creadaEn, ahora)}`
                : haceDeIso(g.principal.creadaEn, ahora)}
            </small>
          </div>
          <button type="button" className="auth-btn monitoreo-alarma-btn" onClick={() => onAtender(g)}>Atendido</button>
        </li>
      ))}
      {max && grupos.length > max && <li className="monitoreo-alarma-mas">y {grupos.length - max} más…</li>}
    </ul>
  );

  const titulo = `${grupos.length} ${grupos.length === 1 ? 'alarma sin atender' : 'alarmas sin atender'}`;

  if (expandido) {
    return (
      <>
      {/* La franja sigue a la vista y el detalle se abre como un panel debajo (sin teñir ni tapar el Inicio). */}
      <Franja
        grupos={grupos} expandido={expandido} onExpandir={onExpandir} onMinimizar={onMinimizar} sonido={sonido}
        silenciadaHasta={silenciadaHasta} onSilenciar={onSilenciar} onReactivar={onReactivar} onDesbloquear={onDesbloquear}
        onAtender={onAtender} izquierdaMenu={izquierdaMenu} onIrAMonitoreo={onIrAMonitoreo}
      />
      <div className="monitoreo-alarma-capa" role="alertdialog" aria-modal="false" aria-label={titulo}>
        <div className="monitoreo-alarma-tarjeta" ref={tarjetaRef} tabIndex={-1}>
          <div className="monitoreo-alarma-cabecera">
            <BellRing size={26} aria-hidden="true" className="monitoreo-campana" />
            <div>
              <div className="monitoreo-alarma-titulo">ALARMA</div>
              <div className="monitoreo-alarma-subtitulo">{titulo}</div>
            </div>
          </div>
          <div className="monitoreo-alarma-cuerpo">
            {botonDesbloquear}
            {lista()}
            {estadoSonido}
          </div>
          <div className="monitoreo-alarma-pie">
            <button type="button" className="auth-btn" onClick={onIrAMonitoreo}><MapPinned size={16} /> Ir a Monitoreo</button>
            {!silenciada && (
              <button type="button" className="btn-secondary" onClick={onSilenciar} title="La sirena calla 5 minutos; una alarma nueva la vuelve a activar">
                <VolumeX size={16} /> Silenciar 5 min
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onMinimizar}><ChevronDown size={16} /> Minimizar</button>
          </div>
        </div>
      </div>
      </>
    );
  }

  return (
    <Franja
      grupos={grupos} expandido={expandido} onExpandir={onExpandir} onMinimizar={onMinimizar} sonido={sonido}
      silenciadaHasta={silenciadaHasta} onSilenciar={onSilenciar} onReactivar={onReactivar} onDesbloquear={onDesbloquear}
      onAtender={onAtender} izquierdaMenu={izquierdaMenu} onIrAMonitoreo={onIrAMonitoreo}
    />
  );
}
