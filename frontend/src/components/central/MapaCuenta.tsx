import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { capaBase } from '../ventas/mapa/mapa-comun';

/** Un solo punto: dónde está la cuenta que dio la alarma. */
export default function MapaCuenta({ lat, lng }: { lat: number; lng: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const mapa = L.map(ref.current, { scrollWheelZoom: false }).setView([lat, lng], 15);
    capaBase().addTo(mapa);
    L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 2, fillColor: '#c53030', fillOpacity: 1 }).addTo(mapa);
    return () => { mapa.remove(); };
  }, [lat, lng]);
  return <div ref={ref} className="central-mapa" aria-label="Mapa de la cuenta" />;
}
