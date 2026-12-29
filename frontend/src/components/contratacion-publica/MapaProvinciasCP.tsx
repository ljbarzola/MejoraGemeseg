import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { ChevronDown, ChevronRight } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import { LIMITES_ECUADOR, capaBase } from '../ventas/mapa/mapa-comun';
import { dinero } from '../ventas/dashboard/DashboardBits';

// Mapa por provincia del Dashboard de Contratación Pública (2026-12-09; v3.1 2026-12-16). Cada provincia se pinta de claro a oscuro
// según la cifra elegida. Al pasar el ratón se ven las entidades de esa provincia (lista corta) y al hacer clic se abre la lista con
// esas entidades (`onElegir`). Límites: geoBoundaries (CC0, `assets/ecuador-provincias.json`); fondo OpenStreetMap. Galápagos queda
// fuera del encuadre y sale en la lista de al lado. Escala azul de un solo tono (dato neutro: el rojo es para alarmas).

export interface ProvinciaMapa {
  provincia: string;
  entidades: number;
  publicas: number;
  privadas: number;
  ordenes?: number;
  puestos: number;
  valor: number;
  /** Nombres de las entidades (para la lista corta del cuadro). */
  nombres?: string[];
  /** Cada entidad de la provincia con sus puestos y su dinero (lista desplegable de la derecha). */
  detalle?: { id: number; nombre: string; puestos: number; valor: number }[];
}
type Metrica = 'entidades' | 'puestos' | 'valor';

const CLARO: [number, number, number] = [214, 230, 250];
const OSCURO: [number, number, number] = [26, 63, 128];
const mezcla = (t: number) => `rgb(${CLARO.map((c, i) => Math.round(c + (OSCURO[i] - c) * t)).join(',')})`;

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

const cifra = (p: ProvinciaMapa, m: Metrica) => (m === 'entidades' ? p.entidades : m === 'puestos' ? p.puestos : p.valor);
const texto = (v: number, m: Metrica) => (m === 'valor' ? dinero(v) : String(v));
const MAX_NOMBRES = 6;

function tooltipHtml(nombre: string, p: ProvinciaMapa | undefined, etiquetaValor: string, clic: boolean) {
  if (!p) return `<strong>${esc(nombre)}</strong><br/><span style="color:#718096">Sin entidades</span>`;
  const nombres = p.nombres ?? [];
  const lista = nombres.length
    ? `<ul style="margin:4px 0 2px;padding-left:16px">${nombres.slice(0, MAX_NOMBRES).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>${nombres.length > MAX_NOMBRES ? `<span style="color:#718096">y ${nombres.length - MAX_NOMBRES} más</span><br/>` : ''}`
    : '';
  const ordenes = p.ordenes != null ? ` · ${plural(p.ordenes, 'orden', 'órdenes')}` : '';
  return `<strong>${esc(nombre)}: ${plural(p.entidades, 'entidad', 'entidades')}</strong>${lista}`
    + `<span style="color:#4a5568">${plural(p.puestos, 'puesto', 'puestos')}${ordenes} · ${dinero(p.valor)} ${esc(etiquetaValor)}</span>`
    + (clic ? '<br/><span style="color:#2b6cb0;font-weight:600">Clic para ver la lista</span>' : '');
}

export default function MapaProvinciasCP({ provincias, etiquetaValor = 'del mes', onElegir, onEntidad }: {
  provincias: ProvinciaMapa[];
  /** Cómo se llama el dinero del mapa («del mes»). */
  etiquetaValor?: string;
  /** Clic en una provincia (mapa o lista): abre la lista de esas entidades. */
  onElegir?: (provincia: string) => void;
  /** Clic en una entidad de la lista desplegada: abre su ficha. */
  onEntidad?: (id: number) => void;
}) {
  const [abiertas, setAbiertas] = useState<string[]>([]);
  const [metrica, setMetrica] = useState<Metrica>('entidades');
  const [geo, setGeo] = useState<GeoJSON.FeatureCollection | null>(null);
  const [falloGeo, setFalloGeo] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capa = useRef<L.GeoJSON | null>(null);
  const elegir = useRef(onElegir);
  elegir.current = onElegir;

  const METRICAS: { clave: Metrica; etiqueta: string; titulo: string }[] = [
    { clave: 'entidades', etiqueta: 'Entidades', titulo: 'Entidades por provincia' },
    { clave: 'puestos', etiqueta: 'Puestos', titulo: 'Puestos por provincia' },
    { clave: 'valor', etiqueta: `$ ${etiquetaValor}`, titulo: `$ ${etiquetaValor} por provincia` },
  ];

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
    const m = L.map(contenedor.current, { minZoom: 5, maxBounds: L.latLngBounds(LIMITES_ECUADOR).pad(0.6), scrollWheelZoom: false, zoomSnap: 0.1 });
    capaBase().setOpacity(0.5).addTo(m); // el fondo se atenúa para que las provincias de color resalten
    m.fitBounds(LIMITES_ECUADOR);
    mapa.current = m;
    const t = setTimeout(() => { m.invalidateSize(); m.fitBounds(LIMITES_ECUADOR); }, 120);
    // El mapa toma el alto de la lista de al lado: cuando cambia, se vuelve a encuadrar.
    const ro = new ResizeObserver(() => { m.invalidateSize(); m.fitBounds(LIMITES_ECUADOR); });
    ro.observe(contenedor.current);
    return () => { clearTimeout(t); ro.disconnect(); m.remove(); mapa.current = null; capa.current = null; };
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
          ? { color: '#fff', weight: 1.2, fillColor: mezcla(0.15 + 0.85 * (v / maximo)), fillOpacity: 0.85 }
          : { color: '#a0aec0', weight: 1, fillColor: '#edf2f7', fillOpacity: 0.28 };
      },
      onEachFeature: (f, layer) => {
        const nombre = String(f.properties?.n ?? '');
        const p = porNombre.get(sinTildes(nombre));
        layer.bindTooltip(tooltipHtml(p?.provincia ?? nombre, p, etiquetaValor, !!p && !!elegir.current), { sticky: true });
        if (p) {
          layer.on('click', () => elegir.current?.(p.provincia));
          layer.on('mouseover', () => (layer as L.Path).setStyle({ weight: 2.4, color: '#100F31' }));
          layer.on('mouseout', () => g.resetStyle(layer as L.Path));
        }
      },
    }).addTo(m);
    capa.current = g;
  }, [geo, porNombre, metrica, maximo, etiquetaValor]);

  const galapagos = porNombre.get('galapagos');
  const titulo = METRICAS.find((x) => x.clave === metrica)!.titulo;

  return (
    <div className="mapa-cp">
      <div className="mapa-cp-mapa">
        <div className="mapa-cp-metricas" role="group" aria-label="Qué pintar en el mapa">
          {METRICAS.map((x) => (
            <button key={x.clave} type="button" className={`mapa-cp-metrica${metrica === x.clave ? ' activa' : ''}`} aria-pressed={metrica === x.clave} title={x.titulo} onClick={() => setMetrica(x.clave)}>
              {x.etiqueta}
            </button>
          ))}
        </div>
        <div ref={contenedor} className={`mapa-cp-lienzo${onElegir ? ' mapa-cp-lienzo--clic' : ''}`} role="img" aria-label={`Mapa de Ecuador: ${titulo.toLowerCase()}`} />
        {falloGeo && <p className="mapa-cp-nota">No se pudieron cargar los límites de las provincias; la lista de la derecha sigue siendo válida.</p>}
        <div className="mapa-cp-leyenda" aria-hidden="true">
          <span>0</span>
          <span className="mapa-cp-gradiente" style={{ background: `linear-gradient(90deg, ${mezcla(0.15)}, ${mezcla(1)})` }} />
          <span>{texto(maximo, metrica)}</span>
        </div>
      </div>

      {/* La lista mide lo mismo que el mapa y se desplaza dentro de su caja (2026-12-29, Leidy). */}
      <div className="mapa-cp-lista">
        <div className="mapa-cp-caja">
        <h4>{titulo}</h4>
        <div className="mapa-cp-scroll" tabIndex={0} role="region" aria-label={titulo}>
        {ranking.length === 0 ? (
          <p className="mapa-cp-nota">Ninguna provincia tiene datos con estos filtros.</p>
        ) : (
          <ol>
            {ranking.map((p) => {
              const abierta = abiertas.includes(p.provincia);
              const detalle = [...(p.detalle ?? [])].sort((a, b) => (metrica === 'puestos' ? b.puestos - a.puestos : b.valor - a.valor) || a.nombre.localeCompare(b.nombre, 'es'));
              const cuerpo = (
                <>
                  <div className="mapa-cp-fila">
                    <span className="mapa-cp-nombre" title={p.nombres?.join(', ') ?? p.provincia}>{p.provincia}</span>
                    <strong>{texto(cifra(p, metrica), metrica)}</strong>
                  </div>
                  <div className="mapa-cp-barra"><div style={{ width: `${Math.max(3, Math.round((cifra(p, metrica) / maximo) * 100))}%`, background: mezcla(0.15 + 0.85 * (cifra(p, metrica) / maximo)) }} /></div>
                  <div className="mapa-cp-resumen">
                    {[
                      metrica !== 'entidades' ? plural(p.entidades, 'entidad', 'entidades') : '',
                      metrica !== 'puestos' ? plural(p.puestos, 'puesto', 'puestos') : '',
                      metrica !== 'valor' ? `${dinero(p.valor)} ${etiquetaValor}` : '',
                    ].filter(Boolean).join(' · ')}
                  </div>
                </>
              );
              return (
                <li key={p.provincia}>
                  <div className="mapa-cp-provincia">
                    {detalle.length > 0 && (
                      <button type="button" className="mapa-cp-abrir" aria-expanded={abierta} aria-label={`${abierta ? 'Ocultar' : 'Ver'} las entidades de ${p.provincia}`} title={abierta ? 'Ocultar entidades' : 'Ver qué entidades son'}
                        onClick={() => setAbiertas((l) => (abierta ? l.filter((x) => x !== p.provincia) : [...l, p.provincia]))}>
                        {abierta ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </button>
                    )}
                    <div className="mapa-cp-cuerpo">
                      {onElegir ? <button type="button" className="mapa-cp-item" onClick={() => onElegir(p.provincia)} title={`Abrir en Entidades: ${plural(p.entidades, 'entidad', 'entidades')} de ${p.provincia}`}>{cuerpo}</button> : cuerpo}
                    </div>
                  </div>
                  {abierta && (
                    <ul className="mapa-cp-entidades">
                      {detalle.map((e) => (
                        <li key={e.id}>
                          {onEntidad ? <button type="button" className="cp3-link" onClick={() => onEntidad(e.id)}>{e.nombre}</button> : <span>{e.nombre}</span>}
                          <span className="mapa-cp-entidad-cifras">{plural(e.puestos, 'puesto', 'puestos')} · <b>{dinero(e.valor)}</b></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {galapagos && <p className="mapa-cp-nota">Galápagos no se ve en el mapa: {plural(galapagos.entidades, 'entidad', 'entidades')}, {plural(galapagos.puestos, 'puesto', 'puestos')}.</p>}
        </div>
        </div>
      </div>
    </div>
  );
}
