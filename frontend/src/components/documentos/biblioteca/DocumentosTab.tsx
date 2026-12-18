import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Eye, FileText, History, ListChecks, Pencil, Plus, RefreshCw, ShieldCheck, X } from 'lucide-react';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ColumnPickerMenu from '../../common/ColumnPickerMenu';
import ExportTableButton from '../../common/ExportTableButton';
import FilePreview from '../../common/FilePreview';
import ErrorBanner from '../../common/ErrorBanner';
import AvisoExito from '../../../pages/operaciones/inventario/AvisoExito';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { filtroDeValores } from '../../../utils/columnFilters';
import { bajarArchivoDocumento, getDocumentos, getResponsablesDocumento } from '../../../services/documentos.service';
import type {
  AlcanceDocumento, Documento, EstadoFila, ResponsableDocumento, TipoDocumento, TipoFaltante,
} from '../../../types/documentos';
import { ALCANCE_LABEL, ESTADO_LABEL } from '../../../types/documentos';
import DocumentoFormModal, { type PresetDocumento } from './DocumentoFormModal';
import TiposModal from './TiposModal';
import VersionesModal from './VersionesModal';
import { COLOR_ESTADO, ORDEN_ESTADO, formatoFecha, mensajeError, textoDias } from './documentosUi';
import '../../../pages/operaciones/inventario/inventario-resumen.css';
import './documentos.css';

/** Una fila de la lista: un documento cargado o un tipo básico que todavía no tiene documento («Falta»). */
interface FilaVista {
  clave: string;
  documento: Documento | null;
  faltante: TipoFaltante | null;
  nombre: string;
  tipoNombre: string;
  alcance: AlcanceDocumento;
  aplicaA: string;
  numero: string | null;
  emitidoEl: string | null;
  venceEl: string | null;
  renovarDesde: string | null;
  dias: number | null;
  vence: boolean;
  estado: EstadoFila;
  responsableNombre: string | null;
  contenido: string;
  notas: string | null;
  actualizadoEl: string | null;
}

// El nombre del documento siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'aplicaA', label: 'Aplica a' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'numero', label: 'Número' },
  { key: 'emitidoEl', label: 'Emitido' },
  { key: 'venceEl', label: 'Vence' },
  { key: 'renovarDesde', label: 'Renovar desde' },
  { key: 'dias', label: 'Días' },
  { key: 'estado', label: 'Estado' },
  { key: 'responsable', label: 'Responsable' },
  { key: 'archivo', label: 'Archivo' },
  { key: 'actualizadoEl', label: 'Actualizado' },
  { key: 'notas', label: 'Nota' },
];
const DEFAULT_VISIBLE = ['aplicaA', 'venceEl', 'renovarDesde', 'estado', 'responsable', 'archivo'];
const ANCHO: Record<string, string> = {
  aplicaA: '13%', tipo: '13%', numero: '9%', emitidoEl: '9%', venceEl: '9%', renovarDesde: '10%', dias: '9%', estado: '11%', responsable: '13%', archivo: '10%', actualizadoEl: '9%', notas: '16%',
};
const ALCANCES: AlcanceDocumento[] = ['GENERAL', 'PROVINCIA', 'ENTIDAD', 'ARMA'];

const contenidoDe = (d: Documento) => (d.tieneArchivo ? 'Archivo' : d.enlace ? 'Enlace' : d.versionNota ? 'Nota' : 'Sin archivo');

/**
 * Pestaña «Documentos»: todos los documentos con vigencia de la empresa (permisos, pólizas, convenios, uniformes, armas…).
 * Lo principal es el ESTADO, que sale de las fechas del propio documento: vigente, por renovar (desde «Renovar desde»),
 * vencido o no vence. Se cargan ya vigentes, sin aprobación. «Renovar» pide el documento nuevo por la vía de los pedidos.
 */
export default function DocumentosTab({
  puedeEscribir,
  onRenovar,
  resaltarId,
}: {
  puedeEscribir: boolean;
  /** «Renovar» crea un pedido del documento nuevo: lo abre quien contiene esta pestaña. */
  onRenovar: (d: Documento) => void;
  /** Documento al que se llega desde un aviso (se resalta la fila). */
  resaltarId?: number | null;
}) {
  const columnPrefs = useColumnPreferences('documentos-lista', DEFAULT_VISIBLE);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('documentos-lista-anchos', ['documento', ...columnasVisibles]);

  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [faltan, setFaltan] = useState<TipoFaltante[]>([]);
  const [tipos, setTipos] = useState<TipoDocumento[]>([]);
  const [responsables, setResponsables] = useState<ResponsableDocumento[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [search, setSearch] = useState('');
  const [verPdf, setVerPdf] = useState<Documento | null>(null);
  const [verVersiones, setVerVersiones] = useState<Documento | null>(null);
  const [verTipos, setVerTipos] = useState(false);
  const [form, setForm] = useState<{ documento: Documento | null; preset?: PresetDocumento } | null>(null);
  const filaResaltada = useRef<HTMLTableRowElement | null>(null);

  const cargar = useCallback(async () => {
    try {
      const lista = await getDocumentos();
      setDocumentos(lista.documentos);
      setFaltan(lista.faltan);
      setTipos(lista.tipos);
      setError('');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudieron cargar los documentos.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    if (!puedeEscribir) return;
    getResponsablesDocumento().then(setResponsables).catch((err) => console.error(err));
  }, [puedeEscribir]);
  useEffect(() => {
    if (resaltarId && !loading) filaResaltada.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [resaltarId, loading]);

  const filas = useMemo<FilaVista[]>(() => {
    const cargados: FilaVista[] = documentos.map((d) => ({
      clave: `d${d.id}`, documento: d, faltante: null, nombre: d.nombre, tipoNombre: d.tipoNombre, alcance: d.alcance, aplicaA: d.aplicaA,
      numero: d.numero, emitidoEl: d.emitidoEl, venceEl: d.venceEl, renovarDesde: d.renovarDesde, dias: d.dias, vence: d.vence,
      estado: d.estado, responsableNombre: d.responsableNombre, contenido: contenidoDe(d), notas: d.notas, actualizadoEl: d.actualizadoEl,
    }));
    const faltantes: FilaVista[] = faltan.map((t) => ({
      clave: `f${t.tipoId}`, documento: null, faltante: t, nombre: t.tipoNombre, tipoNombre: t.tipoNombre, alcance: t.alcance, aplicaA: ALCANCE_LABEL[t.alcance],
      numero: null, emitidoEl: null, venceEl: null, renovarDesde: null, dias: null, vence: true,
      estado: 'FALTA', responsableNombre: null, contenido: '', notas: null, actualizadoEl: null,
    }));
    return [...cargados, ...faltantes];
  }, [documentos, faltan]);

  const cf = useColumnFilters<FilaVista>(filas, [
    { key: 'documento', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'aplicaA', etiqueta: 'Aplica a', tipo: 'valores', getValues: (f) => ({ valor: f.alcance, etiqueta: ALCANCE_LABEL[f.alcance] }) },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (f) => f.tipoNombre },
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (f) => f.numero },
    { key: 'emitidoEl', etiqueta: 'Emitido', tipo: 'fecha', soloDia: true, getValue: (f) => f.emitidoEl },
    { key: 'venceEl', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (f) => f.venceEl },
    { key: 'renovarDesde', etiqueta: 'Renovar desde', tipo: 'fecha', soloDia: true, getValue: (f) => f.renovarDesde },
    { key: 'dias', etiqueta: 'Días para vencer', tipo: 'numero', getValue: (f) => f.dias },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO_LABEL[f.estado] }) },
    { key: 'responsable', etiqueta: 'Responsable', tipo: 'valores', vacio: 'Sin asignar', getValues: (f) => f.responsableNombre },
    { key: 'archivo', etiqueta: 'Archivo', tipo: 'valores', getValues: (f) => f.contenido || null, vacio: 'Falta' },
    { key: 'actualizadoEl', etiqueta: 'Actualizado', tipo: 'fecha', soloDia: true, getValue: (f) => f.actualizadoEl?.slice(0, 10) ?? null },
    { key: 'notas', etiqueta: 'Nota', tipo: 'texto', getValue: (f) => f.notas },
  ]);

  const q = search.trim().toLowerCase();
  const visibles = cf.filas.filter(
    (f) => !q || `${f.nombre} ${f.tipoNombre} ${f.aplicaA} ${f.numero ?? ''} ${f.responsableNombre ?? ''} ${f.notas ?? ''}`.toLowerCase().includes(q),
  );
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  // Tres cifras que filtran la lista (el filtro queda como un chip que se puede quitar).
  const cifras = useMemo(() => ({
    vencidos: filas.filter((f) => f.estado === 'VENCIDO').length,
    porRenovar: filas.filter((f) => f.estado === 'POR_RENOVAR').length,
    faltan: filas.filter((f) => f.estado === 'FALTA').length,
  }), [filas]);

  const filtrarEstado = (estados: EstadoFila[]) => {
    setSearch('');
    cf.limpiar();
    cf.fijar('estado', filtroDeValores(estados));
  };
  const filtrarAlcance = (a: AlcanceDocumento | null) => {
    cf.fijar('aplicaA', a ? filtroDeValores([a]) : null);
  };

  const cambio = (texto: string) => {
    setAviso(texto);
    void cargar();
  };

  const celda = (k: string, f: FilaVista) => {
    switch (k) {
      case 'aplicaA': return <span title={ALCANCE_LABEL[f.alcance]}>{f.aplicaA}</span>;
      case 'tipo': return f.tipoNombre;
      case 'numero': return f.numero ?? '—';
      case 'emitidoEl': return <span style={{ whiteSpace: 'nowrap' }}>{formatoFecha(f.emitidoEl)}</span>;
      case 'venceEl': return <span style={{ whiteSpace: 'nowrap' }}>{f.estado === 'FALTA' ? '—' : f.vence ? formatoFecha(f.venceEl) : 'No vence'}</span>;
      case 'renovarDesde': return <span style={{ whiteSpace: 'nowrap' }}>{f.estado === 'FALTA' || !f.vence ? '—' : formatoFecha(f.renovarDesde)}</span>;
      case 'dias': return <span style={{ whiteSpace: 'nowrap', fontWeight: f.estado === 'VENCIDO' || f.estado === 'POR_RENOVAR' ? 700 : 400, color: f.estado === 'VENCIDO' ? '#c53030' : undefined }}>{f.vence && f.estado !== 'FALTA' ? textoDias(f.dias) : '—'}</span>;
      case 'estado': {
        const c = COLOR_ESTADO[f.estado];
        return (
          <>
            <span className="status-badge" style={{ background: c.bg, color: c.fg, ...(f.estado === 'FALTA' ? { border: '1px solid #feb2b2' } : null) }}>{ESTADO_LABEL[f.estado]}</span>
            {f.documento?.enRenovacion && <span className="doc-chip" title="Hay un pedido de renovación abierto">En renovación</span>}
          </>
        );
      }
      case 'responsable': return f.responsableNombre ?? <span style={{ color: '#a0aec0', whiteSpace: 'nowrap' }}>Sin asignar</span>;
      case 'archivo': return f.documento ? f.contenido : <span style={{ color: '#a0aec0' }}>Falta</span>;
      case 'actualizadoEl': return <span style={{ whiteSpace: 'nowrap' }}>{formatoFecha(f.actualizadoEl?.slice(0, 10))}</span>;
      case 'notas': return f.notas ?? '—';
      default: return null;
    }
  };

  const textoExportar = (f: FilaVista, k: string): string => {
    switch (k) {
      case 'documento': return f.nombre;
      case 'aplicaA': return f.aplicaA;
      case 'tipo': return f.tipoNombre;
      case 'numero': return f.numero ?? '';
      case 'emitidoEl': return f.emitidoEl ?? '';
      case 'venceEl': return f.venceEl ?? '';
      case 'renovarDesde': return f.renovarDesde ?? '';
      case 'dias': return f.dias === null ? '' : String(f.dias);
      case 'estado': return ESTADO_LABEL[f.estado];
      case 'responsable': return f.responsableNombre ?? '';
      case 'archivo': return f.contenido;
      case 'actualizadoEl': return f.actualizadoEl?.slice(0, 10) ?? '';
      case 'notas': return f.notas ?? '';
      default: return '';
    }
  };

  const filtroAlcance = cf.filtros.aplicaA;
  const alcanceActivo = ALCANCES.find((a) => filtroAlcance?.tipo === 'valores' && filtroAlcance.incluir.length === 1 && filtroAlcance.incluir[0] === a) ?? null;

  return (
    <>
      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      <ErrorBanner mensaje={error} />

      <div className="inv inv-franja" data-testid="franja-documentos">
        <span className="inv-franja-titulo">
          <span className="inv-franja-icono"><FileText size={17} aria-hidden="true" /></span>
          Documentos de la empresa
        </span>
        {loading ? (
          <span className="inv-franja-cargando">Cargando…</span>
        ) : (
          <>
            <button type="button" className="inv-franja-item" onClick={() => filtrarEstado(['VENCIDO'])} title="Ver los documentos vencidos">
              <b style={cifras.vencidos > 0 ? { color: '#c53030' } : undefined}>{cifras.vencidos}</b> <span>{cifras.vencidos === 1 ? 'vencido' : 'vencidos'}</span>
            </button>
            <button type="button" className="inv-franja-item" onClick={() => filtrarEstado(['POR_RENOVAR'])} title="Ver los que ya se pueden renovar">
              <b style={cifras.porRenovar > 0 ? { color: '#b7791f' } : undefined}>{cifras.porRenovar}</b> <span>por renovar</span>
            </button>
            <button type="button" className="inv-franja-item" onClick={() => filtrarEstado(['FALTA'])} title="Ver los tipos básicos que todavía no tienen documento">
              <b style={cifras.faltan > 0 ? { color: '#c53030' } : undefined}>{cifras.faltan}</b> <span>faltan</span>
            </button>
          </>
        )}
      </div>

      <div className="filter-bar">
        <div className="filter-bar-fields" style={{ gap: 8 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, entidad, provincia, número o responsable..."
            aria-label="Buscar documentos"
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
          <button type="button" className={alcanceActivo ? 'btn-secondary' : 'btn-secondary active'} aria-pressed={!alcanceActivo} onClick={() => filtrarAlcance(null)}>Todos</button>
          {ALCANCES.map((a) => (
            <button key={a} type="button" className={alcanceActivo === a ? 'btn-secondary active' : 'btn-secondary'} aria-pressed={alcanceActivo === a} onClick={() => filtrarAlcance(a)}>{ALCANCE_LABEL[a]}</button>
          ))}
        </div>
        <div className="filter-bar-actions">
          {puedeEscribir && (
            <button type="button" className="auth-btn" onClick={() => setForm({ documento: null })}><Plus size={16} /> Nuevo documento</button>
          )}
          <button type="button" className="btn-secondary" onClick={() => setVerTipos(true)} title="Ver o crear los tipos de documento"><ListChecks size={15} /> Tipos</button>
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Documento"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
          <ExportTableButton
            titulo="Documentos"
            columns={[{ key: 'documento', label: 'Documento' }, ...COLUMNAS]}
            defaultKeys={['documento', ...columnasVisibles]}
            rows={visibles}
            getValue={textoExportar}
          />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando documentos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">Todavía no hay documentos. Pulsa «Nuevo documento» para cargar el primero.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas} style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th style={{ width: '22%' }}>Documento <ColumnFilter cf={cf} col="documento" orden={cf.ordenDe('documento')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>
                      {COLUMNAS.find((c) => c.key === k)?.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k, k === 'estado' ? ['Más urgente primero', 'Menos urgente primero'] : undefined)} />
                    </th>
                  ))}
                  <th style={{ width: '22%' }}><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && <FilaSinResultados columnas={columnasVisibles.length + 2} mensaje="Nada coincide con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {visibles.map((f) => {
                  const d = f.documento;
                  const resaltada = !!d && d.id === resaltarId;
                  return (
                    <tr key={f.clave} ref={resaltada ? filaResaltada : undefined} style={resaltada ? { background: '#ebf8ff' } : undefined}>
                      <td className="doc-nombre">
                        <span className="doc-nombre-texto">
                          {f.nombre}
                          <small>{d ? (d.tieneArchivo || d.enlace ? '' : 'Sin archivo') : 'Todavía no está cargado'}</small>
                        </span>
                      </td>
                      {columnasVisibles.map((k) => <td key={k}>{celda(k, f)}</td>)}
                      <td>
                        <div className="doc-acciones">
                          {d ? (
                            <>
                              {d.tieneArchivo && (
                                <button type="button" className="btn-secondary btn-compacto" onClick={() => setVerPdf(d)} title="Abrir el archivo del documento"><Eye size={14} /> Ver</button>
                              )}
                              {!d.tieneArchivo && d.enlace && (
                                <a className="btn-secondary btn-compacto" href={d.enlace} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }} title="Abrir el enlace del documento"><ExternalLink size={14} /> Abrir</a>
                              )}
                              {d.enlaceVerificar && (
                                <a className="btn-secondary btn-compacto" href={d.enlaceVerificar} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }} title="Abrir el sitio donde se verifica"><ShieldCheck size={14} /> Verificar</a>
                              )}
                              {puedeEscribir && (
                                <button type="button" className="btn-secondary btn-compacto" onClick={() => setForm({ documento: d })}><Pencil size={14} /> Actualizar</button>
                              )}
                              {puedeEscribir && d.vence && (d.estado === 'POR_RENOVAR' || d.estado === 'VENCIDO') && !d.enRenovacion && (
                                <button type="button" className="btn-secondary btn-compacto" onClick={() => onRenovar(d)} title="Pedir el documento nuevo"><RefreshCw size={14} /> Renovar</button>
                              )}
                              {d.versionesAnteriores > 0 && (
                                <button
                                  type="button"
                                  className="btn-secondary icon-btn"
                                  onClick={() => setVerVersiones(d)}
                                  aria-label={`Versiones anteriores de ${f.nombre} (${d.versionesAnteriores})`}
                                  title={`Versiones anteriores (${d.versionesAnteriores})`}
                                >
                                  <History size={15} />
                                </button>
                              )}
                            </>
                          ) : (
                            puedeEscribir && (
                              <button type="button" className="btn-secondary btn-compacto" onClick={() => setForm({ documento: null, preset: { tipoId: f.faltante?.tipoId, alcance: f.faltante?.alcance } })}><Plus size={14} /> Subir</button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {form && (
        <DocumentoFormModal
          documento={form.documento}
          preset={form.preset}
          tipos={tipos}
          responsables={responsables}
          onClose={() => setForm(null)}
          onSaved={(texto) => { setForm(null); cambio(texto); }}
          onTipoCreado={(t) => setTipos((l) => [...l.filter((x) => x.id !== t.id), t])}
        />
      )}
      {verTipos && (
        <TiposModal
          tipos={tipos}
          puedeEscribir={puedeEscribir}
          onClose={() => setVerTipos(false)}
          onCambio={(t) => { cambio(t); }}
        />
      )}
      {verVersiones && <VersionesModal documento={verVersiones} onClose={() => setVerVersiones(null)} />}
      {verPdf && (
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setVerPdf(null)}>
          <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Archivo del documento" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{verPdf.nombre}{verPdf.aplicaA && verPdf.alcance !== 'GENERAL' ? ` · ${verPdf.aplicaA}` : ''}</h3>
              <button type="button" className="modal-close" onClick={() => setVerPdf(null)} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <FilePreview
                clave={`d${verPdf.id}-${verPdf.actualizadoEl}`}
                nombreArchivo={verPdf.archivoNombre ?? 'documento'}
                cargar={() => bajarArchivoDocumento(verPdf.id)}
                cargarOriginal={() => bajarArchivoDocumento(verPdf.id)}
              />
            </div>
            <div className="modal-actions"><button type="button" className="btn-secondary" onClick={() => setVerPdf(null)}>Cerrar</button></div>
          </div>
        </div>
      )}
    </>
  );
}
