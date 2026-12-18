import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { getPorProvincia, guardarUmbralPuestos } from '../../../services/permisos.service';
import type { FilaProvincia, NivelProvincia, PermisoDeProvincia, TipoPermiso } from '../../../types/permisos';
import { ESTADO_PERMISO_LABEL } from '../../../types/permisos';
import { PROVINCIAS } from '../../../utils/entidadClasificacion';
import { COLOR_ESTADO_PERMISO, COLOR_NIVEL, ORDEN_NIVEL, formatoFecha, mensajeError } from './permisosUi';

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Estado de un permiso de la provincia: «Vigente · 2 sep 2027» o «No cargado». */
function CeldaPermiso({ p }: { p: PermisoDeProvincia | null }) {
  if (!p) return <span style={{ color: '#a0aec0', whiteSpace: 'nowrap' }}>No cargado</span>;
  const c = COLOR_ESTADO_PERMISO[p.estado];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{ESTADO_PERMISO_LABEL[p.estado]}</span>
      {p.venceEl && <span style={{ whiteSpace: 'nowrap', fontSize: '0.82rem', color: '#4a5568' }}>{formatoFecha(p.venceEl)}</span>}
    </span>
  );
}

/**
 * «Por provincia»: una fila por provincia con puestos activos (públicos y privados). Rojo si hay puestos y falta un permiso
 * vigente de la provincia; amarillo si llega al límite de puestos y falta el permiso de sucursal. Es la única lista de chequeo.
 */
export default function PorProvinciaTab({
  puedeEscribir,
  tipos,
  recarga,
  onAgregar,
  onError,
  onAviso,
}: {
  puedeEscribir: boolean;
  tipos: TipoPermiso[];
  /** Cambia cuando se guardó un permiso: vuelve a calcular. */
  recarga: number;
  onAgregar: (preset: { tipoId?: number; provincia?: string }) => void;
  onError: (mensaje: string) => void;
  onAviso: (texto: string) => void;
}) {
  const [filas, setFilas] = useState<FilaProvincia[]>([]);
  const [umbral, setUmbral] = useState(10);
  const [umbralTexto, setUmbralTexto] = useState('10');
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await getPorProvincia();
      setFilas(r.filas);
      setUmbral(r.umbral);
      setUmbralTexto(String(r.umbral));
    } catch (err) {
      console.error(err);
      onError(mensajeError(err, 'No se pudo calcular la lista por provincia.'));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => { void cargar(); }, [cargar, recarga]);

  const cf = useColumnFilters<FilaProvincia>(filas, [
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'texto', getValue: (f) => f.provincia },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'numero', getValue: (f) => f.puestos },
    { key: 'agencia', etiqueta: 'Permiso de agencia', tipo: 'valores', vacio: 'No cargado', getValues: (f) => (f.agencia ? { valor: f.agencia.estado, etiqueta: ESTADO_PERMISO_LABEL[f.agencia.estado] } : null) },
    { key: 'sucursal', etiqueta: 'Permiso de sucursal', tipo: 'valores', vacio: 'No cargado', getValues: (f) => (f.sucursal ? { valor: f.sucursal.estado, etiqueta: ESTADO_PERMISO_LABEL[f.sucursal.estado] } : null) },
    { key: 'nivel', etiqueta: 'Qué falta', tipo: 'valores', orden: ORDEN_NIVEL, getValues: (f) => ({ valor: f.nivel, etiqueta: COLOR_NIVEL[f.nivel].texto }) },
  ]);

  const guardarUmbral = async () => {
    const n = Number(umbralTexto);
    if (!Number.isInteger(n) || n < 1 || n > 500) {
      onError('El límite debe ser un número entero entre 1 y 500.');
      return;
    }
    setGuardando(true);
    try {
      await guardarUmbralPuestos(n);
      onAviso(`Listo: se revisa el permiso de sucursal desde ${n} puestos por provincia.`);
      await cargar();
    } catch (err) {
      console.error(err);
      onError(mensajeError(err, 'No se pudo guardar el límite.'));
    } finally {
      setGuardando(false);
    }
  };

  const agregar = (f: FilaProvincia) => {
    const codigo = f.nivel === 'AMARILLO' ? 'SUCURSAL_LOCAL' : 'SUCURSAL';
    const tipo = tipos.find((t) => t.codigo === codigo);
    const prov = PROVINCIAS.find((p) => sinTildes(p) === sinTildes(f.provincia));
    onAgregar({ tipoId: tipo?.id, provincia: prov });
  };

  return (
    <>
      <p className="perm-ayuda">
        Cada provincia donde hay puestos activos (públicos y privados) con el estado de su permiso. En rojo: hay puestos y falta un permiso vigente. En amarillo: llegó al límite de puestos y falta el permiso de sucursal.
      </p>
      <div className="perm-umbral">
        <label htmlFor="perm-umbral">Revisar el permiso de sucursal desde</label>
        {puedeEscribir ? (
          <>
            <input
              id="perm-umbral"
              type="number"
              min={1}
              max={500}
              value={umbralTexto}
              onChange={(e) => setUmbralTexto(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void guardarUmbral(); }}
            />
            <span>puestos</span>
            <button type="button" className="btn-secondary" onClick={() => void guardarUmbral()} disabled={guardando || Number(umbralTexto) === umbral}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </>
        ) : (
          <strong>{umbral} puestos</strong>
        )}
        <small>No es una regla de la ley: es un límite interno que se puede cambiar.</small>
      </div>

      <div className="filter-bar">
        <div className="filter-bar-fields" />
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Calculando por provincia...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">Todavía no hay puestos activos con una provincia indicada.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th style={{ width: '16%' }}>Provincia <ColumnFilter cf={cf} col="provincia" orden={cf.ordenDe('provincia')} /></th>
                  <th style={{ width: '9%' }}>Puestos <ColumnFilter cf={cf} col="puestos" orden={cf.ordenDe('puestos')} /></th>
                  <th style={{ width: '20%' }}>Permiso de agencia <ColumnFilter cf={cf} col="agencia" orden={cf.ordenDe('agencia')} /></th>
                  <th style={{ width: '20%' }}>Permiso de sucursal <ColumnFilter cf={cf} col="sucursal" orden={cf.ordenDe('sucursal')} /></th>
                  <th>Qué falta <ColumnFilter cf={cf} col="nivel" orden={cf.ordenDe('nivel')} /></th>
                  {puedeEscribir && <th style={{ width: '14%' }}><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && <FilaSinResultados columnas={puedeEscribir ? 6 : 5} mensaje="Nada coincide con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
                {cf.filas.map((f) => {
                  const n = COLOR_NIVEL[f.nivel as NivelProvincia];
                  return (
                    <tr key={f.provincia}>
                      <td style={{ fontWeight: 600 }}>{f.provincia}</td>
                      <td>{f.puestos}</td>
                      <td><CeldaPermiso p={f.agencia} /></td>
                      <td><CeldaPermiso p={f.sucursal} /></td>
                      <td>
                        <span className="status-badge" style={{ background: n.bg, color: n.fg }}>{n.texto}</span>
                        {f.nivel !== 'VERDE' && <span style={{ display: 'block', marginTop: 4, fontSize: '0.82rem', color: '#4a5568' }}>{f.mensaje}</span>}
                      </td>
                      {puedeEscribir && (
                        <td>
                          {(f.nivel === 'ROJO' || f.nivel === 'AMARILLO') && (
                            <div className="perm-acciones">
                              <button type="button" className="btn-secondary btn-compacto" onClick={() => agregar(f)}>
                                <Plus size={14} /> {f.nivel === 'AMARILLO' ? 'Sucursal' : 'Agencia'}
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
