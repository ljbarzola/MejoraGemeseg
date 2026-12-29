import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { getArmasSinPuesto } from '../../../services/inventario.service';
import type { ArmaSinPuesto } from '../../../types/inventario';
import { CLASE_ARMA_LABEL } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { mensajeError } from './inventarioUi';
import '../../../components/common/chevronFila.css';
import { nombreLegible } from '../../../utils/textoNombre';
import { usePerm } from '../../../contexts/PermissionsContext';
import './inventario-contratos.css';

// Armas entregadas que todavía no están en un puesto (2026-12-17). La misma pestaña la ven Operaciones (que las ubica: botón
// «Asignar a un puesto») y Contratación Pública (solo para mirar: sin `onAsignar` no hay ninguna acción).

const COLUMNAS = [
  { key: 'arma', label: 'Arma' },
  { key: 'entidad', label: 'Entidad' },
  { key: 'orden', label: 'Orden' },
  { key: 'puestoNombre', label: 'Ubicación anotada' },
  { key: 'ciudad', label: 'Ciudad' },
  { key: 'observacion', label: 'Observación' },
];
// Entidad, Orden y Observación vienen ocultas: hoy están vacías en estas armas (se pueden elegir en «Columnas»).
const VISIBLES = ['arma', 'puestoNombre', 'ciudad'];

const ANCHO: Record<string, string> = { arma: '240px', entidad: '17%', orden: '13%', puestoNombre: '24%', ciudad: '16%', observacion: '22%' };
const cero = <span style={{ color: '#a0aec0' }}>—</span>;
const inputBusca: React.CSSProperties = { flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' };
const botonFila: React.CSSProperties = { padding: '6px 10px', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5 };

const descripcionArma = (a: ArmaSinPuesto) => [CLASE_ARMA_LABEL[a.clase], a.marca, a.calibre].filter(Boolean).join(' · ');

export default function SinPuestoTab({
  recarga = 0,
  onAsignar,
  onCantidad,
  conEnlaceOperaciones = false,
}: {
  /** Se suma cuando algo cambió (p. ej. se asignó un arma) para volver a leer la lista. */
  recarga?: number;
  /** Solo Operaciones: abre el flujo para asignar el arma a un puesto. Sin él, la pestaña es de solo lectura. */
  onAsignar?: (a: ArmaSinPuesto) => void;
  /** Cuántas armas hay, para el número de la pestaña. */
  onCantidad?: (n: number) => void;
  /** Contratación Pública: muestra el enlace «Ir a Operaciones» (si la persona tiene acceso). */
  conEnlaceOperaciones?: boolean;
}) {
  const { canView } = usePerm();
  const prefs = useColumnPreferences('inv-sin-puesto-v2', VISIBLES);
  const visibles = prefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('inv-sin-puesto-v2', ['serie', ...visibles]);
  const [armas, setArmas] = useState<ArmaSinPuesto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [errorPrefs, setErrorPrefs] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');

  useEffect(() => {
    getArmasSinPuesto()
      .then((d) => { const lista = d ?? []; setArmas(lista); onCantidad?.(lista.length); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar las armas sin puesto.')); })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recarga]);

  const porTipo = useFiltroEntidad();
  const cf = useColumnFilters<ArmaSinPuesto>(armas.filter((a) => porTipo.coincide({ nombre: a.entidad })), [
    { key: 'serie', etiqueta: 'Serie', tipo: 'texto', getValue: (a) => a.serie },
    { key: 'arma', etiqueta: 'Arma', tipo: 'valores', getValues: (a) => { const d = descripcionArma(a); return d ? { valor: d, etiqueta: d } : null; } },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', vacio: 'Sin entidad', getValues: (a) => (a.entidad ? { valor: a.entidad, etiqueta: a.entidad } : null) },
    { key: 'orden', etiqueta: 'Orden', tipo: 'valores', vacio: 'Sin orden', getValues: (a) => (a.contratoNumero ? { valor: a.contratoNumero, etiqueta: a.contratoNumero } : null) },
    { key: 'puestoNombre', etiqueta: 'Ubicación anotada', tipo: 'valores', vacio: 'Sin nombre', getValues: (a) => (a.puestoNombre ? { valor: a.puestoNombre, etiqueta: a.puestoNombre } : null) },
    { key: 'ciudad', etiqueta: 'Ciudad', tipo: 'valores', vacio: 'Sin ciudad', getValues: (a) => (a.ciudad ? { valor: a.ciudad, etiqueta: a.ciudad } : null) },
    { key: 'observacion', etiqueta: 'Observación', tipo: 'texto', getValue: (a) => a.observacionCorta ?? a.observacion ?? '' },
  ]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((a) => !q || `${a.serie} ${a.entidad ?? ''} ${a.contratoNumero ?? ''} ${a.puestoNombre ?? ''} ${a.ciudad ?? ''} ${a.observacion ?? ''}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;

  const celda = (k: string, a: ArmaSinPuesto) => {
    switch (k) {
      case 'arma': return <span style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{descripcionArma(a) || cero}</span>;
      case 'entidad': return a.entidad ? <span style={{ fontSize: '0.85rem' }}>{a.entidad}</span> : cero;
      case 'orden': return a.contratoNumero ? <span style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>{a.contratoNumero}</span> : cero;
      case 'puestoNombre': return a.puestoNombre ? <span style={{ fontSize: '0.85rem' }}>{nombreLegible(a.puestoNombre)}</span> : cero;
      case 'ciudad': return a.ciudad ? <span style={{ fontSize: '0.85rem' }}>{nombreLegible(a.ciudad)}</span> : cero;
      case 'observacion': {
        const corta = a.observacionCorta ?? a.observacion;
        return corta ? <span style={{ fontSize: '0.82rem', color: '#4a5568' }} title={a.observacion ?? undefined}>{corta}</span> : cero;
      }
      default: return null;
    }
  };

  return (
    <>
      {(error || errorPrefs) && <div className="form-error" style={{ marginBottom: 16 }}>{error || errorPrefs}</div>}
      <p className="inv-ayuda-pestana">
        <span>Armas con ubicación anotada que falta asociar a un puesto. Operaciones las confirma.</span>
        {conEnlaceOperaciones && canView('OPERACIONES') && <Link to="/operaciones/inventario?pestana=sinpuesto" className="enlace-tabla">Ir a Operaciones</Link>}
      </p>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por serie, entidad, orden o ubicación..." aria-label="Buscar armas sin puesto" style={inputBusca} />
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={prefs.visible}
            pinned={prefs.pinned}
            maxPinned={prefs.maxPinned}
            fixedLabel="Serie"
            onApply={async (keys, fijas) => {
              const guardado = await prefs.set(keys, fijas);
              setErrorPrefs(guardado ? '' : 'Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando armas...</div>
        ) : armas.length === 0 ? (
          <div className="empty-state">No hay armas por confirmar: todas están en un puesto.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table cf-pegado" ref={tablaRef} data-fijas={prefs.fijas} aria-label="Armas por confirmar">
              <thead>
                <tr>
                  <th style={{ width: 150 }}>Serie <ColumnFilter cf={cf} col="serie" orden={cf.ordenDe('serie')} /></th>
                  {visibles.map((k) => <th key={k} style={{ width: ANCHO[k] }}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>)}
                  {onAsignar && <th className="col-acciones col-acciones--ancha" style={{ width: 200, textAlign: 'left' }} title="Acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={visibles.length + (onAsignar ? 2 : 1)} mensaje="No hay armas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{a.serie}</td>
                    {visibles.map((k) => <td key={k}>{celda(k, a)}</td>)}
                    {onAsignar && (
                      <td className="col-acciones col-acciones--ancha" style={{ textAlign: 'left' }}>
                        <button type="button" className="btn-secondary" style={botonFila} title="Elegir el puesto donde está esta arma" onClick={() => onAsignar(a)}>
                          <MapPin size={13} /> Asignar a un puesto
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
