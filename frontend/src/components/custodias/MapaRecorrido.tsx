import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getMapaViaje } from '../../services/custodia.service';
import { LIMITES_ECUADOR, capaBase } from '../ventas/mapa/mapa-comun';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { ClasePuntoMapa, MapaRecorrido as DatosMapa, PuntoMapa } from '../../types/custodiaSeguimiento';
import '../../styles/custodiaMonitoreo.css';

interface Estilo { color: string; radio: number; leyenda: string; peso: number }

// Colores acordados con la usuaria (Fase C): inicio azul, automáticos celeste, cumplidas verde, tardías y alertas
// amarillo, paradas no autorizadas coral, fin violeta y los puntos de la ruta en gris.
const ESTILO: Record<ClasePuntoMapa, Estilo> = {
  INICIO: { color: '#3b82f6', radio: 10, leyenda: 'Inicio', peso: 8 },
  AUTO: { color: '#7dd3fc', radio: 4, leyenda: 'Ubicación automática', peso: 1 },
  MARCACION: { color: '#22c55e', radio: 8, leyenda: 'Marcación cumplida', peso: 5 },
  MARCACION_TARDIA: { color: '#eab308', radio: 8, leyenda: 'Marcación tardía o alerta', peso: 6 },
  ALERTA: { color: '#eab308', radio: 8, leyenda: 'Marcación tardía o alerta', peso: 6 },
  PARADA: { color: '#94a3b8', radio: 7, leyenda: 'Parada autorizada', peso: 4 },
  PARADA_NO_AUTORIZADA: { color: '#ff6f61', radio: 9, leyenda: 'Parada no autorizada', peso: 7 },
  PUNTO: { color: '#718096', radio: 6, leyenda: 'Punto de control marcado', peso: 3 },
  NOVEDAD: { color: '#dd6b20', radio: 7, leyenda: 'Incidente', peso: 4 },
  FIN: { color: '#8b5cf6', radio: 10, leyenda: 'Fin', peso: 8 },
};
const ORDEN_LEYENDA: ClasePuntoMapa[] = ['INICIO', 'AUTO', 'MARCACION', 'MARCACION_TARDIA', 'PARADA', 'PARADA_NO_AUTORIZADA', 'NOVEDAD', 'PUNTO', 'FIN'];

function renglon(texto: string, fuerte = false): HTMLElement {
  const d = document.createElement(fuerte ? 'strong' : 'div');
  d.textContent = texto;
  if (fuerte) d.style.display = 'block';
  return d;
}

function globito(p: PuntoMapa): HTMLElement {
  const caja = document.createElement('div');
  caja.append(renglon(p.etiqueta, true), renglon(fechaHoraEC(p.en)));
  if (p.detalle) caja.append(renglon(p.detalle));
  if (p.intacta !== null) caja.append(renglon(p.intacta ? 'Carga y sellos intactos: Sí' : 'Carga y sellos intactos: No'));
  if (p.precisionM !== null) caja.append(renglon(`Precisión: ±${Math.round(p.precisionM)} m`));
  return caja;
}

/**
 * Mapa del recorrido de un viaje (Fase C): su ubicación a lo largo del tiempo, con la línea recorrida, las marcaciones,
 * las paradas y las alertas, cada una con el color de su clase. Se pide al servidor ya clasificado
 * (GET /custodias/:id/mapa). Mientras el viaje va en camino se actualiza solo cada 30 s con la pestaña a la vista.
 */
export default function MapaRecorrido({ custodiaId, estado }: { custodiaId: number; estado: string }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capa = useRef<L.LayerGroup | null>(null);
  const encuadrado = useRef(false);
  const [datos, setDatos] = useState<DatosMapa | null>(null);
  const [fallo, setFallo] = useState(false);

  const cargar = useCallback(() => {
    getMapaViaje(custodiaId)
      .then((d) => { setDatos(d); setFallo(false); })
      .catch(() => setFallo(true));
  }, [custodiaId]);

  useEffect(() => { setDatos(null); encuadrado.current = false; cargar(); }, [cargar]);
  useEffect(() => {
    if (estado !== 'EN_CAMINO') return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, 30_000);
    return () => window.clearInterval(t);
  }, [estado, cargar]);

  const hayMapa = !!datos && (datos.puntos.length > 0 || datos.polilinea.length > 0 || datos.rutaPuntos.length > 0);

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
    // Si hay datos ya, se dibujan en el efecto de abajo (corre después de éste en el mismo montaje).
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

    // Referencia: los puntos de la ruta con coordenadas, en gris y hueco.
    for (const r of datos.rutaPuntos) {
      L.circleMarker([r.lat, r.lng], { radius: 6, color: '#718096', weight: 2, fillColor: '#e2e8f0', fillOpacity: 0.9 })
        .bindTooltip(`Ruta: ${r.nombre}`).addTo(g);
      todos.push([r.lat, r.lng]);
    }
    if (datos.polilinea.length > 1) {
      L.polyline(datos.polilinea, { color: '#3b82f6', weight: 3, opacity: 0.65 }).addTo(g);
    }
    // Los puntos importantes se dibujan encima de los automáticos.
    const orden = [...datos.puntos].sort((a, b) => ESTILO[a.clase].peso - ESTILO[b.clase].peso);
    for (const p of orden) {
      const e = ESTILO[p.clase];
      L.circleMarker([p.lat, p.lng], {
        radius: e.radio, color: p.clase === 'AUTO' ? e.color : '#fff', weight: p.clase === 'AUTO' ? 1 : 2, fillColor: e.color, fillOpacity: 1,
      }).bindPopup(globito(p)).bindTooltip(p.etiqueta).addTo(g);
      todos.push([p.lat, p.lng]);
    }
    for (const [lat, lng] of datos.polilinea) todos.push([lat, lng]);

    // Se encuadra una sola vez: las actualizaciones de cada 30 s no deben mover el mapa a quien lo está mirando.
    if (!encuadrado.current && todos.length) {
      encuadrado.current = true;
      if (todos.length === 1) m.setView(todos[0], 14);
      else m.fitBounds(L.latLngBounds(todos), { padding: [30, 30], maxZoom: 16 });
    }
  }, [datos, hayMapa]);

  if (!datos) return fallo ? <div style={{ fontSize: '0.8rem', color: '#a0aec0' }}>No se pudo cargar el mapa del recorrido.</div> : null;
  if (!hayMapa) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>Todavía no hay ubicaciones registradas de este viaje.</div>;

  const presentes = new Set(datos.puntos.map((p) => ESTILO[p.clase].leyenda));
  const leyenda = ORDEN_LEYENDA.filter((c) => presentes.has(ESTILO[c].leyenda)).filter((c, i, a) => a.findIndex((x) => ESTILO[x].leyenda === ESTILO[c].leyenda) === i);
  return (
    <div>
      <div ref={contenedor} className="recorrido-mapa" role="img" aria-label="Mapa del recorrido del viaje" />
      <div className="recorrido-leyenda" aria-label="Leyenda del mapa">
        {leyenda.map((c) => <span key={c}><i style={{ background: ESTILO[c].color }} />{ESTILO[c].leyenda}</span>)}
        {datos.rutaPuntos.length > 0 && <span><i className="recorrido-leyenda-ruta" />Punto de la ruta</span>}
        {datos.polilinea.length > 1 && <span><i style={{ background: '#3b82f6', borderRadius: 2, height: 4, width: 16, border: 0, boxShadow: 'none' }} />Recorrido</span>}
      </div>
    </div>
  );
}
