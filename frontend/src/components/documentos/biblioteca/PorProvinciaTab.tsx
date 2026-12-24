import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ErrorBanner from '../../common/ErrorBanner';
import FiltroTipoEntidad from '../../common/FiltroTipoEntidad';
import { useTipoEntidad } from '../../../hooks/useTipoEntidad';
import FormModal from '../../common/FormModal';
import AvisoExito from '../../../pages/operaciones/inventario/AvisoExito';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { getPorProvincia, getResponsablesDocumento, getTiposDocumento, guardarUmbralPuestos } from '../../../services/documentos.service';
import type { FilaProvincia, ResponsableDocumento, ResumenDocumentoProvincia, TipoDocumento } from '../../../types/documentos';
import { ESTADO_LABEL } from '../../../types/documentos';
import { PROVINCIAS } from '../../../utils/entidadClasificacion';
import DocumentoFormModal from './DocumentoFormModal';
import { COLOR_ESTADO, COLOR_NIVEL, ORDEN_NIVEL, formatoFecha, mensajeError } from './documentosUi';
import { filtroDeValores } from '../../../utils/columnFilters';
import type { NivelProvincia } from '../../../types/documentos';
import './documentos.css';

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Estado del permiso de la provincia: «Vigente · 2 sep 2027» o «No cargado». */
function CeldaPermiso({ p }: { p: ResumenDocumentoProvincia | null }) {
  if (!p) return <span style={{ color: '#a0aec0', whiteSpace: 'nowrap' }}>No cargado</span>;
  const c = COLOR_ESTADO[p.estado];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{ESTADO_LABEL[p.estado]}</span>
      {p.venceEl && <span style={{ whiteSpace: 'nowrap', fontSize: '0.82rem', color: '#4a5568' }}>{formatoFecha(p.venceEl)}</span>}
    </span>
  );
}

/**
 * «Por provincia»: una fila por provincia con puestos activos (públicos y privados) comparada con sus permisos de agencia y
 * sucursal. Rojo si hay puestos y falta un permiso vigente; amarillo si llega al límite de puestos y falta la sucursal.
 * El límite se puede cambiar (no es una regla de la ley).
 */
export default function PorProvinciaTab({ puedeEscribir, onCambio, accion, onAccionAtendida, vistaControl }: {
  puedeEscribir: boolean;
  /** «Lista / Por provincia» (2026-12-18): va en la barra de filtros. */
  vistaControl?: ReactNode;
  onCambio?: () => void;
  /** «Nuevo permiso» pulsado en la cabecera de la página. */
  accion?: 'nuevo' | 'tipos' | null;
  onAccionAtendida?: () => void;
}) {
  const tablaRef = useResizableColumns('documentos-por-provincia');
  const [filas, setFilas] = useState<FilaProvincia[]>([]);
  const [umbral, setUmbral] = useState(10);
  const [umbralTexto, setUmbralTexto] = useState('10');
  const [tipos, setTipos] = useState<TipoDocumento[]>([]);
  const [responsables, setResponsables] = useState<ResponsableDocumento[]>([]);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [form, setForm] = useState<{ tipoId?: number; provincia?: string } | null>(null);
  const [cambiandoLimite, setCambiandoLimite] = useState(false);
  const [errorLimite, setErrorLimite] = useState('');

  const cargar = useCallback(async () => {
    try {
      const r = await getPorProvincia();
      setFilas(r.filas);
      setUmbral(r.umbral);
      setUmbralTexto(String(r.umbral));
      setError('');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo calcular la lista por provincia.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (accion !== 'nuevo') return;
    if (puedeEscribir) setForm({ tipoId: tipos.find((t) => t.codigo === 'AGENCIA')?.id });
    onAccionAtendida?.();
  }, [accion, puedeEscribir, tipos, onAccionAtendida]);
  useEffect(() => {
    if (!puedeEscribir) return;
    getTiposDocumento().then(setTipos).catch((err) => console.error(err));
    getResponsablesDocumento().then(setResponsables).catch((err) => console.error(err));
  }, [puedeEscribir]);

  // El filtro deja las provincias con puestos de ese tipo y cuenta solo esos; el nivel y el límite siguen mirando todos.
  const [tipo, setTipo] = useTipoEntidad();
  const delTipo = !tipo ? filas : filas
    .map((f) => ({ ...f, puestos: tipo === 'PRIVADA' ? f.puestosPrivados ?? 0 : f.puestos - (f.puestosPrivados ?? 0) }))
    .filter((f) => f.puestos > 0);
  const cf = useColumnFilters<FilaProvincia>(delTipo, [
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'texto', getValue: (f) => f.provincia },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'numero', getValue: (f) => f.puestos },
    { key: 'agencia', etiqueta: 'Permiso de agencia', tipo: 'valores', vacio: 'No cargado', getValues: (f) => (f.agencia ? { valor: f.agencia.estado, etiqueta: ESTADO_LABEL[f.agencia.estado] } : null) },
    { key: 'sucursal', etiqueta: 'Permiso de sucursal', tipo: 'valores', vacio: 'No cargado', getValues: (f) => (f.sucursal ? { valor: f.sucursal.estado, etiqueta: ESTADO_LABEL[f.sucursal.estado] } : null) },
    { key: 'nivel', etiqueta: 'Qué falta', tipo: 'valores', orden: ORDEN_NIVEL, getValues: (f) => ({ valor: f.nivel, etiqueta: COLOR_NIVEL[f.nivel].texto }) },
  ]);

  const guardarUmbral = async () => {
    const n = Number(umbralTexto);
    if (umbralTexto.trim() === '' || !Number.isInteger(n) || n < 1 || n > 500) {
      setErrorLimite('El límite debe ser un número entero entre 1 y 500.');
      return;
    }
    setGuardando(true);
    setErrorLimite('');
    try {
      await guardarUmbralPuestos(n);
      setCambiandoLimite(false);
      setAviso(`Listo: se revisa el permiso de sucursal desde ${n} puestos por provincia.`);
      await cargar();
      onCambio?.();
    } catch (err) {
      console.error(err);
      setErrorLimite(mensajeError(err, 'No se pudo guardar el límite.'));
    } finally {
      setGuardando(false);
    }
  };

  const q = sinTildes(search);
  const visibles = cf.filas.filter((f) => !q || sinTildes(f.provincia).includes(q));
  const hayFiltrosProv = !!search || cf.hayFiltros;
  const limpiarProv = () => { setSearch(''); cf.limpiar(); };
  const cuenta = (n: NivelProvincia) => filas.filter((f) => f.nivel === n).length;
  const filtroNivel = cf.filtros.nivel;
  const nivelActivo: NivelProvincia | null =
    filtroNivel?.tipo === 'valores' && filtroNivel.incluir.length === 1 ? (filtroNivel.incluir[0] as NivelProvincia) : null;
  const kpiNivel = (nivel: NivelProvincia | null, titulo: string, valor: number, detalle: string, tono: '' | 'rojo' | 'ambar') => {
    const activo = nivel === nivelActivo;
    return (
      <button
        type="button"
        className={`dash-kpi${valor > 0 && tono ? ` doc-kpi--${tono}` : ''}${activo ? ' doc-kpi--activo' : ''}`}
        aria-pressed={activo}
        onClick={() => cf.fijar('nivel', nivel && nivel !== nivelActivo ? filtroDeValores([nivel]) : null)}
      >
        <span className="dash-kpi-t">{titulo}</span>
        <span className="dash-kpi-v">{loading ? '…' : valor}</span>
        <span className="dash-kpi-d">{detalle}</span>
      </button>
    );
  };

  const agregar = (f: FilaProvincia) => {
    const codigo = f.nivel === 'AMARILLO' ? 'SUCURSAL' : 'AGENCIA';
    const tipo = tipos.find((t) => t.codigo === codigo);
    const prov = PROVINCIAS.find((p) => sinTildes(p) === sinTildes(f.provincia));
    setForm({ tipoId: tipo?.id, provincia: prov });
  };

  return (
    <>
      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      <ErrorBanner mensaje={error} />
      <div className="dash-kpis doc-kpis" role="group" aria-label="Filtrar por lo que falta">
        {kpiNivel(null, 'Provincias con puestos', filas.length, `${filas.reduce((n, f) => n + f.puestos, 0)} puestos activos`, '')}
        {kpiNivel('ROJO', 'Falta permiso', cuenta('ROJO'), cuenta('ROJO') ? 'Tienen puestos sin permiso vigente' : 'Ninguna sin permiso', 'rojo')}
        {kpiNivel('AMARILLO', 'Revisar sucursal', cuenta('AMARILLO'), `Desde ${umbral} puestos se pide sucursal`, 'ambar')}
        {kpiNivel('VERDE', 'Al día', cuenta('VERDE'), 'Con sus permisos vigentes', '')}
      </div>

      <div className="filter-bar">
        <div className="filter-bar-fields">
          {vistaControl}
          <FiltroTipoEntidad value={tipo} onChange={setTipo} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar provincia..."
            aria-label="Buscar provincia"
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          {puedeEscribir ? (
            <button type="button" className="btn-secondary" onClick={() => { setUmbralTexto(String(umbral)); setErrorLimite(''); setCambiandoLimite(true); }} title="Desde cuántos puestos se pide también el permiso de sucursal">
              <SlidersHorizontal size={15} /> Límite: {umbral} puestos
            </button>
          ) : (
            <span className="doc-prov-limite">Límite: {umbral} puestos</span>
          )}
          <ClearFiltersButton onClear={limpiarProv} disabled={!hayFiltrosProv} />
        </div>
      </div>
      {tipo && <p className="doc-nota-tipo">Provincias con puestos {tipo === 'PUBLICA' ? 'públicos' : 'privados'}. El nivel se calcula con todos los puestos de la provincia.</p>}
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Calculando por provincia...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">Todavía no hay puestos activos con una provincia indicada.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table doc-tabla" ref={tablaRef} style={{ minWidth: 860 }}>
              <thead>
                <tr>
                  <th style={{ width: '150px' }}>Provincia <ColumnFilter cf={cf} col="provincia" orden={cf.ordenDe('provincia')} /></th>
                  <th style={{ width: '120px' }}>Puestos <ColumnFilter cf={cf} col="puestos" orden={cf.ordenDe('puestos')} /></th>
                  <th style={{ width: '210px' }}>Permiso de agencia <ColumnFilter cf={cf} col="agencia" orden={cf.ordenDe('agencia')} /></th>
                  <th style={{ width: '220px' }}>Permiso de sucursal <ColumnFilter cf={cf} col="sucursal" orden={cf.ordenDe('sucursal')} /></th>
                  <th style={{ width: '200px' }}>Qué falta <ColumnFilter cf={cf} col="nivel" orden={cf.ordenDe('nivel')} /></th>
                  {puedeEscribir && <th className="col-acciones doc-col-acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && <FilaSinResultados columnas={puedeEscribir ? 6 : 5} mensaje="Nada coincide con los filtros." onLimpiar={hayFiltrosProv ? limpiarProv : undefined} />}
                {visibles.map((f) => {
                  const n = COLOR_NIVEL[f.nivel];
                  return (
                    <tr key={f.provincia}>
                      <td style={{ fontWeight: 600 }}>{f.provincia}</td>
                      <td>{f.puestos}</td>
                      <td><CeldaPermiso p={f.agencia} /></td>
                      <td><CeldaPermiso p={f.sucursal} /></td>
                      <td>
                        <span className="status-badge" style={{ background: n.bg, color: n.fg }} title={f.nivel !== 'VERDE' ? f.mensaje : undefined}>{n.texto}</span>
                      </td>
                      {puedeEscribir && (
                        <td className="col-acciones doc-col-acciones">
                          {(f.nivel === 'ROJO' || f.nivel === 'AMARILLO') && (
                            <div className="doc-acciones">
                              <button type="button" className="btn-secondary btn-compacto doc-accion" onClick={() => agregar(f)} title={f.nivel === 'AMARILLO' ? 'Cargar el permiso de sucursal' : 'Cargar el permiso de agencia'}>
                                <Plus size={14} /> {f.nivel === 'AMARILLO' ? 'Sucursal' : 'Agencia'}
                              </button>
                              <span className="doc-accion-hueco" aria-hidden="true" />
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

      {cambiandoLimite && (
        <FormModal
          title="Límite de puestos"
          descripcion="Desde cuántos puestos activos en una provincia se pide también el permiso de sucursal. Es un límite interno, se puede cambiar."
          tamano="sm"
          onClose={() => setCambiandoLimite(false)}
          onSubmit={() => void guardarUmbral()}
          submitLabel="Guardar"
          saving={guardando}
          error={errorLimite}
        >
          <div className="form-group">
            <label htmlFor="doc-umbral">Puestos por provincia</label>
            <input
              id="doc-umbral"
              type="number"
              min={1}
              max={500}
              value={umbralTexto}
              onChange={(e) => setUmbralTexto(e.target.value)}
              style={{ minWidth: 120 }}
            />
          </div>
        </FormModal>
      )}

      {form && (
        <DocumentoFormModal
          documento={null}
          preset={{ tipoId: form.tipoId, alcance: 'PROVINCIA', provincia: form.provincia }}
          tipos={tipos}
          responsables={responsables}
          onClose={() => setForm(null)}
          onSaved={(texto) => { setForm(null); setAviso(texto); void cargar(); onCambio?.(); }}
          onTipoCreado={(t) => setTipos((l) => [...l.filter((x) => x.id !== t.id), t])}
        />
      )}
    </>
  );
}
