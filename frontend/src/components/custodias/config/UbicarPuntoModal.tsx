import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Search } from 'lucide-react';
import { buscarUbicaciones, type UbicacionOportunidad } from '../../../services/ventas.service';
import { ESTILO_PIN, LIMITES_ECUADOR, capaBase } from '../../ventas/mapa/mapa-comun';
import ErrorBanner from '../../common/ErrorBanner';
import '../../../styles/custodiaMonitoreo.css';

const nombreCorto = (u: UbicacionOportunidad) => u.name?.trim() || u.address?.split(',')[0]?.trim() || u.city || 'Lugar encontrado';

/**
 * «Ubicar en el mapa» un punto de una ruta (Configuración › Rutas): se hace clic en el mapa (o se busca un lugar y se
 * elige) y el punto queda con sus dos coordenadas. Con «Quitar ubicación» el punto vuelve a no tener ninguna: o las
 * dos o ninguna. Se abre encima de la ventana de la ruta.
 */
export default function UbicarPuntoModal({ nombrePunto, lat, lng, onElegir, onQuitar, onClose, buscarLugares = buscarUbicaciones }: {
  nombrePunto: string;
  lat: number | null;
  lng: number | null;
  onElegir: (lat: number, lng: number) => void;
  onQuitar: () => void;
  onClose: () => void;
  /** Buscador a usar (por defecto el de Ventas, que pide permiso de Ventas). */
  buscarLugares?: typeof buscarUbicaciones;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const pin = useRef<L.Marker | null>(null);
  const [punto, setPunto] = useState<{ lat: number; lng: number } | null>(lat !== null && lng !== null ? { lat, lng } : null);
  const [busca, setBusca] = useState('');
  const [resultados, setResultados] = useState<UbicacionOportunidad[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');

  // Escape cierra solo esta ventana (la de la ruta, debajo, no se entera).
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [onClose]);

  useEffect(() => {
    if (!contenedor.current || mapa.current) return;
    const m = L.map(contenedor.current, { maxBounds: L.latLngBounds(LIMITES_ECUADOR).pad(0.5), minZoom: 5 });
    capaBase().addTo(m);
    if (punto) m.setView([punto.lat, punto.lng], 15);
    else m.fitBounds(LIMITES_ECUADOR);
    m.on('click', (e: L.LeafletMouseEvent) => setPunto({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) }));
    mapa.current = m;
    const t = window.setTimeout(() => m.invalidateSize(), 150);
    return () => { window.clearTimeout(t); m.remove(); mapa.current = null; pin.current = null; };
    // El mapa se crea una vez; el punto inicial solo decide el encuadre de arranque.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    if (!punto) { pin.current?.remove(); pin.current = null; return; }
    if (pin.current) {
      pin.current.setLatLng([punto.lat, punto.lng]);
    } else {
      pin.current = L.marker([punto.lat, punto.lng], { icon: L.divIcon(ESTILO_PIN), draggable: true }).addTo(m);
      pin.current.on('dragend', () => {
        const p = pin.current?.getLatLng();
        if (p) setPunto({ lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)) });
      });
    }
  }, [punto]);

  async function buscar() {
    const q = busca.trim();
    if (q.length < 3) { setError('Escribe al menos 3 letras para buscar un lugar.'); return; }
    setError('');
    setBuscando(true);
    try {
      const lista = await buscarLugares(q);
      setResultados(lista);
      if (lista.length === 0) setError('No se encontró ese lugar. Haz clic directamente en el mapa.');
    } catch {
      setResultados([]);
      setError('No se pudo buscar el lugar. Haz clic directamente en el mapa.');
    } finally {
      setBuscando(false);
    }
  }

  function elegirResultado(u: UbicacionOportunidad) {
    setPunto({ lat: u.lat, lng: u.lng });
    setResultados([]);
    mapa.current?.setView([u.lat, u.lng], 15);
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Ubicar el punto en el mapa" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Ubicar en el mapa{nombrePunto ? `: ${nombrePunto}` : ''}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          <div className="form-group" data-sin-cambios>
            <label htmlFor="ubicar-buscar">Buscar un lugar</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input id="ubicar-buscar" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void buscar(); } }} placeholder="Ej: Peaje de Taura" style={{ flex: 1, minWidth: 0 }} />
              <button type="button" className="btn-secondary" onClick={() => void buscar()} disabled={buscando} style={{ padding: '6px 14px', fontSize: '0.82rem' }}>
                <Search size={14} /> {buscando ? 'Buscando…' : 'Buscar'}
              </button>
            </div>
            {resultados.length > 0 && (
              <ul className="ubicar-resultados">
                {resultados.slice(0, 6).map((u, i) => (
                  <li key={`${u.osmId ?? i}`}><button type="button" onClick={() => elegirResultado(u)}>{nombreCorto(u)}{u.city ? ` · ${u.city}` : ''}</button></li>
                ))}
              </ul>
            )}
          </div>
          <div ref={contenedor} className="ubicar-mapa" role="application" aria-label="Mapa: haz clic para poner el punto" />
          <p style={{ margin: 0, fontSize: '0.8rem', color: '#718096' }}>
            {punto ? `Punto elegido: ${punto.lat}, ${punto.lng}. Puedes arrastrarlo o hacer clic en otro sitio.` : 'Haz clic en el mapa para poner el punto.'}
          </p>
        </div>
        <div className="modal-actions">
          {lat !== null && lng !== null && (
            <button type="button" className="btn-secondary" onClick={onQuitar} style={{ marginRight: 'auto' }}>Quitar ubicación</button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="button" className="auth-btn" disabled={!punto} onClick={() => punto && onElegir(punto.lat, punto.lng)}>Usar este lugar</button>
        </div>
      </div>
    </div>
  );
}
