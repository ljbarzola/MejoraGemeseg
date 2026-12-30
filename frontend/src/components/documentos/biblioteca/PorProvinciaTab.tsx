import { conUnidad } from '../../../utils/plural';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { Plus } from 'lucide-react';
import AyudaTermino from '../../common/AyudaTermino';
import RowActionsMenu from '../../common/RowActionsMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ErrorBanner from '../../common/ErrorBanner';
import FiltroTipoEntidad from '../../common/FiltroTipoEntidad';
import { useTipoEntidad } from '../../../hooks/useTipoEntidad';
import AvisoExito from '../../../pages/operaciones/inventario/AvisoExito';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { getPorProvincia, getResponsablesDocumento, getTiposDocumento } from '../../../services/documentos.service';
import type { FilaProvincia, ResponsableDocumento, ResumenDocumentoProvincia, TipoDeProvincia, TipoDocumento } from '../../../types/documentos';
import { ESTADO_LABEL } from '../../../types/documentos';
import { PROVINCIAS } from '../../../utils/entidadClasificacion';
import DocumentoFormModal from './DocumentoFormModal';
import TiposModal from './TiposModal';
import { COLOR_ESTADO, COLOR_NIVEL, ORDEN_NIVEL, formatoFecha, mensajeError, textoPorPuestos } from './documentosUi';
import { filtroDeValores } from '../../../utils/columnFilters';
import type { NivelProvincia } from '../../../types/documentos';
import './documentos.css';

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Estado del permiso de la provincia: «Vigente · 2 sep 2027», «No cargado» o, si todavía no le toca, desde cuántos puestos. */
function CeldaPermiso({ p, desde, cubiertoPor }: { p: ResumenDocumentoProvincia | undefined; desde: number | null; cubiertoPor?: string }) {
  if (!p && cubiertoPor) return <span style={{ color: '#4a5568', fontSize: '0.82rem' }}>Cubierto por {cubiertoPor}</span>;
  if (!p) return <span style={{ color: '#a0aec0', whiteSpace: 'nowrap' }}>{desde ? `Desde ${desde} puestos` : 'No cargado'}</span>;
  const c = COLOR_ESTADO[p.estado];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{ESTADO_LABEL[p.estado]}</span>
      {p.venceEl && <span style={{ whiteSpace: 'nowrap', fontSize: '0.82rem', color: '#4a5568' }}>{formatoFecha(p.venceEl)}</span>}
    </span>
  );
}

/**
 * «Por provincia»: una fila por provincia con puestos activos (públicos y privados) y una columna por cada tipo de documento
 * que aplica a Provincia, creado por quien sea. Rojo: falta uno que se exige siempre; ámbar: solo faltan de los que se exigen
 * desde cierto número de puestos (se edita en cada tipo, en «Tipos»).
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
  const [columnasTipo, setColumnasTipo] = useState<TipoDeProvincia[]>([]);
  const [filas, setFilas] = useState<FilaProvincia[]>([]);
  const tablaRef = useResizableColumns('documentos-por-provincia', ['provincia', 'puestos', ...columnasTipo.map((t) => `t${t.id}`), 'nivel', 'acciones']);
  const [tipos, setTipos] = useState<TipoDocumento[]>([]);
  const [responsables, setResponsables] = useState<ResponsableDocumento[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [form, setForm] = useState<{ tipoId?: number; provincia?: string } | null>(null);
  const [verTipos, setVerTipos] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await getPorProvincia();
      setFilas(r.filas);
      setColumnasTipo(r.tipos);
      setError('');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo calcular la lista por provincia.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);
  const [search, setSearch] = useEstadoRecordado('search', '');
  useEffect(() => {
    if (!accion) return;
    if (accion === 'nuevo' && puedeEscribir) setForm({ tipoId: columnasTipo[0]?.id });
    // «Tipos» de la cabecera: sin atenderlo aquí no pasaba nada y la ventana salía después, al volver a «Lista» (2026-12-29).
    if (accion === 'tipos') setVerTipos(true);
    onAccionAtendida?.();
  }, [accion, puedeEscribir, columnasTipo, onAccionAtendida]);
  const cargarTipos = useCallback(() => {
    getTiposDocumento().then(setTipos).catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar los tipos de documento.')); });
  }, []);
  useEffect(() => { cargarTipos(); }, [cargarTipos]);
  useEffect(() => {
    if (!puedeEscribir) return;
    getResponsablesDocumento().then(setResponsables).catch((err) => console.error(err));
  }, [puedeEscribir]);

  // El filtro deja las provincias con puestos de ese tipo y cuenta solo esos; el nivel y el límite siguen mirando todos.
  const [tipo, setTipo] = useTipoEntidad();
  const delTipo = !tipo ? filas : filas
    .map((f) => ({ ...f, puestos: tipo === 'PRIVADA' ? f.puestosPrivados ?? 0 : f.puestos - (f.puestosPrivados ?? 0) }))
    .filter((f) => f.puestos > 0);
  const textoNivel: Record<NivelProvincia, string> = {
    ROJO: COLOR_NIVEL.ROJO.texto, AMARILLO: textoPorPuestos(columnasTipo), VERDE: COLOR_NIVEL.VERDE.texto, GRIS: COLOR_NIVEL.GRIS.texto,
  };
  const conLimite = columnasTipo.filter((t) => t.desdePuestos !== null);
  const cf = useColumnFilters<FilaProvincia>(delTipo, [
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'texto', getValue: (f) => f.provincia },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'numero', getValue: (f) => f.puestos },
    ...columnasTipo.map((t) => ({
      key: `t${t.id}`, etiqueta: t.nombre, tipo: 'valores' as const, vacio: 'No cargado', etiquetasConocidas: ESTADO_LABEL,
      getValues: (f: FilaProvincia) => (f.permisos[t.id] ? { valor: f.permisos[t.id].estado, etiqueta: ESTADO_LABEL[f.permisos[t.id].estado] } : null),
    })),
    { key: 'nivel', etiqueta: 'Qué falta', tipo: 'valores', orden: ORDEN_NIVEL, etiquetasConocidas: textoNivel, getValues: (f) => ({ valor: f.nivel, etiqueta: textoNivel[f.nivel] }) },
  ]);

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

  const agregar = (f: FilaProvincia, tipoId: number) => {
    const prov = PROVINCIAS.find((p) => sinTildes(p) === sinTildes(f.provincia));
    setForm({ tipoId, provincia: prov });
  };
  const totalColumnas = columnasTipo.length + (puedeEscribir ? 4 : 3);

  return (
    <>
      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      <ErrorBanner mensaje={error} />
      <div className="dash-kpis doc-kpis" role="group" aria-label="Filtrar por lo que falta">
        {kpiNivel(null, 'Provincias con puestos', filas.length, conUnidad(filas.reduce((n, f) => n + f.puestos, 0), 'puesto registrado', 'puestos registrados'), '')}
        {kpiNivel('ROJO', 'Falta permiso', cuenta('ROJO'), cuenta('ROJO') ? 'Tienen puestos sin permiso vigente' : 'Ninguna sin permiso', 'rojo')}
        {conLimite.length > 0 && kpiNivel('AMARILLO', textoNivel.AMARILLO, cuenta('AMARILLO'), conLimite.length === 1 ? `Se exige desde ${conLimite[0].desdePuestos} puestos` : 'Permisos que se exigen por número de puestos', 'ambar')}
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
            <table key={columnasTipo.map((t) => t.id).join('-')} className="tasks-table resizable-table doc-tabla" ref={tablaRef} style={{ minWidth: 650 + columnasTipo.length * 165 }}>
              <thead>
                <tr>
                  <th style={{ width: '130px' }}>Provincia <ColumnFilter cf={cf} col="provincia" orden={cf.ordenDe('provincia')} /></th>
                  <th style={{ width: '170px', whiteSpace: 'normal' }}>Puestos registrados<AyudaTermino termino="Puestos registrados" texto="Puestos de todos los contratos sin finalizar, incluidas las órdenes sin fechas o por empezar. El Dashboard cuenta solo los de contratos vigentes hoy, por eso allí sale un número menor." /> <ColumnFilter cf={cf} col="puestos" orden={cf.ordenDe('puestos')} /></th>
                  {columnasTipo.map((t) => (
                    <th key={t.id} style={{ width: '165px', whiteSpace: 'normal' }} title={t.nombre}>{t.nombre} <ColumnFilter cf={cf} col={`t${t.id}`} orden={cf.ordenDe(`t${t.id}`)} /></th>
                  ))}
                  <th style={{ width: '180px' }}>Qué falta <ColumnFilter cf={cf} col="nivel" orden={cf.ordenDe('nivel')} /></th>
                  {puedeEscribir && <th className="col-acciones doc-col-acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && <FilaSinResultados columnas={totalColumnas} mensaje="Nada coincide con los filtros." onLimpiar={hayFiltrosProv ? limpiarProv : undefined} />}
                {visibles.map((f) => {
                  const n = COLOR_NIVEL[f.nivel];
                  const porCargar = columnasTipo.filter((t) => f.faltan.includes(t.id));
                  return (
                    <tr key={f.provincia}>
                      <td style={{ fontWeight: 600 }}>{f.provincia}</td>
                      <td>{f.puestos}</td>
                      {columnasTipo.map((t) => {
                        const cubre = columnasTipo.find((c) => c.cubreATipoId === t.id && ['VIGENTE', 'POR_RENOVAR', 'SIN_VENCIMIENTO'].includes(f.permisos[c.id]?.estado ?? ''));
                        return <td key={t.id} style={{ whiteSpace: 'normal' }}><CeldaPermiso p={f.permisos[t.id]} desde={t.desdePuestos !== null && f.puestos < t.desdePuestos ? t.desdePuestos : null} cubiertoPor={cubre?.nombre} /></td>;
                      })}
                      <td>
                        <span className="status-badge" style={{ background: n.bg, color: n.fg }} title={f.nivel !== 'VERDE' ? f.mensaje : undefined}>{textoNivel[f.nivel]}</span>
                      </td>
                      {puedeEscribir && (
                        <td className="col-acciones doc-col-acciones">
                          {porCargar.length > 0 && (
                            <div className="doc-acciones">
                              <button type="button" className="btn-secondary btn-compacto doc-accion" onClick={() => agregar(f, porCargar[0].id)} title={`Cargar: ${porCargar[0].nombre}`}>
                                <Plus size={14} /> Cargar
                              </button>
                              {porCargar.length > 1
                                ? <RowActionsMenu actions={porCargar.slice(1).map((t) => ({ clave: String(t.id), label: `Cargar: ${t.nombre}`, icon: <Plus size={14} />, onClick: () => agregar(f, t.id) }))} />
                                : <span className="doc-accion-hueco" aria-hidden="true" />}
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

      {verTipos && (
        <TiposModal
          tipos={tipos}
          puedeEscribir={puedeEscribir}
          onClose={() => setVerTipos(false)}
          onCambio={(t) => { if (t) setAviso(t); cargarTipos(); void cargar(); onCambio?.(); }}
        />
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
