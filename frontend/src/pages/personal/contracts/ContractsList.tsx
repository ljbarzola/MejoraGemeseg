import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { FilePlus, FileText, FolderOpen, Settings2, Trash2 } from 'lucide-react';
import { getContracts, getContractTemplates, deleteContractTemplate, deleteContract, resolveContractFileUrl, getDriveConfig, type ContractTemplate } from '../../../services/personal.service';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import DatosContratoConfigModal from '../../../components/personal/DatosContratoConfigModal';
import { cedulaVisible } from '../../../utils/postulacionValidacion';
import { usePerm } from '../../../contexts/PermissionsContext';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';

// Cómo se llama cada estado de un documento generado (lo que se ve en la tabla y en el filtro).
const ESTADO_DOCUMENTO: Record<string, string> = {
  DRAFT: 'Borrador',
  GENERATING: 'Generando',
  READY: 'Listo',
  SENT: 'Enviado',
  SIGNED: 'Firmado',
  CANCELLED: 'Cancelado',
};

export default function ContractsList() {
  const navigate = useNavigate();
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
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (c) => cedulaVisible(c.cedula) },
    { key: 'plantilla', etiqueta: 'Plantilla', tipo: 'valores', vacio: 'Sin plantilla', getValues: (c) => c.template?.name },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_DOCUMENTO),
      getValues: (c) => ({ valor: c.status, etiqueta: ESTADO_DOCUMENTO[c.status as string] || c.status }),
    },
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', getValue: (c) => c.createdAt },
  ]);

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
            <div className="filter-bar">
              <div className="filter-bar-fields" />
              <div className="filter-bar-actions">
                <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
              </div>
            </div>
            <ChipsFiltros cf={cf} />
          </>
        )}
        {loading ? (
          <div className="loading-state">Cargando...</div>
        ) : contracts.length === 0 ? (
          <div className="empty-state">No hay documentos generados todavía.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>Guardia<ColumnFilter cf={cf} col="guardia" orden={cf.ordenDe('guardia')} /></th>
                  <th>Cédula<ColumnFilter cf={cf} col="cedula" orden={cf.ordenDe('cedula')} /></th>
                  <th>Plantilla<ColumnFilter cf={cf} col="plantilla" orden={cf.ordenDe('plantilla')} /></th>
                  <th>Estado<ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                  <th>Fecha<ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && (
                  <FilaSinResultados columnas={6} mensaje="No hay documentos que coincidan con los filtros." onLimpiar={cf.limpiar} />
                )}
                {cf.filas.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.nombreGuardia}</td>
                    <td style={{ fontFamily: 'monospace' }}>{cedulaVisible(c.cedula)}</td>
                    <td>{c.template?.name}</td>
                    <td>
                      <span className="status-badge" style={{
                        backgroundColor: c.status === 'DRAFT' ? '#fefcbf' : '#c6f6d5',
                        color: c.status === 'DRAFT' ? '#975a16' : '#276749',
                      }}>
                        {ESTADO_DOCUMENTO[c.status as string] || c.status}
                      </span>
                    </td>
                    <td>{new Date(c.createdAt).toLocaleDateString('es-EC')}</td>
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
