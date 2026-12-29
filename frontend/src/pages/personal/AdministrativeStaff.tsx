import { useState, useEffect, useRef } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import { useEsCelular } from '../../hooks/useEsCelular';
import '../../styles/lista-tarjetas.css';
import { useSortableTable } from '../../hooks/useSortableTable';
import { RefreshCw, Settings, FileCog, X, IdCard, UserPlus } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';
import { extractDriveFolderId, buildDriveFolderLink } from '../../utils/driveLink';
import { formatFechaHoraSync } from '../../utils/formatFechaHora';
import {
  getDriveTree,
  syncPersonalAdminFolder,
  deleteDriveEmployee,
  getDriveConfig,
  saveDriveConfig,
  testDriveConnection,
  getAdministrativoFicha,
  type AdministrativeStaffFicha,
} from '../../services/personal.service';
import AdministrativoDetalleModal from '../../components/personal/AdministrativoDetalleModal';
import AdministrativeStaffConfigModal from '../../components/personal/AdministrativeStaffConfigModal';
import NuevoPersonalAdministrativoModal from '../../components/personal/NuevoPersonalAdministrativoModal';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import OpenFolderButton from '../../components/common/OpenFolderButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { diaDe, fechaDia } from '../../components/personal/padron/fechas';

interface StaffRow {
  employeeName: string;
  cedula: string;
  puesto?: string | null;
  documentCount: number;
  folderUrl?: string;
  lastSyncAt?: string;
  ficha?: AdministrativeStaffFicha;
}

const CLAVE_TABLA = 'personal-administrativo-v2';
const COLUMNAS_ELEGIBLES = [
  { key: 'puesto', label: 'Puesto' },
  { key: 'departamento', label: 'Departamento' },
  { key: 'ingreso', label: 'Fecha de ingreso' },
  { key: 'estado', label: 'Estado' },
  { key: 'cumplimiento', label: 'Archivos' },
];
const COLUMNAS_POR_DEFECTO = ['puesto', 'ingreso', 'estado', 'cumplimiento'];
// Ancho inicial (px) de cada columna: el justo para leer el nombre y la cabecera con su botón de filtro sin cortes.
const ANCHO_NOMBRE = 300;
const ANCHO_ACCIONES = 104;
const ANCHO_COLUMNA: Record<string, number> = { puesto: 210, departamento: 170, ingreso: 180, estado: 120, cumplimiento: 140 };

export default function AdministrativeStaff() {
  const { canWrite } = usePerm();
  const canEdit = canWrite('RRHH');
  const [showNuevo, setShowNuevo] = useState(false);
  const [nuevoOk, setNuevoOk] = useState('');
  // Columnas a gusto de cada persona (se guardan en su cuenta): el nombre va siempre primero; el resto se muestra, oculta, reordena
  // y se ensancha desde «Columnas» o arrastrando el borde. Por defecto se ve lo que casi siempre se llena (Departamento está vacío en
  // la mayoría de las fichas y se activa desde «Columnas» si hace falta).
  const columnPrefs = useColumnPreferences(CLAVE_TABLA, COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_ELEGIBLES.some((c) => c.key === k));
  const tablaRef = useResizableColumns(CLAVE_TABLA, ['nombre', ...visibles, 'acciones']);
  const esCelular = useEsCelular();
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<StaffRow | null>(null);
  const [showDocTypesModal, setShowDocTypesModal] = useState(false);

  // Configuración de la carpeta de Drive propia de Personal Administrativo
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [driveConfig, setDriveConfig] = useState<any>(null);
  const [configFolderId, setConfigFolderId] = useState('');
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConfig, setTestingConfig] = useState(false);
  const [configTestResult, setConfigTestResult] = useState<any>(null);
  const [configError, setConfigError] = useState('');

  const [confirmandoEliminar, setConfirmandoEliminar] = useState<StaffRow | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const deleteErrorRef = useRef<HTMLDivElement>(null);
  const [syncError, setSyncError] = useState('');

  // El botón "Eliminar" puede estar en una fila lejos del inicio de una tabla
  // larga; el banner de error se pinta arriba de la página, así que se hace
  // scrollIntoView para que RRHH no se lo pierda.
  useEffect(() => {
    if (deleteError) {
      deleteErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [deleteError]);

  // La más reciente entre todas las filas — cada una trae su propio
  // lastSyncAt (EmployeeDriveFolder), no hace falta guardar nada aparte.
  const ultimaSincronizacion = staff.reduce<string | undefined>((max, r) => {
    if (!r.lastSyncAt) return max;
    if (!max || new Date(r.lastSyncAt) > new Date(max)) return r.lastSyncAt;
    return max;
  }, undefined);

  const loadStaff = () => {
    setLoading(true);
    getDriveTree()
      .then(async (tree) => {
        const rows: StaffRow[] = tree.PERSONAL_ADMIN || [];
        const fichas = await Promise.all(
          rows.map((r) => getAdministrativoFicha(r.cedula).catch(() => undefined)),
        );
        setStaff(rows.map((r, i) => ({ ...r, ficha: fichas[i] })));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadStaff(); }, []);

  const handleSync = async () => {
    setSyncing(true);
    setSyncError('');
    try {
      const result = await syncPersonalAdminFolder();
      loadStaff();
      if (Array.isArray(result?.errors) && result.errors.length > 0) {
        setSyncError(result.errors.join(' '));
      }
    } catch (err: any) {
      setSyncError(err.response?.data?.message || 'No se pudo sincronizar con Drive. Inténtalo de nuevo en unos minutos.');
    } finally {
      setSyncing(false);
    }
  };

  const openConfigModal = () => {
    setShowConfigModal(true);
    setConfigError('');
    setConfigTestResult(null);
    setLoadingConfig(true);
    getDriveConfig('PERSONAL_ADMIN')
      .then((data) => {
        if (data) {
          setDriveConfig(data);
          setConfigFolderId(data.driveFolderId ? (data.driveFolderLink || buildDriveFolderLink(data.driveFolderId)) : '');
        }
      })
      .catch((err: any) => {
        setConfigError(err.response?.data?.message || 'No se pudo cargar la configuración de Drive.');
      })
      .finally(() => setLoadingConfig(false));
  };

  const handleTestConfig = async () => {
    const cleanId = extractDriveFolderId(configFolderId);
    if (!cleanId) { setConfigError('Pega el enlace completo de la carpeta raíz para probar la conexión.'); return; }
    setTestingConfig(true);
    setConfigTestResult(null);
    setConfigError('');
    try {
      const result = await testDriveConnection({ driveFolderId: cleanId, type: 'PERSONAL_ADMIN' });
      setConfigTestResult(result);
    } catch (err: any) {
      setConfigTestResult({ success: false, message: err.response?.data?.message || 'No se pudo probar la conexión. Inténtalo de nuevo.' });
    } finally {
      setTestingConfig(false);
    }
  };

  const handleSaveConfig = async () => {
    const cleanId = extractDriveFolderId(configFolderId);
    if (!cleanId) { setConfigError('Pega el enlace completo de la carpeta.'); return; }
    setSavingConfig(true);
    setConfigError('');
    try {
      const saved = await saveDriveConfig({ driveFolderId: cleanId, type: 'PERSONAL_ADMIN' });
      setDriveConfig(saved);
      setShowConfigModal(false);
      handleSync();
    } catch (err: any) {
      setConfigError(err.response?.data?.message || 'No se pudo guardar la configuración. Inténtalo de nuevo.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDeleteEmployee = (emp: StaffRow) => {
    setDeleteError('');
    setConfirmandoEliminar(emp);
  };

  const confirmarEliminarEmployee = async () => {
    const emp = confirmandoEliminar;
    if (!emp) return;
    setConfirmandoEliminar(null);
    try {
      await deleteDriveEmployee(emp.cedula);
      if (selectedEmployee?.cedula === emp.cedula) setSelectedEmployee(null);
      loadStaff();
    } catch (err: any) {
      setDeleteError(err.response?.data?.message || 'No se pudo eliminar. Inténtalo de nuevo.');
    }
  };

  // Los filtros viven en la cabecera de cada columna (useColumnFilters); se filtra primero y luego se ordena.
  const cf = useColumnFilters<StaffRow>(staff, [
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (e) => e.employeeName },
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'valores', vacio: 'Sin puesto', getValues: (e) => e.puesto },
    { key: 'departamento', etiqueta: 'Departamento', tipo: 'valores', vacio: 'Sin departamento', getValues: (e) => e.ficha?.departamento },
    { key: 'ingreso', etiqueta: 'Fecha de ingreso', tipo: 'fecha', soloDia: true, getValue: (e) => diaDe(e.ficha?.fechaIngreso) },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVO', 'INACTIVO'],
      getValues: (e) => ((e.ficha?.activo ?? true) ? { valor: 'ACTIVO', etiqueta: 'Activo' } : { valor: 'INACTIVO', etiqueta: 'Inactivo' }),
    },
    { key: 'cumplimiento', etiqueta: 'Archivos', tipo: 'numero', getValue: (e) => e.documentCount, formato: (n) => String(n) },
  ]);

  // Ordenar por cualquier columna, igual que el listado de tareas del Inicio.
  const { filas: filasOrdenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    {
      nombre: (e) => e.employeeName,
      puesto: (e) => e.puesto,
      departamento: (e) => e.ficha?.departamento,
      ingreso: (e) => e.ficha?.fechaIngreso,
      estado: (e) => ((e.ficha?.activo ?? true) ? 0 : 1),
      cumplimiento: (e) => e.documentCount,
    },
    'nombre',
  );

  const textoBusqueda = busqueda.trim().toLowerCase();
  const filasVisibles = textoBusqueda
    ? filasOrdenadas.filter((e) => `${e.employeeName} ${e.cedula} ${e.puesto || ''}`.toLowerCase().includes(textoBusqueda))
    : filasOrdenadas;
  const limpiarTodo = () => { cf.limpiar(); setBusqueda(''); };

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Personal Administrativo"
        description="Personal de oficina y administrativo, con sus datos y los documentos de su carpeta en Google Drive."
        actions={
          <>
            <button className="btn-secondary" onClick={handleSync} disabled={syncing}>
              <RefreshCw size={16} className={syncing ? 'spin' : undefined} />
              {syncing ? 'Sincronizando...' : 'Sincronizar'}
            </button>
            <RowActionsMenu
              label="Más acciones"
              boton={{ texto: 'Más acciones', title: 'Datos y documentos requeridos, y carpeta de Drive' }}
              actions={[
                { grupo: 'Configuración', label: 'Datos y documentos requeridos', icon: <FileCog size={14} />, onClick: () => setShowDocTypesModal(true) },
                { label: 'Carpeta de Drive', icon: <Settings size={14} />, onClick: openConfigModal },
              ]}
            />
            {canEdit && (
              <button className="auth-btn" onClick={() => { setNuevoOk(''); setShowNuevo(true); }}>
                <UserPlus size={16} /> Nueva persona
              </button>
            )}
          </>
        }
      />
      {ultimaSincronizacion && (
        <p style={{ fontSize: '0.75rem', color: '#718096', textAlign: 'right', margin: '4px 0 0' }}>
          Última sincronización: {formatFechaHoraSync(ultimaSincronizacion)}
        </p>
      )}
      <p style={{ color: '#a0aec0', fontSize: '0.78rem', margin: '4px 0 0' }}>
        Cada persona tiene una carpeta en Drive con su nombre («Apellidos Nombres»). El puesto y la cédula se guardan en su ficha.
      </p>

      {deleteError && (
        <div ref={deleteErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginTop: '16px', fontSize: '0.85rem' }}>{deleteError}</div>
      )}

      {nuevoOk && (
        <div style={{ background: '#f0fff4', border: '1px solid #c6f6d5', color: '#276749', borderRadius: '8px', padding: '10px 14px', marginTop: '16px', fontSize: '0.85rem' }}>{nuevoOk}</div>
      )}

      {syncError && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginTop: '16px', fontSize: '0.85rem' }}>{syncError}</div>
      )}

      {!loading && staff.length > 0 && (
        <>
          <div className="filter-bar" style={{ marginTop: '20px' }}>
            <div className="filter-bar-fields">
              <input
                type="text"
                aria-label="Buscar persona"
                placeholder="Buscar por nombre, cédula o puesto..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                style={{ flex: '1 1 260px', minWidth: '180px', maxWidth: '380px', padding: '9px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.88rem' }}
              />
            </div>
            <div className="filter-bar-actions">
              {!esCelular && (
                <ColumnPickerMenu
                  columns={COLUMNAS_ELEGIBLES}
                  visible={columnPrefs.visible}
                  pinned={columnPrefs.pinned}
                  maxPinned={columnPrefs.maxPinned}
                  fixedLabel="Nombre"
                  onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
                />
              )}
              <FiltrarOrdenarMovil cf={cf} ordenDe={ordenDe} resultados={filasVisibles.length} />
              <ClearFiltersButton onClear={limpiarTodo} disabled={!cf.hayFiltros && !busqueda} />
            </div>
          </div>
          <ChipsFiltros cf={cf} />
        </>
      )}

      <div className="admin-section" style={{ marginTop: '20px' }}>
        {loading ? (
          <div className="loading-state">Cargando...</div>
        ) : staff.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 32px', color: '#a0aec0' }}>
            <div style={{ fontSize: '2.5rem', marginBottom: '8px' }}>📂</div>
            <p>No hay personal administrativo todavía</p>
            <p style={{ fontSize: '0.8rem', marginTop: '8px' }}>
              {canEdit ? 'Crea a la primera persona con "Nuevo", o configura la carpeta (tuerca) y sincroniza para importar' : 'Configura la carpeta (tuerca) y sincroniza para importar'}
            </p>
          </div>
        ) : esCelular ? (
          <div className="lista-tarjetas">
            {filasVisibles.length === 0 && <div className="empty-state">No hay personal que coincida con la búsqueda o los filtros.</div>}
            {filasVisibles.map((emp) => {
              const activo = emp.ficha?.activo ?? true;
              return (
                <article key={emp.cedula} className="lista-tarjeta">
                  <div className="lista-tarjeta-cab">
                    <div className="lista-tarjeta-titulo">
                      <div className="lista-tarjeta-nombre">{emp.employeeName}</div>
                      <div className="lista-tarjeta-sub">{emp.puesto || 'Sin puesto'}</div>
                    </div>
                    <span className="status-badge" style={{ background: activo ? '#c6f6d5' : '#fed7d7', color: activo ? '#276749' : '#c53030' }}>{activo ? 'Activo' : 'Inactivo'}</span>
                  </div>
                  <dl className="lista-tarjeta-datos">
                    <div className="lista-tarjeta-par"><dt>Fecha de ingreso</dt><dd>{fechaDia(emp.ficha?.fechaIngreso) || '—'}</dd></div>
                    <div className="lista-tarjeta-par"><dt>Archivos</dt><dd>{emp.documentCount === 1 ? '1 archivo' : `${emp.documentCount} archivos`}</dd></div>
                  </dl>
                  <div className="lista-tarjeta-acciones">
                    <button type="button" className="auth-btn" onClick={() => setSelectedEmployee(emp)} style={{ padding: '8px 16px' }}>Ver ficha</button>
                    <button type="button" className="btn-secondary" onClick={() => handleDeleteEmployee(emp)} title="Eliminar de la lista" aria-label={`Eliminar a ${emp.employeeName} de la lista`} style={{ color: '#c53030' }}><X size={15} /></button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table
              className="tasks-table resizable-table"
              ref={tablaRef}
              data-fijas={columnPrefs.fijas}
              style={{ minWidth: `${ANCHO_NOMBRE + visibles.reduce((t, k) => t + (ANCHO_COLUMNA[k] ?? 140), 0) + ANCHO_ACCIONES}px` }}
            >
              <thead>
                <tr>
                  <th {...thProps('nombre')} style={{ width: `${ANCHO_NOMBRE}px` }}>Nombre <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  {visibles.map((k) => (
                    <th key={k} {...thProps(k)} style={{ width: `${ANCHO_COLUMNA[k] ?? 140}px` }}>
                      {COLUMNAS_ELEGIBLES.find((c) => c.key === k)!.label}{' '}
                      <ColumnFilter cf={cf} col={k} orden={k === 'estado' ? ordenDe('estado', ['Activos primero', 'Inactivos primero']) : ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acc-fija" style={{ textAlign: 'right', width: `${ANCHO_ACCIONES}px` }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filasVisibles.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay personal que coincida con la búsqueda o los filtros." onLimpiar={limpiarTodo} />
                )}
                {filasVisibles.map((emp) => (
                  <tr key={emp.cedula}>
                    <td style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>
                      <span className="truncate" title={emp.employeeName}>{emp.employeeName}</span>
                    </td>
                    {visibles.map((k) => {
                      switch (k) {
                        case 'puesto': return <td key={k}><span className="truncate" title={emp.puesto || undefined}>{emp.puesto || '—'}</span></td>;
                        case 'departamento': return <td key={k}><span className="truncate" title={emp.ficha?.departamento || undefined}>{emp.ficha?.departamento || '—'}</span></td>;
                        case 'ingreso': return <td key={k}>{fechaDia(emp.ficha?.fechaIngreso)}</td>;
                        case 'estado': return (
                          <td key={k}>
                            <span className="status-badge" style={{
                              background: (emp.ficha?.activo ?? true) ? '#c6f6d5' : '#fed7d7',
                              color: (emp.ficha?.activo ?? true) ? '#276749' : '#c53030',
                            }}>
                              {(emp.ficha?.activo ?? true) ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                        );
                        case 'cumplimiento': return <td key={k}>{emp.documentCount === 1 ? '1 archivo' : `${emp.documentCount} archivos`}</td>;
                        default: return <td key={k} />;
                      }
                    })}
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        <button
                          onClick={() => setSelectedEmployee(emp)}
                          title="Ver detalle"
                          className="btn-secondary"
                          style={{ padding: '6px 8px', display: 'flex', alignItems: 'center' }}
                        >
                          <IdCard size={15} />
                        </button>
                        <button
                          onClick={() => handleDeleteEmployee(emp)}
                          title="Eliminar de la lista"
                          className="btn-secondary"
                          style={{ padding: '6px 8px', display: 'flex', alignItems: 'center', color: '#c53030' }}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showNuevo && (
        <NuevoPersonalAdministrativoModal
          onClose={() => setShowNuevo(false)}
          onCreated={(nombre) => {
            setShowNuevo(false);
            setNuevoOk(`${nombre} se agregó al listado y su carpeta quedó creada en Drive.`);
            loadStaff();
          }}
        />
      )}

      <AdministrativoDetalleModal
        employee={selectedEmployee}
        onClose={() => setSelectedEmployee(null)}
        onFichaSaved={loadStaff}
      />

      {showDocTypesModal && (
        <AdministrativeStaffConfigModal
          initialTab="DOCUMENTOS"
          onClose={() => setShowDocTypesModal(false)}
          onFieldsChanged={() => {}}
        />
      )}

      {/* MODAL CONFIGURACIÓN DE DRIVE - PERSONAL ADMINISTRATIVO */}
      {showConfigModal && (
        <div className="modal-overlay" onClick={() => setShowConfigModal(false)}>
          <div className="modal modal-lg" style={{ maxWidth: '620px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Settings size={17} /> Configurar Carpeta de Drive — Personal Administrativo
              </h3>
              <button className="modal-close" onClick={() => setShowConfigModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '10px', padding: '16px' }}>
                <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#2b6cb0' }}>
                  Esta carpeta es <strong>independiente</strong> de la de Cumplimiento y Custodios: solo se usa para Personal Administrativo.
                  Para que la sincronización funcione, debe tener esta estructura:
                </p>
                <pre style={{
                  margin: 0, padding: '12px', background: '#fff', border: '1px solid #bee3f8', borderRadius: '8px',
                  fontSize: '0.78rem', lineHeight: 1.6, color: '#1a202c', overflowX: 'auto',
                }}>
{`📁 (la carpeta raíz que configures abajo)
 └── 📁 <Apellidos Nombres>   ← 1 carpeta por empleado, con ese formato exacto
        └── (sus documentos: cédula, contrato, etc.)`}
                </pre>
                <p style={{ margin: '10px 0 0', fontSize: '0.8rem', color: '#718096' }}>
                  El nombre de la carpeta es solo <strong>apellidos y nombres</strong>, sin guion, sin cédula y sin puesto (ej. "Torres Vega María José"). La cédula y el puesto se guardan en la ficha de la persona. Las carpetas con el formato anterior se siguen leyendo: la sincronización solo te avisa cuáles conviene renombrar.
                </p>
                <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#718096' }}>
                  Abre la carpeta raíz en Drive y copia el enlace completo desde la barra de direcciones o con "Compartir → Copiar enlace".
                </p>
                <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#c53030', fontWeight: 600 }}>
                  Importante: comparte esa carpeta como Lector con la cuenta de Drive de Gemeseg (Sistemas te indica cuál es).
                </p>
              </div>

              {loadingConfig ? (
                <div className="loading-state">Cargando configuración...</div>
              ) : (
                <>
                  {configError && <div className="form-error">{configError}</div>}

                  <div className="form-group">
                    <label>Enlace de la carpeta raíz de Personal Administrativo en Drive *</label>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={configFolderId}
                        onChange={(e) => { setConfigFolderId(e.target.value); setConfigTestResult(null); }}
                        placeholder="https://drive.google.com/drive/folders/1ABC123..."
                        style={{ flex: 1, minWidth: 0 }}
                      />
                      <OpenFolderButton value={configFolderId} />
                    </div>
                  </div>

                  {configTestResult && (
                    <div style={{
                      padding: '12px', borderRadius: '8px',
                      background: configTestResult.success ? '#f0fff4' : '#fff5f5',
                      border: `1px solid ${configTestResult.success ? '#c6f6d5' : '#fed7d7'}`,
                    }}>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: configTestResult.success ? '#276749' : '#c53030' }}>
                        {configTestResult.success
                          ? `✅ Conexión exitosa: ${configTestResult.folderName} (${configTestResult.folderId})`
                          : `❌ ${configTestResult.message}`}
                      </p>
                    </div>
                  )}

                  {driveConfig?.driveFolderId && (
                    <div style={{ padding: '12px', background: '#f7fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: '#718096' }}>
                        <strong>Configuración actual:</strong> {driveConfig.driveFolderName} ({driveConfig.driveFolderId})
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>

            {!loadingConfig && (
              <div className="modal-actions">
                <button className="btn-secondary" onClick={handleTestConfig} disabled={testingConfig} style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: testingConfig ? 0.6 : 1 }}>
                  {testingConfig ? 'Probando...' : 'Probar Conexión'}
                </button>
                <button className="auth-btn" onClick={handleSaveConfig} disabled={savingConfig} style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: savingConfig ? 0.6 : 1 }}>
                  {savingConfig ? 'Guardando...' : 'Guardar Configuración'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {confirmandoEliminar && (
        <ConfirmDialog
          title="Eliminar empleado"
          message={`¿Estás seguro de eliminar a ${confirmandoEliminar.employeeName}? Se quita de este listado y se borra su registro de personal.`}
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminarEmployee}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}
    </div>
  );
}
