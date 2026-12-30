import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Info, RefreshCw } from 'lucide-react';
import { Tarjeta, dinero } from '../ventas/dashboard/DashboardBits';
import { usePuedeIr } from '../../hooks/usePuedeIr';

/**
 * Panel «Pendientes y recomendaciones» (M-055): pieza COMÚN para cualquier módulo. Cada módulo arma su lista con reglas fijas
 * (el servidor devuelve `Pendiente[]`, ver backend `common/utils/pendientes.util.ts`) y aquí solo se dibuja: una fila por
 * pendiente, con su gravedad, qué pasa, qué hacer y un botón que lleva a la pantalla donde se resuelve.
 *
 *   <PanelPendientes cargar={getPendientesContabilidad} />
 *
 * Si la lista está vacía muestra «Todo al día». Un error de carga se dice corto y con «Reintentar».
 */
export interface PendienteFila {
  clave: string;
  titulo: string;
  detalle: string;
  cantidad: number;
  monto?: number;
  gravedad: 'alta' | 'media' | 'baja';
  enlace: string;
  accion: string;
}

const COLOR = { alta: '#c53030', media: '#b7791f', baja: '#718096' } as const;
const FONDO = { alta: '#fff5f5', media: '#fffaf0', baja: '#f7fafc' } as const;
const ETIQUETA = { alta: 'Urgente', media: 'Atender', baja: 'Revisar' } as const;
const MAX_VISIBLES = 4;

export default function PanelPendientes({
  cargar, titulo = 'Pendientes y recomendaciones', recarga, maxVisibles = MAX_VISIBLES,
}: {
  /** Pide la lista al servidor. Cambia `recarga` (p. ej. el filtro de empresas) para volver a pedirla. */
  cargar: () => Promise<{ pendientes: PendienteFila[]; revisadas?: number }>;
  titulo?: string;
  recarga?: unknown;
  /** Cuántos se ven sin pulsar «Ver los restantes» (por defecto 4). */
  maxVisibles?: number;
}) {
  const puedeIr = usePuedeIr();
  const navigate = useNavigate();
  const [lista, setLista] = useState<PendienteFila[] | null>(null);
  const [revisadas, setRevisadas] = useState<number | undefined>(undefined);
  const [error, setError] = useState(false);
  const [todos, setTodos] = useState(false);
  const vigente = useRef(0);

  const pedir = () => {
    const mia = ++vigente.current;
    setError(false);
    cargar()
      .then((r) => { if (mia === vigente.current) { setLista(r.pendientes); setRevisadas(r.revisadas); } })
      .catch(() => { if (mia === vigente.current) setError(true); });
  };
  useEffect(pedir, [recarga]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibles = lista ? (todos ? lista : lista.slice(0, maxVisibles)) : [];
  const hint = lista
    ? lista.length === 0 ? 'Nada pendiente por ahora' : `${lista.length} ${lista.length === 1 ? 'tema por atender' : 'temas por atender'}${revisadas ? ` de ${revisadas} revisados` : ''}`
    : 'Revisando…';

  return (
    <Tarjeta
      titulo={titulo}
      hint={hint}
      accion={<button type="button" className="btn-secondary icon-btn" title="Volver a revisar" aria-label="Volver a revisar los pendientes" onClick={pedir}><RefreshCw size={14} /></button>}
    >
      {error && (
        <p role="alert" style={{ margin: 0, color: '#c53030', fontSize: 13 }}>
          No se pudieron revisar los pendientes. <button type="button" className="btn-secondary" onClick={pedir} style={{ marginLeft: 8 }}>Reintentar</button>
        </p>
      )}
      {!error && lista === null && <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>Revisando…</p>}
      {lista && lista.length === 0 && (
        <p style={{ margin: 0, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, color: '#2f855a' }}><CheckCircle2 size={18} /> Todo al día: no hay nada pendiente en las reglas revisadas.</p>
      )}
      {visibles.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {visibles.map((p) => (
            <li key={p.clave} className="pend-item" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 8, background: FONDO[p.gravedad], borderLeft: `4px solid ${COLOR[p.gravedad]}` }}>
              <span style={{ color: COLOR[p.gravedad], display: 'flex' }} aria-hidden="true">{p.gravedad === 'baja' ? <Info size={18} /> : <AlertTriangle size={18} />}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: '#2d3748' }}>
                  {p.titulo}
                  <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: COLOR[p.gravedad], textTransform: 'uppercase', letterSpacing: 0.3 }}>{ETIQUETA[p.gravedad]}</span>
                  {p.monto ? <span style={{ marginLeft: 8, fontWeight: 600, color: '#4a5568' }}>{dinero(p.monto)}</span> : null}
                </div>
                <div style={{ fontSize: 12.5, color: '#4a5568', lineHeight: 1.4 }}>{p.detalle}</div>
              </div>
              {puedeIr(p.enlace) && <button type="button" className="btn-secondary" style={{ whiteSpace: 'nowrap', flexShrink: 0 }} onClick={() => navigate(p.enlace)}>{p.accion}</button>}
            </li>
          ))}
        </ul>
      )}
      {lista && lista.length > maxVisibles && (
        <button type="button" className="btn-secondary" onClick={() => setTodos((v) => !v)} style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {todos ? <><ChevronUp size={14} /> Ver menos</> : <><ChevronDown size={14} /> {lista.length - maxVisibles === 1 ? 'Ver el restante' : `Ver los ${lista.length - maxVisibles} restantes`}</>}
        </button>
      )}
    </Tarjeta>
  );
}
