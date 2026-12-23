import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Download, Eye, FileUp, HelpCircle, History, Pencil, Plus } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import CajaBuscar, { coincideBusqueda } from '../../components/custodias/config/CajaBuscar';
import {
  HistorialModal, ProcedimientoFormModal, ReemplazarArchivoModal, VerProcedimientoModal,
} from '../../components/custodias/ProcedimientoModales';
import { mensajeDeError } from '../../components/custodias/ClienteSelect';
import {
  archivarProcedimiento, descargarArchivoProcedimiento, getProcedimientos,
} from '../../services/procedimientos.service';
import type { Procedimiento } from '../../types/procedimientos';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { usePermissions } from '../../hooks/usePermissions';
import { COLOR_VENCIMIENTO, estadoVencimiento } from '../../utils/procedimientos';
import { fechaHoraEC } from '../../utils/formatoCampo';
import '../../components/common/controlesPropios.css';
import '../../components/custodias/listas/listas.css';

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'categoria', label: 'Categoría' },
  { key: 'vence', label: 'Vence' },
  { key: 'custodios', label: 'Custodios' },
  { key: 'clientes', label: 'Clientes' },
  { key: 'version', label: 'Versión' },
  { key: 'actualizado', label: 'Actualizado' },
];
const COLUMNAS_POR_DEFECTO = COLUMNAS.map((c) => c.key);
const ANCHO: Record<string, number> = { categoria: 140, vence: 165, custodios: 150, clientes: 140, version: 120, actualizado: 160 };

const PASOS: { titulo: string; texto: string }[] = [
  { titulo: 'Qué es', texto: 'Los documentos generales que hay que tener a mano: permisos, procedimientos e instructivos. La oficina los sube aquí una sola vez y se consultan cuando haga falta.' },
  { titulo: 'Custodios', texto: 'Los que marques «Visible para custodios» aparecen en el celular del viaje, en el botón de libro de la cabecera. El celular los guarda al abrirlos con señal, así que se pueden leer también sin señal.' },
  { titulo: 'Clientes', texto: 'Los que marques «Visible para clientes» los ve cada cliente en la pestaña «Procedimientos» de su portal (Custodias › Clientes › «Acceso al portal» da el acceso).' },
  { titulo: 'Vencimiento', texto: 'Si un documento tiene fecha de vencimiento, Operaciones recibe un aviso en la app a los 30 días, a los 7, el día que vence y cuando ya venció.' },
  { titulo: 'Versiones', texto: '«Reemplazar archivo» sube la versión nueva y deja la anterior en el historial: nada se pierde. «Archivar» saca el documento de la lista y del celular sin borrarlo; con «Mostrar archivados» se vuelve a ver y se puede restaurar.' },
];

function Ayuda({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Cómo funcionan los procedimientos" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Procedimientos</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          {PASOS.map((p) => (
            <div key={p.titulo}>
              <strong style={{ color: '#1e3a5f' }}>{p.titulo}</strong>
              <p style={{ margin: '2px 0 0', fontSize: '0.88rem', color: '#4a5568', lineHeight: 1.5 }}>{p.texto}</p>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Entendido</button>
        </div>
      </div>
    </div>
  );
}

const siNo = (v: boolean) => (v ? 'Sí' : 'No');

/**
 * Custodias › Procedimientos (ruta `/custodias/procedimientos`): documentos informativos (permisos, procedimientos,
 * instructivos) que sube la oficina, que los custodios consultan en el celular aunque no haya señal y que algunos
 * se muestran a los clientes. Permisos de la sección CUSTODIAS (quien solo ve, consulta y descarga).
 */
export default function ProcedimientosPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CUSTODIAS');
  const [lista, setLista] = useState<Procedimiento[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [archivados, setArchivados] = useState(false);
  const [busca, setBusca] = useState('');
  const [ayuda, setAyuda] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [editando, setEditando] = useState<Procedimiento | null>(null);
  const [viendo, setViendo] = useState<Procedimiento | null>(null);
  const [reemplazando, setReemplazando] = useState<Procedimiento | null>(null);
  const [historial, setHistorial] = useState<Procedimiento | null>(null);

  const cargar = useCallback(() => {
    getProcedimientos(archivados)
      .then((l) => { setLista(l); setError(''); })
      .catch((err) => setError(mensajeDeError(err, 'No se pudieron cargar los documentos. Inténtalo de nuevo.')))
      .finally(() => setCargando(false));
  }, [archivados]);
  useEffect(() => { setCargando(true); cargar(); }, [cargar]);

  const columnPrefs = useColumnPreferences('custodias-procedimientos', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('custodias-procedimientos', ['titulo', ...visibles, 'acciones']);

  const cf = useColumnFilters<Procedimiento>(lista, [
    { key: 'titulo', etiqueta: 'Título', tipo: 'texto', getValue: (p) => p.titulo },
    { key: 'categoria', etiqueta: 'Categoría', tipo: 'valores', getValues: (p) => p.categoria },
    { key: 'vence', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (p) => p.venceEl },
    { key: 'custodios', etiqueta: 'Custodios', tipo: 'valores', orden: ['Sí', 'No'], getValues: (p) => siNo(p.visibleCustodios) },
    { key: 'clientes', etiqueta: 'Clientes', tipo: 'valores', orden: ['Sí', 'No'], getValues: (p) => siNo(p.visibleClientes) },
    { key: 'version', etiqueta: 'Versión', tipo: 'numero', getValue: (p) => p.version },
    { key: 'actualizado', etiqueta: 'Actualizado', tipo: 'fecha', getValue: (p) => p.actualizadoEn },
  ]);
  const filas = useMemo(
    () => cf.filas.filter((p) => coincideBusqueda(busca, p.titulo, p.categoria, p.descripcion, p.archivoNombre)),
    [cf.filas, busca],
  );
  const hayFiltros = cf.hayFiltros || busca.trim() !== '';
  const limpiar = () => { cf.limpiar(); setBusca(''); };
  const categoriasExistentes = useMemo(() => Array.from(new Set(lista.map((p) => p.categoria))), [lista]);

  async function archivar(p: Procedimiento, archivar: boolean) {
    setError('');
    try {
      await archivarProcedimiento(p.id, archivar);
      cargar();
    } catch (err) {
      setError(mensajeDeError(err, archivar ? 'No se pudo archivar el documento. Inténtalo de nuevo.' : 'No se pudo restaurar el documento. Inténtalo de nuevo.'));
    }
  }

  async function descargar(p: Procedimiento) {
    setError('');
    try {
      await descargarArchivoProcedimiento(p.id, p.archivoNombre ?? 'documento');
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo descargar el archivo. Inténtalo de nuevo.'));
    }
  }

  const acciones = (p: Procedimiento): RowAction[] => {
    const a: RowAction[] = [{ label: 'Ver documento', icon: <Eye size={14} />, onClick: () => setViendo(p) }];
    if (p.tieneArchivo) a.push({ label: 'Descargar', icon: <Download size={14} />, onClick: () => { void descargar(p); } });
    if (puedeEscribir) {
      a.push({ label: 'Editar', icon: <Pencil size={14} />, onClick: () => setEditando(p) });
      a.push({
        label: p.tieneArchivo ? 'Reemplazar archivo' : 'Agregar archivo', icon: <FileUp size={14} />,
        hint: p.tieneArchivo ? 'El anterior queda en el historial' : undefined, onClick: () => setReemplazando(p),
      });
    }
    a.push({ label: 'Historial', icon: <History size={14} />, onClick: () => setHistorial(p) });
    if (puedeEscribir) {
      a.push(p.archivado
        ? { label: 'Restaurar', icon: <ArchiveRestore size={14} />, onClick: () => { void archivar(p, false); } }
        : { label: 'Archivar', icon: <Archive size={14} />, hint: 'Sale de la lista y del celular', onClick: () => { void archivar(p, true); } });
    }
    return a;
  };

  const celda = (k: string, p: Procedimiento) => {
    switch (k) {
      case 'categoria': return <span className="truncate">{p.categoria}</span>;
      case 'vence': {
        const e = estadoVencimiento(p.venceEl);
        if (e.nivel === 'sin') return <span style={{ color: COLOR_VENCIMIENTO.sin.texto }}>—</span>;
        const c = COLOR_VENCIMIENTO[e.nivel];
        return <span className="status-badge" style={{ background: c.fondo, color: c.texto, whiteSpace: 'nowrap' }}>{e.texto}</span>;
      }
      case 'custodios': return siNo(p.visibleCustodios);
      case 'clientes': return siNo(p.visibleClientes);
      case 'version': return `v${p.version}`;
      case 'actualizado': return fechaHoraEC(p.actualizadoEn);
      default: return null;
    }
  };

  const botonAyuda = (
    <button type="button" className="btn-secondary btn-icon-toolbar btn-como-funciona" onClick={() => setAyuda(true)} title="Cómo funciona" aria-label="Cómo funcionan los procedimientos">
      <HelpCircle size={18} />
    </button>
  );

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Custodias"
        title="Procedimientos"
        description="Permisos, procedimientos e instructivos que los custodios consultan en el celular, incluso sin señal."
        actions={(
          <>
            {botonAyuda}
            {puedeEscribir && <button type="button" className="auth-btn" onClick={() => setSubiendo(true)}><Plus size={16} /> Subir documento</button>}
          </>
        )}
      />

      <ErrorBanner mensaje={error} />

      <div className="filter-bar cus-barra" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <CajaBuscar value={busca} onChange={setBusca} placeholder="Buscar por título, categoría o archivo…" />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.88rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>
            <input type="checkbox" className="chk-propio" checked={archivados} onChange={(e) => setArchivados(e.target.checked)} />
            Mostrar archivados
          </label>
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Título"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {cargando && lista.length === 0 ? (
          <div className="loading-state">Cargando documentos...</div>
        ) : lista.length === 0 ? (
          <div className="empty-state">
            <div>
              {archivados ? 'No hay documentos.' : 'Todavía no hay documentos.'}
              {puedeEscribir ? ' Sube el primero con «Subir documento».' : ''}
            </div>
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 215 }}>Título <ColumnFilter cf={cf} col="titulo" orden={cf.ordenDe('titulo')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>{COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="Ningún documento coincide con la búsqueda o los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {filas.map((p) => (
                  <tr key={p.id} style={p.archivado ? { opacity: 0.65 } : undefined}>
                    <td>
                      <a href="#ver" className="enlace-tabla" style={{ fontWeight: 600 }} onClick={(e) => { e.preventDefault(); setViendo(p); }}>
                        {p.titulo}
                      </a>
                      {p.archivado && <span className="status-badge" style={{ marginLeft: 8, background: '#edf2f7', color: '#4a5568' }}>Archivado</span>}
                      {p.descripcion && <div className="truncate" style={{ fontSize: '0.78rem', color: '#718096' }}>{p.descripcion}</div>}
                    </td>
                    {visibles.map((k) => <td key={k}>{celda(k, p)}</td>)}
                    <td className="col-acciones"><RowActionsMenu actions={acciones(p)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {ayuda && <Ayuda onClose={() => setAyuda(false)} />}
      {viendo && <VerProcedimientoModal procedimiento={viendo} onClose={() => setViendo(null)} />}
      {historial && <HistorialModal procedimiento={historial} onClose={() => setHistorial(null)} />}
      {(subiendo || editando) && (
        <ProcedimientoFormModal
          procedimiento={editando ?? undefined}
          categoriasExistentes={categoriasExistentes}
          onClose={() => { setSubiendo(false); setEditando(null); }}
          onGuardado={() => { setSubiendo(false); setEditando(null); cargar(); }}
        />
      )}
      {reemplazando && (
        <ReemplazarArchivoModal
          procedimiento={reemplazando}
          onClose={() => setReemplazando(null)}
          onHecho={() => { setReemplazando(null); cargar(); }}
        />
      )}
    </div>
  );
}
