import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LIMITES_ECUADOR, capaBase } from '../ventas/mapa/mapa-comun';
import { COLOR_ESTADO_MARCACION, ETIQUETA_ESTADO_MARCACION, estadoDeMarcacion, haceDeIso, type EstadoMarcacion } from '../../utils/monitoreoCustodias';
import { horaEC } from '../../utils/formatoCampo';
import type { AlertaSeguimiento, ViajeMonitoreo } from '../../types/custodiaSeguimiento';
import '../../styles/custodiaMonitoreo.css';

const COLOR_PUNTO: Record<EstadoMarcacion, string> = { AL_DIA: '#22c55e', ATRASADO: '#f59e0b', ALARMA: '#dc2626' };

/** Un renglón de texto del globito (con textContent: lo que escribió el custodio nunca se interpreta como HTML). */
function renglon(texto: string, fuerte = false): HTMLElement {
  const d = document.createElement(fuerte ? 'strong' : 'div');
  d.textContent = texto;
  if (fuerte) d.style.display = 'block';
  return d;
}

/**
 * Mapa de la última ubicación conocida de cada viaje en camino (Leaflet + OpenStreetMap, como los mapas de Ventas).
 * El color del punto dice cómo va su marcación; los anillos rojos son alertas abiertas con ubicación.
 */
export default function MapaMonitoreo({ viajes, alertas, ahoraMs, seleccionado, alElegir }: {
  viajes: ViajeMonitoreo[];
  alertas: AlertaSeguimiento[];
  /** Hora del servidor «ahora» (corregida): solo para los «hace N min» de los globitos y el color. */
  ahoraMs: number;
  /** Viaje elegido en la tabla: el mapa se centra en él. */
  seleccionado: number | null;
  alElegir: (custodiaId: number) => void;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capa = useRef<L.LayerGroup | null>(null);
  const anillos = useRef<L.LayerGroup | null>(null);
  const marcas = useRef(new Map<number, L.CircleMarker>());
  const huella = useRef('');
  const alElegirRef = useRef(alElegir);
  alElegirRef.current = alElegir;

  useEffect(() => {
    if (!contenedor.current || mapa.current) return;
    const m = L.map(contenedor.current, { maxBounds: L.latLngBounds(LIMITES_ECUADOR).pad(0.6), minZoom: 5 });
    capaBase().addTo(m);
    m.fitBounds(LIMITES_ECUADOR);
    anillos.current = L.layerGroup().addTo(m);
    capa.current = L.layerGroup().addTo(m);
    mapa.current = m;
    const puntosMapa = marcas.current;
    const ajustar = () => m.invalidateSize();
    const t = window.setTimeout(ajustar, 150);
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(ajustar) : null;
    obs?.observe(contenedor.current);
    return () => {
      window.clearTimeout(t);
      obs?.disconnect();
      m.remove();
      mapa.current = null;
      capa.current = null;
      anillos.current = null;
      puntosMapa.clear();
      huella.current = '';
    };
  }, []);

  // Pone al día los puntos de cada viaje (sin recrearlos: así un globito abierto no se cierra en cada lectura) y dibuja
  // los anillos de las alertas.
  useEffect(() => {
    const m = mapa.current;
    const g = capa.current;
    if (!m || !g) return;
    anillos.current?.clearLayers();
    for (const a of alertas) {
      if (a.lat === null || a.lng === null) continue;
      L.circleMarker([a.lat, a.lng], { radius: 15, color: '#dc2626', weight: 2, fill: false, dashArray: '4 3', interactive: false })
        .addTo(anillos.current ?? g);
    }

    const vigentes = new Set<number>();
    const puntos: L.LatLngExpression[] = [];
    for (const v of viajes) {
      const u = v.ultimaUbicacion;
      if (!u) continue;
      vigentes.add(v.custodiaId);
      const { estado } = estadoDeMarcacion(v, ahoraMs);
      const estilo: L.CircleMarkerOptions = { radius: 9, color: '#fff', weight: 2, fillColor: COLOR_PUNTO[estado], fillOpacity: 1 };
      let punto = marcas.current.get(v.custodiaId);
      if (punto) {
        punto.setLatLng([u.lat, u.lng]);
        punto.setStyle(estilo);
      } else {
        punto = L.circleMarker([u.lat, u.lng], estilo).addTo(g);
        punto.bindPopup('');
        punto.on('click', () => alElegirRef.current(v.custodiaId));
        marcas.current.set(v.custodiaId, punto);
      }
      const globito = document.createElement('div');
      globito.append(
        renglon(v.numeroGuia, true),
        renglon(v.cliente),
        renglon(`${v.custodioNombre ?? 'Sin custodio a cargo'} · ${ETIQUETA_ESTADO_MARCACION[estado]}`),
        renglon(`Ubicación de las ${horaEC(u.tomadaEn)} (${haceDeIso(u.tomadaEn, ahoraMs)})`),
      );
      punto.setPopupContent(globito);
      punto.unbindTooltip();
      punto.bindTooltip(v.numeroGuia);
      puntos.push([u.lat, u.lng]);
    }
    for (const [id, punto] of marcas.current) {
      if (!vigentes.has(id)) { punto.remove(); marcas.current.delete(id); }
    }

    // Solo se re-encuadra cuando cambia QUÉ viajes hay en el mapa: no en cada lectura (movería el mapa a quien lo está mirando).
    const clave = [...vigentes].sort((x, y) => x - y).join(',');
    if (clave !== huella.current) {
      huella.current = clave;
      if (puntos.length === 1) m.setView(puntos[0], Math.max(m.getZoom(), 12));
      else if (puntos.length > 1) m.fitBounds(L.latLngBounds(puntos), { padding: [40, 40], maxZoom: 14 });
    }
  }, [viajes, alertas, ahoraMs]);

  // Elegir un viaje en la tabla centra el mapa en él y abre su globito.
  useEffect(() => {
    if (seleccionado === null) return;
    const punto = marcas.current.get(seleccionado);
    const m = mapa.current;
    if (!punto || !m) return;
    m.setView(punto.getLatLng(), Math.max(m.getZoom(), 13), { animate: true });
    punto.openPopup();
  }, [seleccionado]);

  const sinUbicacion = viajes.length > 0 && !viajes.some((v) => v.ultimaUbicacion);
  return (
    <div className="monitoreo-mapa-caja">
      <div ref={contenedor} className="monitoreo-mapa" role="img" aria-label="Mapa con la última ubicación de cada viaje en camino" />
      {sinUbicacion && <div className="monitoreo-mapa-aviso">Todavía ningún celular ha enviado su ubicación.</div>}
      <div className="monitoreo-leyenda" aria-hidden="true">
        {(['AL_DIA', 'ATRASADO', 'ALARMA'] as EstadoMarcacion[]).map((e) => (
          <span key={e}><i style={{ background: COLOR_PUNTO[e], borderColor: COLOR_ESTADO_MARCACION[e].fondo }} />{ETIQUETA_ESTADO_MARCACION[e]}</span>
        ))}
        <span><i className="monitoreo-leyenda-anillo" />Alerta abierta</span>
      </div>
    </div>
  );
}
