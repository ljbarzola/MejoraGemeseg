import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { ExternalLink, Eye, History, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../common/FiltrarOrdenarMovil';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ColumnPickerMenu from '../../common/ColumnPickerMenu';
import ExportTableButton from '../../common/ExportTableButton';
import RowActionsMenu, { type RowAction } from '../../common/RowActionsMenu';
import FilePreview from '../../common/FilePreview';
import ErrorBanner from '../../common/ErrorBanner';
import AvisoExito from '../../../pages/operaciones/inventario/AvisoExito';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { filtroDeValores } from '../../../utils/columnFilters';
import { bajarArchivoDocumento, eliminarDocumentoEmpresa, getDocumentos, getResponsablesDocumento, restaurarDocumentoEmpresa, restaurarTipoDocumento } from '../../../services/documentos.service';
import ConfirmDialog from '../../common/ConfirmDialog';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import EliminarTipoModal from './EliminarTipoModal';
import type {
  AlcanceDocumento, Documento, EstadoFila, ResponsableDocumento, TipoDocumento, TipoFaltante,
} from '../../../types/documentos';
import { ALCANCE_LABEL, ESTADO_LABEL } from '../../../types/documentos';
import DocumentoFormModal, { type PresetDocumento } from './DocumentoFormModal';
import TiposModal from './TiposModal';
import VersionesModal from './VersionesModal';
import { COLOR_ESTADO, ORDEN_ESTADO, formatoFecha, mensajeError, textoDias } from './documentosUi';
import './documentos.css';
import { MarcaRepite } from '../AplicaCelda';
import { textoRepite } from '../documentosComun';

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
  /** Lo que va debajo del nombre: «Renueva: X» o, si se pidió y aún no llega, «Pedido a X». */
  sub: string | null;
  repite: number | null;
}

/** «Aplica a» en dos líneas (maqueta v4): la clase pequeña y debajo cuál. «General» va solo. */
const cualDe = (f: FilaVista) => (f.alcance === 'GENERAL' ? '' : f.aplicaA);

// El nombre del documento siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'aplicaA', label: 'Aplica a' },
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
  { key: 'repite', label: 'Se repite' },
];
// «Archivo» sale de la vista por defecto (2026-12-18): el botón «Abrir» ya dice si hay archivo; se puede volver a poner con «Columnas».
// Maqueta v4 (2026-12-18): Tipo, Aplica a, Vence (con «Renovar desde» debajo), Estado y Se repite. El resto, con «Columnas».
const DEFAULT_VISIBLE = ['tipo', 'aplicaA', 'venceEl', 'estado', 'repite'];
// Anchos para que a 1530 px las cabeceras quepan en una línea junto a su botón de filtro (lo demás se ajusta arrastrando).
const ANCHO: Record<string, string> = {
  aplicaA: '172px', tipo: '138px', numero: '120px', emitidoEl: '120px', venceEl: '140px', renovarDesde: '172px', dias: '120px', estado: '152px', responsable: '174px', archivo: '119px', actualizadoEl: '140px', notas: '200px', repite: '126px',
};

const contenidoDe = (d: Documento) => (d.tieneArchivo ? 'Archivo' : d.enlace ? 'Enlace' : d.versionNota ? 'Nota' : 'Sin archivo');

/**
 * Acciones de una fila (regla de la app: el SIGUIENTE paso visible y lo demás en «⋯»), siempre en el mismo sitio:
 * Renovar si ya toca > Subir si falta > Abrir el archivo o enlace > Actualizar.
 */
function AccionesDocumento({
  f, puedeEscribir, onVer, onActualizar, onEditar, onRenovar, onVersiones, onSubir, onEliminar, onQuitarTipo,
}: {
  onEliminar: (d: Documento) => void;
  /** Fila «Falta»: el tipo básico que no se usa se puede quitar. */
  onQuitarTipo: () => void;
  onEditar: (d: Documento) => void;
  f: FilaVista;
  puedeEscribir: boolean;
  onVer: (d: Documento) => void;
  onActualizar: (d: Documento) => void;
  onRenovar: (d: Documento) => void;
  onVersiones: (d: Documento) => void;
  onSubir: () => void;
}) {
  const d = f.documento;
  const todas: (RowAction & { clave: string })[] = [];
  if (!d) {
    if (puedeEscribir) {
      todas.push({ clave: 'subir', label: 'Subir', icon: <Plus size={14} />, onClick: onSubir });
      todas.push({ clave: 'quitar', label: 'No usamos este tipo (eliminar)', icon: <Trash2 size={14} />, onClick: onQuitarTipo, danger: true });
    }
  } else {
    const abrirUrl = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
    if (puedeEscribir && d.vence && (d.estado === 'POR_RENOVAR' || d.estado === 'VENCIDO') && !d.enRenovacion) {
      todas.push({ clave: 'renovar', label: 'Renovar', icon: <RefreshCw size={14} />, onClick: () => onRenovar(d), hint: 'Pide el documento nuevo al responsable' });
    }
    if (d.tieneArchivo) todas.push({ clave: 'abrir', label: 'Abrir', icon: <Eye size={14} />, onClick: () => onVer(d) });
    else if (d.enlace) { const url = d.enlace; todas.push({ clave: 'abrir', label: 'Abrir', icon: <ExternalLink size={14} />, onClick: () => abrirUrl(url) }); }
    if (puedeEscribir) todas.push({ clave: 'actualizar', label: 'Actualizar', icon: <Upload size={14} />, onClick: () => onActualizar(d), hint: 'Cargar el archivo o enlace nuevo' });
    if (d.enlaceVerificar) { const url = d.enlaceVerificar; todas.push({ clave: 'verificar', label: 'Verificar en el sitio oficial', icon: <ShieldCheck size={14} />, onClick: () => abrirUrl(url) }); }
    if (d.versionesAnteriores > 0) todas.push({ clave: 'versiones', label: `Versiones anteriores (${d.versionesAnteriores})`, icon: <History size={14} />, onClick: () => onVersiones(d) });
    if (puedeEscribir) todas.push({ clave: 'eliminar', label: 'Eliminar', icon: <Trash2 size={14} />, onClick: () => onEliminar(d), danger: true, separadorAntes: true });
  }
  const [principal, ...resto] = todas;
  if (!principal) return null;
  return (
    <div className="doc-acciones">
      <button type="button" className="btn-secondary btn-compacto doc-accion" onClick={principal.onClick} title={principal.hint}>
        {principal.icon} {principal.label}
      </button>
      {d && puedeEscribir ? (
        <button type="button" className="btn-secondary icon-btn doc-icono" onClick={() => onEditar(d)} title="Editar los datos" aria-label={`Editar ${f.nombre}`}>
          <Pencil size={15} />
        </button>
      ) : <span className="doc-accion-hueco" aria-hidden="true" />}
      {resto.length > 0 ? <RowActionsMenu actions={resto} /> : <span className="doc-accion-hueco" aria-hidden="true" />}
    </div>
  );
}

/**
 * Pestaña «Documentos»: todos los documentos con vigencia de la empresa (permisos, pólizas, convenios, uniformes, armas…).
 * Lo principal es el ESTADO, que sale de las fechas del propio documento: vigente, por renovar (desde «Renovar desde»),
 * vencido o no vence. Se cargan ya vigentes, sin aprobación. «Renovar» pide el documento nuevo por la vía de los pedidos.
 */
export default function DocumentosTab({
  puedeEscribir,
  onRenovar,
  resaltarId,
  buscarInicial,
  accion,
  onAccionAtendida,
  vistaControl,
  filtroTipo,
  recargar,
  entidadId,
  onQuitarEntidad,
}: {
  puedeEscribir: boolean;
  /** «Lista / Por provincia»: va en la barra de filtros. */
  vistaControl?: ReactNode;
  /** «Tipo: públicos / privados», junto al buscador. */
  filtroTipo?: ReactNode;
  /** Cambia cuando se creó algo desde «Subir/Pedir documento» de la cabecera: la lista se vuelve a cargar. */
  recargar?: number;
  /** Llegó desde la ficha de una entidad («Ver todo en Documentos»): solo los de esa entidad. */
  entidadId?: number | null;
  onQuitarEntidad?: () => void;
  /** «Nuevo documento» o «Tipos» pulsados en la cabecera de la página. */
  accion?: 'nuevo' | 'tipos' | null;
  onAccionAtendida?: () => void;
  /** «Renovar» crea un pedido del documento nuevo: lo abre quien contiene esta pestaña. */
  onRenovar: (d: Documento) => void;
  /** Documento al que se llega desde un aviso (se resalta la fila). */
  resaltarId?: number | null;
  /** Texto con el que abre el buscador (p. ej. el título de lo recién aprobado). */
  buscarInicial?: string;
}) {
  const columnPrefs = useColumnPreferences('documentos-lista-v4', DEFAULT_VISIBLE);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('documentos-lista-anchos', ['documento', ...columnasVisibles]);

  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [faltan, setFaltan] = useState<TipoFaltante[]>([]);
  const [tipos, setTipos] = useState<TipoDocumento[]>([]);
  const [responsables, setResponsables] = useState<ResponsableDocumento[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', buscarInicial ?? '');
  const [verPdf, setVerPdf] = useState<Documento | null>(null);
  const [verVersiones, setVerVersiones] = useState<Documento | null>(null);
  const [verTipos, setVerTipos] = useState(false);
  const [form, setForm] = useState<{ documento: Documento | null; preset?: PresetDocumento; modo?: 'editar' | 'actualizar' } | null>(null);
  const filaResaltada = useRef<HTMLTableRowElement | null>(null);
  const [eliminando, setEliminando] = useState<Documento | null>(null);
  const [quitandoTipo, setQuitandoTipo] = useState<{ id: number; nombre: string } | null>(null);
  const [deshacer, setDeshacer] = useState<{ texto: string; accion: () => Promise<unknown> } | null>(null);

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

  useEffect(() => { void cargar(); }, [cargar, recargar]);
  useEffect(() => {
    if (!accion) return;
    if (accion === 'nuevo' && puedeEscribir) setForm({ documento: null });
    if (accion === 'tipos') setVerTipos(true);
    onAccionAtendida?.();
  }, [accion, puedeEscribir, onAccionAtendida]);
  useEffect(() => {
    if (!puedeEscribir) return;
    getResponsablesDocumento().then(setResponsables).catch((err) => console.error(err));
  }, [puedeEscribir]);
  useEffect(() => {
    if (resaltarId && !loading) filaResaltada.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [resaltarId, loading]);

  const { tipo: tipoEntidad, coincide } = useFiltroEntidad();
  const filas = useMemo<FilaVista[]>(() => {
    const cargados: FilaVista[] = documentos.filter((d) => (!entidadId || d.entidadId === entidadId) && coincide({ id: d.entidadId })).map((d) => {
      // Pedido y todavía sin entregar (no tiene ninguna versión): sale como «Falta», con a quién se le pidió.
      const pedidoSinVersion = !d.versionId && !!d.pedidoA;
      return {
        clave: `d${d.id}`, documento: d, faltante: null, nombre: d.nombre, tipoNombre: d.tipoNombre, alcance: d.alcance, aplicaA: d.aplicaA,
        numero: d.numero, emitidoEl: d.emitidoEl, venceEl: d.venceEl, renovarDesde: d.renovarDesde, dias: d.dias, vence: d.vence,
        estado: pedidoSinVersion ? 'FALTA' : d.estado, responsableNombre: d.responsableNombre, contenido: contenidoDe(d), notas: d.notas, actualizadoEl: d.actualizadoEl,
        sub: pedidoSinVersion ? `Pedido a ${d.pedidoA}` : d.responsableNombre ? `Renueva: ${d.responsableNombre}` : null,
        repite: d.repiteCadaMeses ?? null,
      };
    });
    const faltantes: FilaVista[] = faltan.map((t) => ({
      clave: `f${t.tipoId}`, documento: null, faltante: t, nombre: t.tipoNombre, tipoNombre: t.tipoNombre, alcance: t.alcance, aplicaA: ALCANCE_LABEL[t.alcance],
      numero: null, emitidoEl: null, venceEl: null, renovarDesde: null, dias: null, vence: true,
      estado: 'FALTA', responsableNombre: null, contenido: '', notas: null, actualizadoEl: null, sub: 'Tipo básico sin cargar', repite: null,
    }));
    // Orden por defecto (2026-12-18, Leidy): lo más urgente arriba y, dentro de cada grupo, lo que vence antes.
    // Si la persona ordena por una columna, manda su orden.
    const rango = (x: FilaVista) =>
      x.documento?.enRenovacion ? 3 : x.estado === 'VENCIDO' ? 0 : x.estado === 'FALTA' ? 1 : x.estado === 'POR_RENOVAR' ? 2 : x.estado === 'VIGENTE' ? 4 : 5;
    // Con «Tipo» puesto solo quedan los de entidades: los tipos básicos sin cargar son generales de la empresa.
    return [...cargados, ...(entidadId || tipoEntidad ? [] : faltantes)].sort((a, b) =>
      rango(a) - rango(b) || (a.venceEl ?? '9999').localeCompare(b.venceEl ?? '9999') || a.nombre.localeCompare(b.nombre, 'es'));
  }, [documentos, faltan, entidadId, tipoEntidad, coincide]);

  const cf = useColumnFilters<FilaVista>(filas, [
    { key: 'documento', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'aplicaA', etiqueta: 'Aplica a', tipo: 'valores', getValues: (f) => ({ valor: f.alcance, etiqueta: ALCANCE_LABEL[f.alcance] }) },
    { key: 'cual', etiqueta: 'Cuál', tipo: 'valores', vacio: 'General', getValues: (f) => cualDe(f) || null },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (f) => f.tipoNombre },
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (f) => f.numero },
    { key: 'emitidoEl', etiqueta: 'Emitido', tipo: 'fecha', soloDia: true, getValue: (f) => f.emitidoEl },
    { key: 'venceEl', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (f) => f.venceEl },
    { key: 'renovarDesde', etiqueta: 'Renovar desde', tipo: 'fecha', soloDia: true, getValue: (f) => f.renovarDesde },
    { key: 'dias', etiqueta: 'Días para vencer', tipo: 'numero', getValue: (f) => f.dias },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, etiquetasConocidas: ESTADO_LABEL, getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO_LABEL[f.estado] }) },
    { key: 'responsable', etiqueta: 'Responsable', tipo: 'valores', vacio: 'Sin asignar', getValues: (f) => f.responsableNombre },
    { key: 'archivo', etiqueta: 'Archivo', tipo: 'valores', getValues: (f) => f.contenido || null, vacio: 'Falta' },
    { key: 'actualizadoEl', etiqueta: 'Actualizado', tipo: 'fecha', soloDia: true, getValue: (f) => f.actualizadoEl?.slice(0, 10) ?? null },
    { key: 'notas', etiqueta: 'Nota', tipo: 'texto', getValue: (f) => f.notas },
    { key: 'repite', etiqueta: 'Se repite', tipo: 'valores', vacio: 'No se repite', getValues: (f) => textoRepite(f.repite) },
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
    cargados: documentos.length,
    vigentes: filas.filter((f) => f.estado === 'VIGENTE' || f.estado === 'SIN_VENCIMIENTO').length,
  }), [filas, documentos]);

  // La cifra pulsada queda marcada; pulsarla otra vez (o «Todos») quita el filtro.
  const filtroEstado = cf.filtros.estado;
  const estadoActivo: EstadoFila | null =
    filtroEstado?.tipo === 'valores' && filtroEstado.incluir.length === 1 ? (filtroEstado.incluir[0] as EstadoFila) : null;
  const filtrarEstado = (estado: EstadoFila | null) => {
    cf.fijar('estado', estado && estado !== estadoActivo ? filtroDeValores([estado]) : null);
  };

  /** Qué hace el clic en el nombre: editar (con permiso), subir lo que falta, o abrir el archivo o enlace. */
  const abrirNombre = (f: FilaVista): (() => void) | null => {
    const d = f.documento;
    if (!d) return puedeEscribir ? () => setForm({ documento: null, preset: { tipoId: f.faltante?.tipoId, alcance: f.faltante?.alcance } }) : null;
    if (puedeEscribir) return () => setForm({ documento: d, modo: 'editar' });
    if (d.tieneArchivo) return () => setVerPdf(d);
    if (d.enlace) { const url = d.enlace; return () => window.open(url, '_blank', 'noopener,noreferrer'); }
    return null;
  };

  const cambio = (texto: string) => {
    if (texto) setAviso(texto);
    void cargar();
  };
  const cerrarDeshacer = useCallback(() => setDeshacer(null), []);
  const hacerDeshacer = async () => {
    const d = deshacer;
    if (!d) return;
    setDeshacer(null);
    setError('');
    try {
      await d.accion();
      cambio('Listo, se deshizo.');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo deshacer. Recarga la página e inténtalo de nuevo.'));
    }
  };
  const eliminarDocumento = async () => {
    const d = eliminando;
    if (!d) return;
    setEliminando(null);
    setError('');
    setAviso('');
    try {
      const r = await eliminarDocumentoEmpresa(d.id);
      setDeshacer({ texto: `«${d.nombre}» eliminado.`, accion: () => restaurarDocumentoEmpresa(d.id, r.reglas) });
      void cargar();
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo eliminar el documento. Inténtalo de nuevo.'));
    }
  };

  const celda = (k: string, f: FilaVista) => {
    switch (k) {
      case 'aplicaA': return cualDe(f)
        ? <><span className="doc-clase">{ALCANCE_LABEL[f.alcance]}</span><span className="truncate" title={f.aplicaA}>{f.aplicaA}</span></>
        : <span>{ALCANCE_LABEL[f.alcance]}</span>;
      case 'repite': return f.repite ? <MarcaRepite cadaMeses={f.repite} /> : <span className="doc-vacio">—</span>;
      case 'tipo': return f.tipoNombre;
      case 'numero': return f.numero ?? '—';
      case 'emitidoEl': return <span style={{ whiteSpace: 'nowrap' }}>{formatoFecha(f.emitidoEl)}</span>;
      case 'venceEl': return (
        <>
          <span style={{ whiteSpace: 'nowrap' }}>{f.estado === 'FALTA' ? '—' : f.vence ? formatoFecha(f.venceEl) : 'No vence'}</span>
          {f.estado !== 'FALTA' && f.vence && f.renovarDesde && !columnasVisibles.includes('renovarDesde') && <span className="doc-sub" style={{ whiteSpace: 'nowrap' }}>Renovar desde {formatoFecha(f.renovarDesde).slice(0, 5)}</span>}
        </>
      );
      case 'renovarDesde': return <span style={{ whiteSpace: 'nowrap' }}>{f.estado === 'FALTA' || !f.vence ? '—' : formatoFecha(f.renovarDesde)}</span>;
      case 'dias': return <span style={{ whiteSpace: 'nowrap', fontWeight: f.estado === 'VENCIDO' || f.estado === 'POR_RENOVAR' ? 700 : 400, color: f.estado === 'VENCIDO' ? '#c53030' : undefined }}>{f.vence && f.estado !== 'FALTA' ? textoDias(f.dias) : '—'}</span>;
      case 'estado': {
        const c = COLOR_ESTADO[f.estado];
        return (
          <>
            <span className="status-badge" style={{ background: c.bg, color: c.fg, ...(f.estado === 'FALTA' ? { border: '1px solid #feb2b2' } : null) }}>{ESTADO_LABEL[f.estado]}</span>
            {f.documento?.enRenovacion && <span className="doc-sub" title="Ya se pidió el documento nuevo">En renovación</span>}
          </>
        );
      }
      case 'responsable': return f.responsableNombre ? <span className="truncate" title={f.responsableNombre}>{f.responsableNombre}</span> : <span className="doc-vacio">Sin asignar</span>;
      case 'archivo': return f.documento && f.contenido !== 'Sin archivo' ? f.contenido : <span className="doc-vacio">{f.documento ? 'Sin archivo' : '—'}</span>;
      case 'actualizadoEl': return <span style={{ whiteSpace: 'nowrap' }}>{formatoFecha(f.actualizadoEl?.slice(0, 10))}</span>;
      case 'notas': return f.notas ?? '—';
      default: return null;
    }
  };

  const textoExportar = (f: FilaVista, k: string): string | number => {
    switch (k) {
      case 'documento': return f.nombre;
      case 'aplicaA': return f.aplicaA;
      case 'tipo': return f.tipoNombre;
      case 'numero': return f.numero ?? '';
      case 'emitidoEl': return f.emitidoEl ?? '';
      case 'venceEl': return f.venceEl ?? '';
      case 'renovarDesde': return f.renovarDesde ?? '';
      case 'dias': return f.dias ?? '';
      case 'estado': return ESTADO_LABEL[f.estado];
      case 'responsable': return f.responsableNombre ?? '';
      case 'archivo': return f.contenido;
      case 'actualizadoEl': return f.actualizadoEl?.slice(0, 10) ?? '';
      case 'notas': return f.notas ?? '';
      case 'repite': return textoRepite(f.repite) ?? '';
      default: return '';
    }
  };

  // Cifras con el formato de las franjas de la app (Dashboard de CP): pulsables, con la activa marcada.
  const kpi = (estado: EstadoFila | null, titulo: string, valor: number, detalle: string, tono: '' | 'rojo' | 'ambar') => {
    const activo = estado === estadoActivo;
    return (
      <button
        type="button"
        className={`dash-kpi${valor > 0 && tono ? ` doc-kpi--${tono}` : ''}${activo ? ' doc-kpi--activo' : ''}`}
        aria-pressed={activo}
        onClick={() => filtrarEstado(estado)}
      >
        <span className="dash-kpi-t">{titulo}</span>
        <span className="dash-kpi-v">{valor}</span>
        <span className="dash-kpi-d">{detalle}</span>
      </button>
    );
  };

  return (
    <>
      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      {deshacer && <AvisoExito texto={deshacer.texto} onCerrar={cerrarDeshacer} onDeshacer={() => void hacerDeshacer()} />}
      <ErrorBanner mensaje={error} />

      <div className="dash-kpis doc-kpis" role="group" aria-label="Filtrar por estado" data-testid="franja-documentos">
        {kpi(null, 'Todos', filas.length, loading ? 'Cargando…' : `${cifras.vigentes} al día`, '')}
        {kpi('VENCIDO', 'Vencidos', cifras.vencidos, cifras.vencidos ? 'Ya no valen: renuévalos' : 'Ninguno vencido', 'rojo')}
        {kpi('POR_RENOVAR', 'Por renovar', cifras.porRenovar, cifras.porRenovar ? 'Ya se puede pedir el nuevo' : 'Nada por renovar', 'ambar')}
        {kpi('FALTA', 'Faltan', cifras.faltan, cifras.faltan ? 'Tipos básicos sin cargar' : 'Están todos los básicos', 'rojo')}
      </div>

      <div className="filter-bar">
        <div className="filter-bar-fields">
          {vistaControl}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, entidad, provincia, número o responsable..."
            aria-label="Buscar documentos"
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
          {filtroTipo}
        </div>
        <div className="filter-bar-actions">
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
          <FiltrarOrdenarMovil cf={cf} ordenDe={(k) => cf.ordenDe(k, k === 'estado' ? ['Más urgente primero', 'Menos urgente primero'] : undefined)} resultados={visibles.length} />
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
      {entidadId && (
        <div className="doc-solo-entidad">
          Solo los documentos de <strong>{documentos.find((d) => d.entidadId === entidadId)?.entidadNombre ?? 'esta entidad'}</strong>.
          {onQuitarEntidad && <button type="button" className="doc-link-label" onClick={onQuitarEntidad}>Ver todos</button>}
        </div>
      )}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando documentos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">{tipoEntidad && documentos.length > 0 ? `Ningún documento de entidades ${tipoEntidad === 'PUBLICA' ? 'públicas' : 'privadas'}. Cambia «Tipo» a «Públicos y privados» para ver todo.` : 'Todavía no hay documentos. Pulsa «Subir documento» para cargar el primero.'}</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table doc-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: '232px' }}>Documento <ColumnFilter cf={cf} col="documento" orden={cf.ordenDe('documento')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>
                      {COLUMNAS.find((c) => c.key === k)?.label} {k === 'aplicaA'
                        ? <ColumnFilter cf={cf} col="cual" tambien="aplicaA" etiqueta="Aplica a" orden={cf.ordenDe('aplicaA')} />
                        : <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k, k === 'estado' ? ['Más urgente primero', 'Menos urgente primero'] : undefined)} />}
                    </th>
                  ))}
                  <th className="col-acciones doc-col-acciones"><span className="visually-hidden">Acciones</span></th>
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
                        {/* El nombre abre el documento para editarlo (como el nombre en Entidades); sin permiso, abre el archivo. */}
                        {abrirNombre(f) ? (
                          <button type="button" className="doc-nombre-boton" onClick={abrirNombre(f) ?? undefined} title={puedeEscribir ? 'Ver y editar los datos' : 'Abrir el documento'}>{f.nombre}</button>
                        ) : (
                          <span className="doc-nombre-texto">{f.nombre}</span>
                        )}
                        {f.sub && <span className="doc-sub truncate" title={f.sub}>{f.sub}</span>}
                      </td>
                      {columnasVisibles.map((k) => <td key={k}>{celda(k, f)}</td>)}
                      <td className="col-acciones doc-col-acciones">
                        <AccionesDocumento
                          f={f}
                          puedeEscribir={puedeEscribir}
                          onVer={setVerPdf}
                          onActualizar={(doc) => setForm({ documento: doc, modo: 'actualizar' })}
                          onEditar={(doc) => setForm({ documento: doc, modo: 'editar' })}
                          onRenovar={onRenovar}
                          onVersiones={setVerVersiones}
                          onSubir={() => setForm({ documento: null, preset: { tipoId: f.faltante?.tipoId, alcance: f.faltante?.alcance } })}
                          onEliminar={setEliminando}
                          onQuitarTipo={() => f.faltante && setQuitandoTipo({ id: f.faltante.tipoId, nombre: f.faltante.tipoNombre })}
                        />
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
          modo={form.modo}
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
      {eliminando && (
        <ConfirmDialog
          title="Eliminar el documento"
          danger
          confirmLabel="Eliminar"
          message={`Se quita «${eliminando.nombre}»${eliminando.aplicaA && eliminando.alcance !== 'GENERAL' ? ` (${eliminando.aplicaA})` : ''} de la lista y deja de avisar. ${eliminando.enRenovacion || eliminando.pedidoA ? 'Tiene un pedido abierto que sigue en «Por aprobar»: elimínalo ahí si ya no lo quieres (si se aprueba, el documento vuelve a aparecer). ' : ''}Podrás deshacerlo.`}
          onCancel={() => setEliminando(null)}
          onConfirm={() => void eliminarDocumento()}
        />
      )}
      {quitandoTipo && (
        <EliminarTipoModal
          tipo={quitandoTipo}
          tipos={tipos}
          onClose={() => setQuitandoTipo(null)}
          onEliminado={(texto, movido) => {
            const id = quitandoTipo.id;
            setQuitandoTipo(null);
            setDeshacer({ texto, accion: () => restaurarTipoDocumento(id, movido) });
            void cargar();
          }}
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
