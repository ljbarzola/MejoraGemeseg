import { useState, useEffect, useRef } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useNavigate } from 'react-router-dom';
import { FilePlus, FileText, FolderOpen, Settings2, Trash2 } from 'lucide-react';
import { getContracts, getContractTemplates, deleteContractTemplate, deleteContract, resolveContractFileUrl, getDriveConfig, type ContractTemplate } from '../../../services/personal.service';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import DatosContratoConfigModal from '../../../components/personal/DatosContratoConfigModal';
import { cedulaVisible } from '../../../utils/postulacionValidacion';
import { fechaDia } from '../../../components/personal/padron/fechas';
import { usePerm } from '../../../contexts/PermissionsContext';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useEsCelular } from '../../../hooks/useEsCelular';
import '../../../styles/lista-tarjetas.css';

// La cédula que se ve: la del padrón cuando el documento se guardó con la clave interna de la persona (documentos antiguos).
const cedulaDoc = (c: { cedula?: string | null; cedulaReal?: string | null }) => cedulaVisible(c.cedulaReal || c.cedula);

// Cómo se llama cada estado de un documento generado (lo que se ve en la tabla y en el filtro).
const ESTADO_DOCUMENTO: Record<string, string> = {
  DRAFT: 'Borrador',
  GENERATING: 'Generando',
  READY: 'Listo',
  SENT: 'Enviado',
  SIGNED: 'Firmado',
  CANCELLED: 'Cancelado',
};

const CLAVE_TABLA = 'rrhh-documentos-generados';
const COLUMNAS = [
  { key: 'cedula', label: 'Cédula' },
  { key: 'plantilla', label: 'Plantilla' },
  { key: 'estado', label: 'Estado' },
  { key: 'fecha', label: 'Fecha' },
];
const COLUMNAS_POR_DEFECTO = ['cedula', 'plantilla', 'estado', 'fecha'];
const ANCHO_COLUMNA: Record<string, number> = { cedula: 140, plantilla: 240, estado: 130, fecha: 130 };

export default function ContractsList() {
  const navigate = useNavigate();
  const esCelular = useEsCelular();
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('RRHH');
  const [contracts, setContracts] = useState<any[]>([]);
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [configurandoDatos, setConfigurandoDatos] = useState(false);

  const [confirmandoEliminarPlantilla, setConfirmandoEliminarPlantilla] = useState<number | null>(null);
  const [confirmandoEliminarDocumento, setConfirmandoEliminarDocumento] = useState<{ id: number; nombre: string } | null>(null);
  const [eliminandoDocumento, setEliminandoDocumento] = useState(false);
  // Sirve para los errores de plantilla y de documento: ambos salen en el mismo banner.
  const [deleteTemplateError, setDeleteTemplateError] = useState('');
  // Carpeta de Drive donde quedan los documentos generados. Está fija en
  // código (RRHH_DOCUMENTOS), no se configura desde la app — pero sí se ofrece
  // el enlace para abrirla, que es lo que hace falta en el día a día.
  const [carpetaDriveUrl, setCarpetaDriveUrl] = useState<string | null>(null);
  const deleteTemplateErrorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getDriveConfig('RRHH_DOCUMENTOS')
      .then((c: { driveFolderLink?: string } | null) => setCarpetaDriveUrl(c?.driveFolderLink || null))
      .catch(() => setCarpetaDriveUrl(null));
  }, []);

  useEffect(() => {
    if (deleteTemplateError) {
      deleteTemplateErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [deleteTemplateError]);

  const load = () => {
    setLoading(true);
    Promise.all([getContracts(), getContractTemplates()])
      .then(([c, t]) => { setContracts(c); setTemplates(t); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  // Los filtros viven en la cabecera de cada columna de «Documentos generados» (useColumnFilters).
  const cf = useColumnFilters<any>(contracts, [
    { key: 'guardia', etiqueta: 'Guardia', tipo: 'texto', getValue: (c) => c.nombreGuardia },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (c) => cedulaDoc(c) },
    { key: 'plantilla', etiqueta: 'Plantilla', tipo: 'valores', vacio: 'Sin plantilla', getValues: (c) => c.template?.name },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_DOCUMENTO),
      getValues: (c) => ({ valor: c.status, etiqueta: ESTADO_DOCUMENTO[c.status as string] || c.status }),
    },
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', getValue: (c) => c.createdAt },
  ]);

  // Columnas a gusto de cada persona: «Guardia» va primero y las acciones al final.
  const columnPrefs = useColumnPreferences(CLAVE_TABLA, COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns(CLAVE_TABLA, ['guardia', ...visibles, 'acciones']);
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const textoBusqueda = busqueda.trim().toLowerCase();
  const filas = textoBusqueda
    ? cf.filas.filter((c) => `${c.nombreGuardia || ''} ${cedulaDoc(c)} ${c.template?.name || ''}`.toLowerCase().includes(textoBusqueda))
    : cf.filas;
  const limpiarTodo = () => { cf.limpiar(); setBusqueda(''); };

  const handleDeleteTemplate = (id: number) => {
    setDeleteTemplateError('');
    setConfirmandoEliminarPlantilla(id);
  };

  const confirmarEliminarPlantilla = async () => {
    const id = confirmandoEliminarPlantilla;
    if (id == null) return;
    setConfirmandoEliminarPlantilla(null);
    try {
      await deleteContractTemplate(id);
      load();
    } catch (err: any) {
      setDeleteTemplateError(err.response?.data?.message || 'No se pudo eliminar la plantilla.');
    }
  };

  const confirmarEliminarDocumento = async () => {
    const doc = confirmandoEliminarDocumento;
    if (!doc) return;
    setEliminandoDocumento(true);
    try {
      await deleteContract(doc.id);
      setConfirmandoEliminarDocumento(null);
      load();
    } catch (err: any) {
      setConfirmandoEliminarDocumento(null);
      setDeleteTemplateError(err.response?.data?.message || 'No se pudo eliminar el documento. Inténtalo de nuevo.');
    } finally {
      setEliminandoDocumento(false);
    }
  };

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Contratos"
        description="Administra las plantillas de contratos y actas, y consulta los documentos que ya se generaron para cada guardia."
        actions={
          <>
            <button className="btn-secondary" onClick={() => navigate('/rrhh/contracts/generar')}>
              <FileText size={16} /> Generar documento
            </button>
            <RowActionsMenu
              label="Más acciones"
              boton={{ texto: 'Más acciones', title: 'Carpeta de documentos generados y datos del contrato' }}
              actions={[
                ...(carpetaDriveUrl ? [{ grupo: 'Drive', label: 'Ver carpeta de documentos', icon: <FolderOpen size={14} />, hint: 'Abre en Google Drive la carpeta donde se guardan los documentos generados', onClick: () => { window.open(carpetaDriveUrl, '_blank', 'noopener,noreferrer'); } }] : []),
                { grupo: 'Configuración', label: 'Configurar datos del contrato', icon: <Settings2 size={14} />, onClick: () => setConfigurandoDatos(true) },
              ]}
            />
            <button className="auth-btn" onClick={() => navigate('/rrhh/contracts/plantillas/nueva')}>
              <FilePlus size={16} /> Nueva plantilla
            </button>
          </>
        }
      />

      {deleteTemplateError && (
        <div ref={deleteTemplateErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{deleteTemplateError}</div>
      )}

      <div className="admin-section">
        <h3 style={{ marginBottom: '12px' }}>Plantillas</h3>
        <p style={{ fontSize: '0.85rem', color: '#718096', margin: '0 0 12px' }}>
          Modelos de documento (contratos, actas, etc.) usados para "Generar Documento" — elige un guardia y uno de estos tipos.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '24px' }}>
          {templates.length === 0 ? (
            <div style={{ color: '#718096', fontSize: '0.9rem' }}>No hay plantillas todavía. Crea una para empezar.</div>
          ) : templates.map((t) => (
            // Tarjeta en columna: todas las de una fila miden lo mismo (la rejilla las estira) y la fila de
            // botones se pega al fondo con margin-top:auto, aunque el nombre ocupe dos líneas.
            <div key={t.id} style={{ background: 'white', borderRadius: '12px', padding: '16px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{t.name}</div>
              <div style={{ fontSize: '0.8rem', color: '#718096', margin: '4px 0 10px' }}>{t.type}</div>
              <div style={{ fontSize: '0.78rem', marginBottom: '10px' }}>
                {t.docxPath ? (
                  <span style={{ color: '#276749' }}>✓ Documento cargado{t.fields?.length ? ` · ${t.fields.length} campo(s)` : ''}</span>
                ) : (
                  <span style={{ color: '#c53030' }}>⚠ Falta cargar el documento</span>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px', marginTop: 'auto' }}>
                <button className="btn-secondary" style={{ flex: 1, fontSize: '0.8rem' }} onClick={() => navigate(`/rrhh/contracts/plantillas/${t.id}`)}>Configurar</button>
                <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => handleDeleteTemplate(t.id)} title="Eliminar plantilla" aria-label="Eliminar plantilla"><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>

        <h3 style={{ marginBottom: '12px' }}>Documentos Generados</h3>
        {!loading && contracts.length > 0 && (
          <>
            <div className="filter-bar filter-bar--lista">
              <div className="filter-bar-fields">
                <input
                  type="text"
                  aria-label="Buscar documento generado"
                  placeholder="Buscar por guardia, cédula o plantilla..."
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  style={{ flex: '1 1 260px', minWidth: '200px', maxWidth: '380px', padding: '9px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.88rem' }}
                />
              </div>
              <div className="filter-bar-actions">
                <ColumnPickerMenu
                  columns={COLUMNAS}
                  visible={columnPrefs.visible}
                  pinned={columnPrefs.pinned}
                  maxPinned={columnPrefs.maxPinned}
                  fixedLabel="Guardia"
                  onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
                />
                <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
                <ClearFiltersButton onClear={limpiarTodo} disabled={!cf.hayFiltros && !busqueda} />
              </div>
            </div>
            <ChipsFiltros cf={cf} />
          </>
        )}
        {loading ? (
          <div className="loading-state">Cargando...</div>
        ) : contracts.length === 0 ? (
          <div className="empty-state">No hay documentos generados todavía.</div>
        ) : esCelular ? (
          <div className="lista-tarjetas">
            {filas.length === 0 && <div className="empty-state">No hay documentos que coincidan con la búsqueda o los filtros.</div>}
            {filas.map((c) => (
              <article key={c.id} className="lista-tarjeta">
                <div className="lista-tarjeta-cab">
                  <div className="lista-tarjeta-titulo">
                    <div className="lista-tarjeta-nombre">{c.nombreGuardia}</div>
                    <div className="lista-tarjeta-sub">{c.template?.name}</div>
                  </div>
                  <span className="status-badge" style={{ backgroundColor: c.status === 'DRAFT' ? '#fefcbf' : '#c6f6d5', color: c.status === 'DRAFT' ? '#975a16' : '#276749' }}>
                    {ESTADO_DOCUMENTO[c.status as string] || c.status}
                  </span>
                </div>
                <dl className="lista-tarjeta-datos">
                  <div className="lista-tarjeta-par"><dt>Cédula</dt><dd style={{ fontFamily: 'monospace' }}>{cedulaDoc(c)}</dd></div>
                  <div className="lista-tarjeta-par"><dt>Fecha</dt><dd>{fechaDia(c.createdAt)}</dd></div>
                </dl>
                <div className="lista-tarjeta-acciones">
                  {c.generatedUrl && (
                    <a href={resolveContractFileUrl(c.generatedUrl)} target="_blank" rel="noopener noreferrer" className="auth-btn" style={{ padding: '8px 16px', textDecoration: 'none' }}>Ver PDF</a>
                  )}
                  {puedeEscribir && (
                    <button
                      type="button"
                      className="btn-secondary icon-btn"
                      style={{ color: '#c53030' }}
                      title="Eliminar documento"
                      aria-label={`Eliminar documento de ${c.nombreGuardia}`}
                      onClick={() => { setDeleteTemplateError(''); setConfirmandoEliminarDocumento({ id: c.id, nombre: c.nombreGuardia }); }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table
              className="tasks-table resizable-table"
              ref={tablaRef}
              data-fijas={columnPrefs.fijas}
              style={{ minWidth: `${240 + visibles.reduce((t, k) => t + (ANCHO_COLUMNA[k] ?? 140), 0) + 130}px` }}
            >
              <thead>
                <tr>
                  <th style={{ width: '240px' }}>Guardia<ColumnFilter cf={cf} col="guardia" orden={cf.ordenDe('guardia')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: `${ANCHO_COLUMNA[k] ?? 140}px` }}>
                      {COLUMNAS.find((c) => c.key === k)!.label}<ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acc-fija" style={{ width: '130px' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay documentos que coincidan con la búsqueda o los filtros." onLimpiar={limpiarTodo} />
                )}
                {filas.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.nombreGuardia}</td>
                    {visibles.map((k) => {
                      switch (k) {
                        case 'cedula': return <td key={k} style={{ fontFamily: 'monospace' }}>{cedulaDoc(c)}</td>;
                        case 'plantilla': return <td key={k}>{c.template?.name}</td>;
                        case 'estado': return (
                          <td key={k}>
                            <span className="status-badge" style={{
                              backgroundColor: c.status === 'DRAFT' ? '#fefcbf' : '#c6f6d5',
                              color: c.status === 'DRAFT' ? '#975a16' : '#276749',
                            }}>
                              {ESTADO_DOCUMENTO[c.status as string] || c.status}
                            </span>
                          </td>
                        );
                        case 'fecha': return <td key={k}>{fechaDia(c.createdAt)}</td>;
                        default: return <td key={k} />;
                      }
                    })}
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {c.generatedUrl && (
                          <a href={resolveContractFileUrl(c.generatedUrl)} target="_blank" rel="noopener noreferrer">Ver PDF</a>
                        )}
                        {puedeEscribir && (
                          <button
                            type="button"
                            className="btn-secondary icon-btn"
                            style={{ color: '#c53030' }}
                            title="Eliminar documento"
                            aria-label={`Eliminar documento de ${c.nombreGuardia}`}
                            onClick={() => {
                              setDeleteTemplateError('');
                              setConfirmandoEliminarDocumento({ id: c.id, nombre: c.nombreGuardia });
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {configurandoDatos && <DatosContratoConfigModal onClose={() => setConfigurandoDatos(false)} />}

      {confirmandoEliminarPlantilla !== null && (
        <ConfirmDialog
          title="Eliminar plantilla"
          message="¿Eliminar esta plantilla? Solo se puede si no tiene documentos generados; si los tiene, elimínalos primero desde la tabla de Documentos Generados."
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminarPlantilla}
          onCancel={() => setConfirmandoEliminarPlantilla(null)}
        />
      )}

      {confirmandoEliminarDocumento && (
        <ConfirmDialog
          title="Eliminar documento"
          message={`¿Eliminar el documento de ${confirmandoEliminarDocumento.nombre}? Se borra de la lista y también el PDF guardado en Google Drive. No se puede deshacer.`}
          confirmLabel={eliminandoDocumento ? 'Eliminando...' : 'Sí, eliminar'}
          danger
          onConfirm={confirmarEliminarDocumento}
          onCancel={() => { if (!eliminandoDocumento) setConfirmandoEliminarDocumento(null); }}
        />
      )}
    </div>
  );
}
