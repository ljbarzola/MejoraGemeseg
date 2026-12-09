import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LIMITES_ECUADOR, capaBase } from '../ventas/mapa/mapa-comun';
import { dinero } from '../ventas/dashboard/DashboardBits';
import type { DashboardCP } from '../../services/contratacion-publica.service';

// Mapa de calor por provincia del Dashboard de Contratación Pública (2026-12-09): cada provincia se pinta de
// más claro a más oscuro según la cifra que se elija (entidades, puestos o valor vigente). Los límites vienen
// de geoBoundaries (licencia CC0, `assets/ecuador-provincias.json`, simplificado) y el fondo es OpenStreetMap:
// sin llaves de pago. Galápagos queda fuera del encuadre (alejaría todo el mapa): sale en la lista de al lado.

type Provincia = DashboardCP['mapa']['provincias'][number];
type Metrica = 'entidades' | 'puestos' | 'valor';

const METRICAS: { clave: Metrica; etiqueta: string; titulo: string }[] = [
  { clave: 'entidades', etiqueta: 'Entidades', titulo: 'Cuántas entidades hay en cada provincia' },
  { clave: 'puestos', etiqueta: 'Puestos', titulo: 'Puestos de servicio de los contratos activos' },
  { clave: 'valor', etiqueta: 'Valor vigente', titulo: 'Valor de los contratos vigentes hoy' },
];

// De amarillo claro al rojo-naranja de Gemeseg (--naranja #EE3B1B, más oscuro al final): se distingue bien sobre el mapa.
const CLARO: [number, number, number] = [254, 224, 160];
const OSCURO: [number, number, number] = [190, 30, 15];
const mezcla = (t: number) => `rgb(${CLARO.map((c, i) => Math.round(c + (OSCURO[i] - c) * t)).join(',')})`;

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const cifra = (p: Provincia, m: Metrica) => (m === 'entidades' ? p.entidades : m === 'puestos' ? p.puestos : p.valor);
const texto = (v: number, m: Metrica) => (m === 'valor' ? dinero(v) : String(v));

const tooltipHtml = (nombre: string, p: Provincia | undefined) =>
  p
    ? `<strong>${nombre}</strong><br/>${p.entidades} entidad(es): ${p.publicas} pública(s) · ${p.privadas} privada(s)<br/>${p.puestos} puesto(s) · ${dinero(p.valor)} vigente`
    : `<strong>${nombre}</strong><br/><span style="color:#718096">Sin entidades</span>`;

export default function MapaProvinciasCP({ provincias }: { provincias: Provincia[] }) {
  const [metrica, setMetrica] = useState<Metrica>('entidades');
  const [geo, setGeo] = useState<GeoJSON.FeatureCollection | null>(null);
  const [falloGeo, setFalloGeo] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capa = useRef<L.GeoJSON | null>(null);

  // Los límites pesan ~150 KB: se piden solo al abrir esta pantalla.
  useEffect(() => {
    let vivo = true;
    import('../../assets/ecuador-provincias.json')
      .then((m) => { if (vivo) setGeo(m.default as unknown as GeoJSON.FeatureCollection); })
      .catch(() => { if (vivo) setFalloGeo(true); });
    return () => { vivo = false; };
  }, []);

  const porNombre = useMemo(() => new Map(provincias.map((p) => [sinTildes(p.provincia), p])), [provincias]);
  const maximo = Math.max(1, ...provincias.map((p) => cifra(p, metrica)));
  const ranking = useMemo(
    () => [...provincias].filter((p) => cifra(p, metrica) > 0).sort((a, b) => cifra(b, metrica) - cifra(a, metrica)),
    [provincias, metrica],
  );

  useEffect(() => {
    if (!contenedor.current) return;
    const m = L.map(contenedor.current, { minZoom: 5, maxBounds: L.latLngBounds(LIMITES_ECUADOR).pad(0.6), scrollWheelZoom: false });
    capaBase().setOpacity(0.5).addTo(m); // el fondo se atenúa para que las provincias de color resalten
    m.fitBounds(LIMITES_ECUADOR);
    mapa.current = m;
    const t = setTimeout(() => { m.invalidateSize(); m.fitBounds(LIMITES_ECUADOR); }, 120);
    return () => { clearTimeout(t); m.remove(); mapa.current = null; capa.current = null; };
  }, []);

  useEffect(() => {
    const m = mapa.current;
    if (!m || !geo) return;
    capa.current?.remove();
    const g = L.geoJSON(geo, {
      style: (f) => {
        const p = porNombre.get(sinTildes(String(f?.properties?.n ?? '')));
        const v = p ? cifra(p, metrica) : 0;
        return v > 0
          ? { color: '#fff', weight: 1.2, fillColor: mezcla(0.12 + 0.88 * (v / maximo)), fillOpacity: 0.82 }
          : { color: '#a0aec0', weight: 1, fillColor: '#edf2f7', fillOpacity: 0.28 };
      },
      onEachFeature: (f, layer) => {
        const nombre = String(f.properties?.n ?? '');
        layer.bindTooltip(tooltipHtml(nombre, porNombre.get(sinTildes(nombre))), { sticky: true });
      },
    }).addTo(m);
    capa.current = g;
  }, [geo, porNombre, metrica, maximo]);

  const galapagos = porNombre.get('galapagos');

  return (
    <div className="mapa-cp">
      <div className="mapa-cp-mapa">
        <div className="mapa-cp-metricas" role="group" aria-label="Qué pintar en el mapa">
          {METRICAS.map((x) => (
            <button
              key={x.clave}
              type="button"
              className={`mapa-cp-metrica${metrica === x.clave ? ' activa' : ''}`}
              aria-pressed={metrica === x.clave}
              title={x.titulo}
              onClick={() => setMetrica(x.clave)}
            >
              {x.etiqueta}
            </button>
          ))}
        </div>
        <div ref={contenedor} className="mapa-cp-lienzo" role="img" aria-label="Mapa de calor de Ecuador por provincia" />
        {falloGeo && <p className="mapa-cp-nota">No se pudieron cargar los límites de las provincias; la lista de la derecha sigue siendo válida.</p>}
        <div className="mapa-cp-leyenda" aria-hidden="true">
          <span>0</span>
          <span className="mapa-cp-gradiente" />
          <span>{texto(maximo, metrica)}</span>
        </div>
      </div>

      <div className="mapa-cp-lista">
        <h4>{METRICAS.find((x) => x.clave === metrica)!.titulo}</h4>
        {ranking.length === 0 ? (
          <p className="mapa-cp-nota">Ninguna provincia tiene {metrica === 'valor' ? 'valor de contratos vigentes' : metrica === 'puestos' ? 'puestos en contratos activos' : 'entidades'}.</p>
        ) : (
          <ol>
            {ranking.slice(0, 12).map((p) => (
              <li key={p.provincia}>
                <div className="mapa-cp-fila">
                  <span className="mapa-cp-nombre" title={p.provincia}>{p.provincia}</span>
                  <strong>{texto(cifra(p, metrica), metrica)}</strong>
                </div>
                <div className="mapa-cp-barra"><div style={{ width: `${Math.max(3, Math.round((cifra(p, metrica) / maximo) * 100))}%`, background: mezcla(0.12 + 0.88 * (cifra(p, metrica) / maximo)) }} /></div>
              </li>
            ))}
          </ol>
        )}
        {galapagos && <p className="mapa-cp-nota">Galápagos no se ve en el mapa (queda lejos del continente): {galapagos.entidades} entidad(es), {galapagos.puestos} puesto(s).</p>}
      </div>
    </div>
  );
}
