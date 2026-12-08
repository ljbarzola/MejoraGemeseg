import { useCallback, useState } from 'react';
import { Eye, Navigation } from 'lucide-react';
import ErrorBanner from '../../components/common/ErrorBanner';
import PortalMapa from '../../components/custodias/portal/PortalMapa';
import ViajeDetalleModal from '../../components/custodias/portal/ViajeDetalleModal';
import { getEnCursoPortal, mensajePortal } from '../../services/custodiaPortal.service';
import { fechaHoraEC, horaEC } from '../../utils/formatoCampo';
import { ETIQUETA_TIPO_PORTAL, estadoPortal, haceTexto, useRefrescoVisible } from '../../components/custodias/portal/comun';
import type { EnCursoPortalResponse, ViajeEnCursoPortal } from '../../types/custodiaPortal';

const REFRESCO_MS = 30_000;

/** «Hoy 14:32» o «03/12/2026 14:32», según sea o no del día de hoy (hora de Ecuador). */
function cuando(iso: string | null, ahora: string): string {
  if (!iso) return '—';
  const f = fechaHoraEC(iso);
  return f.startsWith(fechaHoraEC(ahora).slice(0, 10)) ? `Hoy ${horaEC(iso)}` : f;
}

function TarjetaViaje({ v, ahora, elegido, onElegir, onDetalle }: {
  v: ViajeEnCursoPortal; ahora: string; elegido: boolean; onElegir: () => void; onDetalle: () => void;
}) {
  return (
    <div
      className={elegido ? 'pc-viaje elegido' : 'pc-viaje'}
      role="button" tabIndex={0} aria-pressed={elegido}
      onClick={onElegir}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onElegir(); } }}
    >
      <div className="pc-viaje-cab">
        <span className="pc-viaje-guia">Guía {v.numeroGuia}</span>
        <span className="pc-chip-estado" style={{ background: estadoPortal(v.estado, v.fechaHoraSalida, new Date(ahora)).color }}>{estadoPortal(v.estado, v.fechaHoraSalida, new Date(ahora)).texto}</span>
      </div>
      <div className="pc-viaje-sub" title={v.ruta}>{[ETIQUETA_TIPO_PORTAL[v.tipo] ?? v.tipo, v.ruta].filter(Boolean).join(' · ')}</div>
      {v.numeroGuiaCliente && <div className="pc-viaje-sub">Tu guía: {v.numeroGuiaCliente}</div>}
      <dl className="pc-viaje-datos">
        <div><dt>Placa</dt><dd>{v.placa || '—'}</dd></div>
        <div><dt>Salió</dt><dd>{cuando(v.fechaHoraSalida, ahora)}</dd></div>
        <div>
          <dt>Última ubicación</dt>
          <dd>
            {v.ubicacion ? horaEC(v.ubicacion.tomadaEn) : 'Sin datos aún'}
            {v.ubicacion && <small>{haceTexto(v.ubicacion.tomadaEn, ahora)}</small>}
          </dd>
        </div>
        <div>
          <dt>Última marcación</dt>
          <dd>
            {v.ultimaMarcacionEn ? horaEC(v.ultimaMarcacionEn) : 'Ninguna aún'}
            {v.ultimaMarcacionEn && <small>{haceTexto(v.ultimaMarcacionEn, ahora)}</small>}
          </dd>
        </div>
        <div><dt>Próxima marcación</dt><dd>{v.proximaMarcacionEn ? horaEC(v.proximaMarcacionEn) : '—'}</dd></div>
      </dl>
      <div className="pc-viaje-pie">
        <button type="button" className="btn-secondary btn-compacto" onClick={(e) => { e.stopPropagation(); onDetalle(); }}>
          <Eye size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} aria-hidden="true" />Ver detalle
        </button>
      </div>
    </div>
  );
}

/**
 * Portal › En curso: los viajes del cliente que van en camino, con su última ubicación y marcación, y el mapa del que se
 * elija. Se actualiza solo cada 30 segundos mientras la pestaña está a la vista.
 */
export default function PortalEnCursoPage() {
  const [datos, setDatos] = useState<EnCursoPortalResponse | null>(null);
  const [error, setError] = useState('');
  const [elegidoId, setElegidoId] = useState<number | null>(null);
  const [detalleId, setDetalleId] = useState<number | null>(null);

  const cargar = useCallback(() => {
    getEnCursoPortal()
      .then((d) => { setDatos(d); setError(''); })
      .catch((err) => setError(mensajePortal(err, 'No se pudo actualizar la lista de viajes. Se intentará de nuevo en unos segundos.')));
  }, []);
  useRefrescoVisible(cargar, REFRESCO_MS);

  const viajes = datos?.viajes ?? [];
  // Mientras haya viajes siempre hay uno elegido: el que eligió la persona, o el primero.
  const elegido = viajes.find((v) => v.id === elegidoId) ?? viajes[0] ?? null;

  const resumenDetalle = detalleId !== null ? viajes.find((v) => v.id === detalleId) ?? null : null;

  return (
    <>
      <h1 className="pc-titulo-pagina">Viajes en curso</h1>
      <p className="pc-ayuda">Tus viajes de custodia que van en camino ahora. Elige uno para ver dónde está en el mapa.{datos ? ` Actualizado a las ${horaEC(datos.ahora)}.` : ''}</p>
      <ErrorBanner mensaje={error} />

      {!datos && !error && <div className="pc-vacio" aria-busy="true">Cargando tus viajes…</div>}

      {datos && viajes.length === 0 && (
        <div className="pc-vacio">
          <Navigation size={36} color="#a0aec0" aria-hidden="true" />
          <strong>No tienes viajes en camino ahora</strong>
          <span>Cuando uno salga, aparecerá aquí con su ubicación. Los viajes anteriores están en «Historial».</span>
        </div>
      )}

      {viajes.length > 0 && (
        <div className="pc-encurso">
          <div className="pc-lista">
            {viajes.map((v) => (
              <TarjetaViaje
                key={v.id} v={v} ahora={datos!.ahora} elegido={elegido?.id === v.id}
                onElegir={() => setElegidoId(v.id)} onDetalle={() => setDetalleId(v.id)}
              />
            ))}
          </div>
          {elegido && (
            <section className="pc-mapa-caja" aria-label="Mapa del viaje elegido">
              <div className="pc-mapa-cab">
                <h2>Guía {elegido.numeroGuia}</h2>
                <small>{elegido.ubicacion ? `Última ubicación: ${horaEC(elegido.ubicacion.tomadaEn)} (${haceTexto(elegido.ubicacion.tomadaEn, datos!.ahora)})` : 'El celular del custodio aún no envió su ubicación.'}</small>
              </div>
              <PortalMapa viajeId={elegido.id} estado={elegido.estado} ubicacionActual={elegido.ubicacion} />
            </section>
          )}
        </div>
      )}

      {detalleId !== null && (
        <ViajeDetalleModal viajeId={detalleId} resumen={resumenDetalle} ubicacionActual={resumenDetalle?.ubicacion} onClose={() => setDetalleId(null)} />
      )}
    </>
  );
}
