import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ClipboardCheck, Pencil, Plus, X } from 'lucide-react';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ExportTableButton from '../../../components/common/ExportTableButton';
import FilePreview from '../../../components/common/FilePreview';
import PageTabs from '../../../components/common/PageTabs';
import NombreFichaEnlace from '../../../components/personal/padron/NombreFichaEnlace';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { usePerm } from '../../../contexts/PermissionsContext';
import { filtroDeValores } from '../../../utils/columnFilters';
import {
  archivarPermiso, bajarArchivoPermiso, getPermisos, getResponsablesPermiso, getTiposPermiso,
} from '../../../services/permisos.service';
import type { EstadoFila, PermisoFila, ResponsablePermiso, TipoFaltante, TipoPermiso } from '../../../types/permisos';
import { ESTADO_PERMISO_LABEL } from '../../../types/permisos';
import AvisoExito from '../inventario/AvisoExito';
import PermisoFormModal from './PermisoFormModal';
import PorProvinciaTab from './PorProvinciaTab';
import { COLOR_ESTADO_PERMISO, ORDEN_ESTADO, formatoFecha, mensajeError, textoDias } from './permisosUi';
import '../inventario/inventario-resumen.css';
import './permisos.css';

/** Una fila de la lista: un permiso cargado o un tipo esperado que todavía no tiene permiso («Falta»). */
interface FilaVista {
  clave: string;
  permiso: PermisoFila | null;
  faltante: TipoFaltante | null;
  nombre: string;
  tipoNombre: string;
  provincia: string | null;
  numero: string | null;
  venceEl: string | null;
  dias: number | null;
  vence: boolean;
  estado: EstadoFila;
  responsableNombre: string | null;
  notas: string | null;
}

// El nombre del permiso siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'provincia', label: 'Provincia' },
  { key: 'numero', label: 'Número' },
  { key: 'venceEl', label: 'Vence' },
  { key: 'dias', label: 'Días' },
  { key: 'estado', label: 'Estado' },
  { key: 'responsable', label: 'Lo tramita' },
  { key: 'notas', label: 'Nota' },
];
const DEFAULT_VISIBLE = ['provincia', 'venceEl', 'estado', 'responsable'];
const ANCHO: Record<string, string> = {
  tipo: '16%', provincia: '12%', numero: '11%', venceEl: '12%', dias: '12%', estado: '14%', responsable: '17%', notas: '20%',
};

type Pestana = 'permisos' | 'provincia';

/**
 * Permisos de la empresa. Lo principal es el ESTADO: Contratación Pública comprueba que existan y estén vigentes; Operaciones
 * los agrega y actualiza (fecha nueva y PDF nuevo). La pestaña «Por provincia» cruza los puestos activos con el permiso de
 * agencia de cada provincia.
 */
export default function PermisosPage() {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const { canWrite } = usePerm();
  // Misma pantalla y mismos datos desde dos módulos (como los contratos): cada uno manda con su propio permiso.
  const enCP = pathname.startsWith('/contratacion-publica');
  const puedeEscribir = canWrite(enCP ? 'CONTRATACION_PUBLICA' : 'OPERACIONES');

  const columnPrefs = useColumnPreferences('op-permisos-simple', DEFAULT_VISIBLE);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('op-permisos-simple2', ['permiso', ...columnasVisibles]);

  const [pestana, setPestana] = useState<Pestana>('permisos');
  const [permisos, setPermisos] = useState<PermisoFila[]>([]);
  const [faltan, setFaltan] = useState<TipoFaltante[]>([]);
  const [tipos, setTipos] = useState<TipoPermiso[]>([]);
  const [responsables, setResponsables] = useState<ResponsablePermiso[]>([]);
  const [archivados, setArchivados] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [search, setSearch] = useState('');
  const [verPdf, setVerPdf] = useState<PermisoFila | null>(null);
  const [form, setForm] = useState<{ permiso: PermisoFila | null; preset?: { tipoId?: number; provincia?: string } } | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [archivando, setArchivando] = useState<PermisoFila | null>(null);
  // Un enlace de notificación trae ?permiso=ID: se abre ese permiso al terminar de cargar.
  const [pendienteAbrir, setPendienteAbrir] = useState<number | null>(() => {
    const n = Number(params.get('permiso'));
    return Number.isInteger(n) && n > 0 ? n : null;
  });

  const cargar = useCallback(async () => {
    try {
      const [lista, catalogo] = await Promise.all([getPermisos(archivados), getTiposPermiso()]);
      setPermisos(lista.permisos);
      setFaltan(lista.faltan);
      setTipos(catalogo);
      setError('');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudieron cargar los permisos.'));
    } finally {
      setLoading(false);
    }
  }, [archivados]);

  useEffect(() => { setLoading(true); void cargar(); }, [cargar]);
  useEffect(() => {
    getResponsablesPermiso().then(setResponsables).catch((err) => console.error(err));
  }, []);

  useEffect(() => {
    if (params.get('permiso')) {
      const siguiente = new URLSearchParams(params);
      siguiente.delete('permiso');
      setParams(siguiente, { replace: true });
    }
    // Solo al entrar: el valor ya quedó en `pendienteAbrir`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (pendienteAbrir === null || loading) return;
    const p = permisos.find((x) => x.id === pendienteAbrir);
    setPendienteAbrir(null);
    if (!p) return;
    if (p.tieneArchivo) setVerPdf(p);
    else if (puedeEscribir) setForm({ permiso: p });
  }, [pendienteAbrir, loading, permisos, puedeEscribir]);

  const filas = useMemo<FilaVista[]>(() => {
    const cargados: FilaVista[] = permisos.map((p) => ({
      clave: `p${p.id}`, permiso: p, faltante: null, nombre: p.nombre, tipoNombre: p.tipoNombre, provincia: p.provincia,
      numero: p.numero, venceEl: p.venceEl, dias: p.dias, vence: p.vence, estado: p.estado,
      responsableNombre: p.responsableNombre, notas: p.notas,
    }));
    const faltantes: FilaVista[] = faltan.map((t) => ({
      clave: `f${t.tipoId}`, permiso: null, faltante: t, nombre: t.tipoNombre, tipoNombre: t.tipoNombre, provincia: null,
      numero: null, venceEl: null, dias: null, vence: true, estado: 'FALTA', responsableNombre: null, notas: null,
    }));
    return [...cargados, ...faltantes];
  }, [permisos, faltan]);

  const cf = useColumnFilters<FilaVista>(filas, [
    { key: 'permiso', etiqueta: 'Permiso', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (f) => f.tipoNombre },
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'valores', vacio: 'Sin provincia', getValues: (f) => f.provincia },
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (f) => f.numero },
    { key: 'venceEl', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (f) => f.venceEl },
    { key: 'dias', etiqueta: 'Días para vencer', tipo: 'numero', getValue: (f) => f.dias },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO_PERMISO_LABEL[f.estado] }) },
    { key: 'responsable', etiqueta: 'Lo tramita', tipo: 'valores', vacio: 'Sin asignar', getValues: (f) => f.responsableNombre },
    { key: 'notas', etiqueta: 'Nota', tipo: 'texto', getValue: (f) => f.notas },
  ]);

  const q = search.trim().toLowerCase();
  const visibles = cf.filas.filter(
    (f) => !q || `${f.nombre} ${f.tipoNombre} ${f.provincia ?? ''} ${f.numero ?? ''} ${f.responsableNombre ?? ''} ${f.notas ?? ''}`.toLowerCase().includes(q),
  );
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  // Tres cifras que filtran la lista (el filtro queda como un chip que se puede quitar).
  const cifras = useMemo(() => ({
    vencidos: filas.filter((f) => f.estado === 'VENCIDO').length,
    porVencer: filas.filter((f) => f.estado === 'POR_VENCER').length,
    faltan: filas.filter((f) => f.estado === 'FALTA' || f.estado === 'SIN_FECHA').length,
  }), [filas]);

  const filtrarPor = (estados: EstadoFila[]) => {
    setSearch('');
    cf.limpiar();
    cf.fijar('estado', filtroDeValores(estados));
  };

  const cambio = (texto?: string) => {
    if (texto) setAviso(texto);
    setRecarga((n) => n + 1);
    void cargar();
  };

  const abrirNombre = (f: FilaVista) => {
    if (f.permiso?.tieneArchivo) setVerPdf(f.permiso);
  };

  const celda = (k: string, f: FilaVista) => {
    switch (k) {
      case 'tipo': return f.tipoNombre;
      case 'provincia': return f.provincia ?? '—';
      case 'numero': return f.numero ?? '—';
      case 'venceEl': return <span style={{ whiteSpace: 'nowrap' }}>{f.estado === 'FALTA' ? '—' : f.vence ? formatoFecha(f.venceEl) : 'No vence'}</span>;
      case 'dias': return <span style={{ whiteSpace: 'nowrap', fontWeight: f.estado === 'VENCIDO' || f.estado === 'POR_VENCER' ? 700 : 400, color: f.estado === 'VENCIDO' ? '#c53030' : undefined }}>{f.vence && f.estado !== 'FALTA' ? textoDias(f.dias) : '—'}</span>;
      case 'estado': {
        const c = COLOR_ESTADO_PERMISO[f.estado];
        return <span className="status-badge" style={{ background: c.bg, color: c.fg, ...(f.estado === 'FALTA' ? { border: '1px solid #feb2b2' } : null) }}>{ESTADO_PERMISO_LABEL[f.estado]}</span>;
      }
      case 'responsable': return f.responsableNombre ?? <span style={{ color: '#a0aec0', whiteSpace: 'nowrap' }}>Sin asignar</span>;
      case 'notas': return f.notas ?? '—';
      default: return null;
    }
  };

  const textoExportar = (f: FilaVista, k: string): string => {
    switch (k) {
      case 'permiso': return f.nombre;
      case 'tipo': return f.tipoNombre;
      case 'provincia': return f.provincia ?? '';
      case 'numero': return f.numero ?? '';
      case 'venceEl': return f.venceEl ?? '';
      case 'dias': return f.dias === null ? '' : String(f.dias);
      case 'estado': return ESTADO_PERMISO_LABEL[f.estado];
      case 'responsable': return f.responsableNombre ?? '';
      case 'notas': return f.notas ?? '';
      default: return '';
    }
  };

  const confirmarArchivar = async () => {
    const p = archivando;
    setArchivando(null);
    if (!p) return;
    try {
      await archivarPermiso(p.id, !p.archivado);
      cambio(p.archivado ? 'Permiso restaurado.' : 'Permiso archivado.');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo completar. Inténtalo de nuevo.'));
    }
  };

  return (
    <div className="page-container">
      <OperacionesPageHeader
        eyebrow={enCP ? 'Contratación Pública' : 'Operaciones'}
        title="Permisos"
        description="¿Están al día los permisos de la empresa? Operaciones los tramita y los actualiza; Contratación Pública los consulta."
        actions={
          puedeEscribir ? (
            <button type="button" className="auth-btn" onClick={() => setForm({ permiso: null })}><Plus size={16} /> Agregar permiso</button>
          ) : undefined
        }
      />

      <PageTabs
        tabs={[{ key: 'permisos', label: 'Permisos' }, { key: 'provincia', label: 'Por provincia' }]}
        value={pestana}
        onChange={setPestana}
        label="Secciones de Permisos"
      />

      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}

      {pestana === 'provincia' ? (
        <PorProvinciaTab
          puedeEscribir={puedeEscribir}
          tipos={tipos}
          onAgregar={(preset) => setForm({ permiso: null, preset })}
          recarga={recarga}
          onError={setError}
          onAviso={setAviso}
        />
      ) : (
        <>
          <div className="inv inv-franja" data-testid="franja-permisos">
            <span className="inv-franja-titulo">
              <span className="inv-franja-icono"><ClipboardCheck size={17} aria-hidden="true" /></span>
              Estado de los permisos
            </span>
            {loading ? (
              <span className="inv-franja-cargando">Cargando…</span>
            ) : archivados ? (
              <span className="inv-franja-cargando">Estás viendo los permisos archivados.</span>
            ) : (
              <>
                <button type="button" className="inv-franja-item" onClick={() => filtrarPor(['VENCIDO'])} title="Ver los permisos vencidos">
                  <b style={cifras.vencidos > 0 ? { color: '#c53030' } : undefined}>{cifras.vencidos}</b> <span>{cifras.vencidos === 1 ? 'vencido' : 'vencidos'}</span>
                </button>
                <button type="button" className="inv-franja-item" onClick={() => filtrarPor(['POR_VENCER'])} title="Ver los que vencen en 90 días o menos">
                  <b style={cifras.porVencer > 0 ? { color: '#b7791f' } : undefined}>{cifras.porVencer}</b> <span>por vencer</span>
                </button>
                <button type="button" className="inv-franja-item" onClick={() => filtrarPor(['FALTA', 'SIN_FECHA'])} title="Ver lo que falta cargar o poner fecha">
                  <b style={cifras.faltan > 0 ? { color: '#c53030' } : undefined}>{cifras.faltan}</b> <span>faltan</span>
                </button>
              </>
            )}
          </div>

          <div className="filter-bar">
            <div className="filter-bar-fields">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por permiso, provincia, número o quién lo tramita..."
                aria-label="Buscar permisos"
                style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
              />
            </div>
            <div className="filter-bar-actions">
              <button type="button" className={archivados ? 'btn-secondary active' : 'btn-secondary'} aria-pressed={archivados} onClick={() => setArchivados((v) => !v)}>
                {archivados ? 'Ver los activos' : 'Ver archivados'}
              </button>
              <ColumnPickerMenu
                columns={COLUMNAS}
                visible={columnPrefs.visible}
                pinned={columnPrefs.pinned}
                maxPinned={columnPrefs.maxPinned}
                fixedLabel="Permiso"
                onApply={async (keys, fijas) => {
                  const guardado = await columnPrefs.set(keys, fijas);
                  if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
                }}
              />
              <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
              <ExportTableButton
                titulo="Permisos"
                columns={[{ key: 'permiso', label: 'Permiso' }, ...COLUMNAS]}
                defaultKeys={['permiso', ...columnasVisibles]}
                rows={visibles}
                getValue={textoExportar}
              />
            </div>
          </div>
          <ChipsFiltros cf={cf} />

          <div className="admin-section">
            {loading ? (
              <div className="loading-state">Cargando permisos...</div>
            ) : filas.length === 0 ? (
              <div className="empty-state">{archivados ? 'No hay permisos archivados.' : 'Todavía no hay permisos registrados.'}</div>
            ) : (
              <div className="tasks-table-wrapper">
                <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                  <thead>
                    <tr>
                      <th style={{ width: '24%' }}>Permiso <ColumnFilter cf={cf} col="permiso" orden={cf.ordenDe('permiso')} /></th>
                      {columnasVisibles.map((k) => (
                        <th key={k} style={{ width: ANCHO[k] }}>
                          {COLUMNAS.find((c) => c.key === k)?.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k, k === 'estado' ? ['Más urgente primero', 'Menos urgente primero'] : undefined)} />
                        </th>
                      ))}
                      {puedeEscribir && <th style={{ width: '16%' }}><span className="visually-hidden">Acciones</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.length === 0 && <FilaSinResultados columnas={columnasVisibles.length + 1 + (puedeEscribir ? 1 : 0)} mensaje="Nada coincide con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                    {visibles.map((f) => (
                      <tr key={f.clave}>
                        <td className="perm-nombre">
                          {f.permiso?.tieneArchivo ? (
                            <NombreFichaEnlace onClick={() => abrirNombre(f)} title="Abrir el PDF del permiso">{f.nombre}</NombreFichaEnlace>
                          ) : (
                            <span className="perm-nombre-simple">
                              {f.nombre}
                              <small>{f.permiso ? 'Sin PDF cargado' : 'Todavía no está cargado'}</small>
                            </span>
                          )}
                        </td>
                        {columnasVisibles.map((k) => <td key={k}>{celda(k, f)}</td>)}
                        {puedeEscribir && (
                          <td>
                            <div className="perm-acciones">
                              {f.permiso ? (
                                <>
                                  {!f.permiso.archivado && (
                                    <button type="button" className="btn-secondary btn-compacto" onClick={() => setForm({ permiso: f.permiso })}><Pencil size={14} /> Actualizar</button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn-icon"
                                    onClick={() => setArchivando(f.permiso)}
                                    aria-label={f.permiso.archivado ? `Restaurar ${f.nombre}` : `Archivar ${f.nombre}`}
                                    title={f.permiso.archivado ? 'Restaurar' : 'Archivar'}
                                  >
                                    {f.permiso.archivado ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                                  </button>
                                </>
                              ) : (
                                <button type="button" className="btn-secondary btn-compacto" onClick={() => setForm({ permiso: null, preset: { tipoId: f.faltante?.tipoId } })}><Plus size={14} /> Agregar</button>
                              )}
                            </div>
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
      )}

      {form && (
        <PermisoFormModal
          permiso={form.permiso}
          preset={form.preset}
          tipos={tipos}
          responsables={responsables}
          onClose={() => setForm(null)}
          onSaved={(texto) => { setForm(null); cambio(texto); }}
        />
      )}
      {archivando && (
        <ConfirmDialog
          title={archivando.archivado ? 'Restaurar permiso' : 'Archivar permiso'}
          message={archivando.archivado ? `«${archivando.nombre}» vuelve a la lista y a los avisos.` : `«${archivando.nombre}» sale de la lista y deja de avisar. Podrás restaurarlo.`}
          confirmLabel={archivando.archivado ? 'Restaurar' : 'Archivar'}
          onCancel={() => setArchivando(null)}
          onConfirm={() => { void confirmarArchivar(); }}
        />
      )}
      {verPdf && (
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setVerPdf(null)}>
          <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="PDF del permiso" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{verPdf.nombre}</h3>
              <button type="button" className="modal-close" onClick={() => setVerPdf(null)} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <FilePreview
                clave={verPdf.id}
                nombreArchivo={verPdf.archivoNombre ?? 'permiso'}
                cargar={() => bajarArchivoPermiso(verPdf.id)}
                cargarOriginal={() => bajarArchivoPermiso(verPdf.id)}
              />
            </div>
            <div className="modal-actions"><button type="button" className="btn-secondary" onClick={() => setVerPdf(null)}>Cerrar</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
