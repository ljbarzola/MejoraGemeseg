import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LIMITES_ECUADOR, capaBase } from '../../ventas/mapa/mapa-comun';
import { getMapaPortal } from '../../../services/custodiaPortal.service';
import { fechaHoraEC } from '../../../utils/formatoCampo';
import { useRefrescoVisible } from './comun';
import type { ClasePuntoMapaPortal, MapaPortal, PuntoMapaPortal } from '../../../types/custodiaPortal';
import '../../../styles/custodiaMonitoreo.css';
import '../../../styles/portalCustodias.css';

interface Estilo { color: string; radio: number; leyenda: string; peso: number }

// Mismos colores que el mapa de la oficina, sin la lectura interna: aquí no hay «tardías», «alertas» ni «no autorizadas».
const ESTILO: Record<ClasePuntoMapaPortal, Estilo> = {
  INICIO: { color: '#3b82f6', radio: 10, leyenda: 'Inicio', peso: 8 },
  AUTO: { color: '#7dd3fc', radio: 4, leyenda: 'Ubicación del recorrido', peso: 1 },
  MARCACION: { color: '#22c55e', radio: 8, leyenda: 'Marcación', peso: 5 },
  PARADA: { color: '#94a3b8', radio: 7, leyenda: 'Parada', peso: 4 },
  PUNTO: { color: '#718096', radio: 6, leyenda: 'Punto de control', peso: 3 },
  NOVEDAD: { color: '#dd6b20', radio: 7, leyenda: 'Incidente', peso: 4 },
  FIN: { color: '#8b5cf6', radio: 10, leyenda: 'Fin', peso: 8 },
};
const ORDEN_LEYENDA: ClasePuntoMapaPortal[] = ['INICIO', 'AUTO', 'MARCACION', 'PARADA', 'NOVEDAD', 'PUNTO', 'FIN'];

function globito(p: PuntoMapaPortal): HTMLElement {
  const caja = document.createElement('div');
  const t = document.createElement('strong');
  t.style.display = 'block';
  t.textContent = p.etiqueta;
  const h = document.createElement('div');
  h.textContent = fechaHoraEC(p.en);
  caja.append(t, h);
  if (p.precisionM !== null) {
    const pr = document.createElement('div');
    pr.textContent = `Precisión: ±${Math.round(p.precisionM)} m`;
    caja.append(pr);
  }
  return caja;
}

/**
 * Mapa del recorrido de un viaje en el portal del cliente (`GET viajes/:id/mapa`): la línea recorrida, sus marcaciones,
 * paradas y novedades, y los puntos de la ruta. Mientras el viaje va en camino se actualiza solo cada 30 s, pero solo
 * con la pestaña a la vista; una actualización no mueve el mapa a quien lo está mirando (se encuadra una sola vez).
 * `ubicacionActual` (de «En curso») se marca con un círculo azul grande.
 */
export default function PortalMapa({
  viajeId, estado, ubicacionActual, chico = false,
}: {
  viajeId: number;
  estado: string;
  ubicacionActual?: { lat: number; lng: number } | null;
  chico?: boolean;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capa = useRef<L.LayerGroup | null>(null);
  const encuadrado = useRef(false);
  const [datos, setDatos] = useState<MapaPortal | null>(null);
  const [fallo, setFallo] = useState(false);

  const cargar = useCallback(() => {
    getMapaPortal(viajeId)
      .then((d) => { setDatos(d); setFallo(false); })
      .catch(() => setFallo(true));
  }, [viajeId]);

  // Al cambiar de viaje se empieza de cero (y se vuelve a encuadrar).
  useEffect(() => { setDatos(null); setFallo(false); encuadrado.current = false; }, [viajeId]);
  useRefrescoVisible(cargar, 30_000, estado === 'EN_CAMINO');
  useEffect(() => { if (estado !== 'EN_CAMINO') cargar(); }, [estado, cargar]);

  const hayMapa = !!datos && (datos.puntos.length > 0 || datos.polilinea.length > 0 || datos.rutaPuntos.length > 0 || !!ubicacionActual);

  // El mapa se crea cuando ya hay algo que mostrar (el contenedor existe solo entonces).
  useEffect(() => {
    if (!hayMapa || !contenedor.current || mapa.current) return;
    const m = L.map(contenedor.current, { minZoom: 5 });
    capaBase().addTo(m);
    m.fitBounds(LIMITES_ECUADOR);
    capa.current = L.layerGroup().addTo(m);
    mapa.current = m;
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
      encuadrado.current = false;
    };
  }, [hayMapa]);

  useEffect(() => {
    const m = mapa.current;
    const g = capa.current;
    if (!m || !g || !datos) return;
    g.clearLayers();
    const todos: L.LatLngExpression[] = [];

    for (const r of datos.rutaPuntos) {
      L.circleMarker([r.lat, r.lng], { radius: 6, color: '#718096', weight: 2, fillColor: '#e2e8f0', fillOpacity: 0.9 })
        .bindTooltip(`Ruta: ${r.nombre}`).addTo(g);
      todos.push([r.lat, r.lng]);
    }
    if (datos.polilinea.length > 1) L.polyline(datos.polilinea, { color: '#3b82f6', weight: 3, opacity: 0.65 }).addTo(g);
    // Lo importante se dibuja encima de los puntos automáticos.
    for (const p of [...datos.puntos].sort((a, b) => ESTILO[a.clase].peso - ESTILO[b.clase].peso)) {
      const e = ESTILO[p.clase] ?? ESTILO.PUNTO;
      L.circleMarker([p.lat, p.lng], {
        radius: e.radio, color: p.clase === 'AUTO' ? e.color : '#fff', weight: p.clase === 'AUTO' ? 1 : 2, fillColor: e.color, fillOpacity: 1,
      }).bindPopup(globito(p)).bindTooltip(p.etiqueta).addTo(g);
      todos.push([p.lat, p.lng]);
    }
    for (const [lat, lng] of datos.polilinea) todos.push([lat, lng]);
    if (ubicacionActual) {
      L.marker([ubicacionActual.lat, ubicacionActual.lng], {
        icon: L.divIcon({ className: '', html: '<div class="pc-pos-actual"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        zIndexOffset: 1000, keyboard: false,
      }).bindTooltip('Ubicación actual').addTo(g);
      todos.push([ubicacionActual.lat, ubicacionActual.lng]);
    }

    if (!encuadrado.current && todos.length) {
      encuadrado.current = true;
      if (todos.length === 1) m.setView(todos[0], 14);
      else m.fitBounds(L.latLngBounds(todos), { padding: [30, 30], maxZoom: 16 });
    }
  }, [datos, hayMapa, ubicacionActual]);

  if (!datos) {
    return <div className="pc-mapa-vacio">{fallo ? 'No se pudo cargar el mapa del recorrido.' : 'Cargando el mapa…'}</div>;
  }
  if (!hayMapa) return <div className="pc-mapa-vacio">Todavía no hay ubicaciones registradas de este viaje.</div>;

  const presentes = new Set(datos.puntos.map((p) => p.clase));
  return (
    <div>
      <div ref={contenedor} className={chico ? 'pc-mapa pc-mapa--chico' : 'pc-mapa'} role="img" aria-label="Mapa del recorrido del viaje" />
      <div className="recorrido-leyenda" aria-label="Leyenda del mapa">
        {ORDEN_LEYENDA.filter((c) => presentes.has(c)).map((c) => <span key={c}><i style={{ background: ESTILO[c].color }} />{ESTILO[c].leyenda}</span>)}
        {ubicacionActual && <span><i style={{ background: '#3b82f6', boxShadow: '0 0 0 3px rgba(59,130,246,0.3)' }} />Ubicación actual</span>}
        {datos.rutaPuntos.length > 0 && <span><i className="recorrido-leyenda-ruta" />Punto de la ruta</span>}
        {datos.polilinea.length > 1 && <span><i style={{ background: '#3b82f6', borderRadius: 2, height: 4, width: 16, border: 0, boxShadow: 'none' }} />Recorrido</span>}
      </div>
    </div>
  );
}
