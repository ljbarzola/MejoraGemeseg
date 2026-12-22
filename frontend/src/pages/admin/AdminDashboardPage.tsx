import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getUsers,
  getUserStats,
  getProjectStats,
  createUser,
  updateUser,
  deleteUser,
  getCompanyLocations,
  createCompanyLocation,
} from '../../services/user.service';
import { getProjects } from '../../services/project.service';
import type { AdminUser, UserStats, AdminProjectStats, CompanyLocation } from '../../services/user.service';
import { errorTelefono } from '../../utils/telefono';
import type { Project } from '../../types/project';
import { getUser } from '../../services/auth.service';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import PasswordInput from '../../components/common/PasswordInput';
import FormModal from '../../components/common/FormModal';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useToast } from '../../contexts/ToastContext';
import SoloAdminDialog from '../../components/common/SoloAdminDialog';
import { usePerm } from '../../contexts/PermissionsContext';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';

const NUEVA_UBICACION = '__nueva__';
// Una sola regla de clave en todo el sistema (crear, restablecer y cambiar): 8 caracteres. El login no la exige.
const LARGO_MIN_CLAVE = 8;

// Columnas de la tabla de usuarios. El nombre siempre se ve; el resto cada persona lo elige («Columnas») y lo acomoda
// a su gusto. Por defecto salen las que más se consultan; Ubicación y Proyectos quedan disponibles pero ocultas.
const COLUMNAS_USUARIO = [
  { key: 'email', label: 'Correo' },
  { key: 'role', label: 'Rol' },
  { key: 'position', label: 'Cargo' },
  { key: 'phone', label: 'Teléfono' },
  { key: 'location', label: 'Ubicación' },
  { key: 'isActive', label: 'Estado' },
  { key: 'proyectos', label: 'Proyectos' },
];
const COLUMNAS_USUARIO_DEFECTO = ['email', 'role', 'position', 'isActive'];
const ANCHO_USUARIO: Record<string, number> = { email: 300, role: 150, position: 150, phone: 130, location: 140, isActive: 120, proyectos: 100 };
const MENSAJE_REVISA = 'Revisa los campos marcados en rojo.';

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Administrador',
  MANAGER: 'Gerente',
  EMPLOYEE: 'Empleado',
};

const ROLE_COLORS: Record<string, string> = {
  ADMIN: '#ef4444',
  MANAGER: '#f59e0b',
  EMPLOYEE: '#3b82f6',
};

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: '#22c55e',
  ON_HOLD: '#f59e0b',
  COMPLETED: '#3b82f6',
  CANCELLED: '#ef4444',
};

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Activo',
  ON_HOLD: 'En pausa',
  COMPLETED: 'Completado',
  CANCELLED: 'Cancelado',
  TODO: 'Por hacer',
  IN_PROGRESS: 'En progreso',
  IN_REVIEW: 'En revisión',
  DONE: 'Completado',
};

export default function AdminDashboardPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [tab, setTab] = useState<'users' | 'projects'>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [userStats, setUserStats] = useState<UserStats | null>(null);
  const [projectStats, setProjectStats] = useState<AdminProjectStats | null>(null);
  const [allProjects, setAllProjects] = useState<Project[]>([]);
  const [locations, setLocations] = useState<CompanyLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    role: 'EMPLOYEE' as string,
    documentNumber: '',
    position: '',
    phone: '',
    locationId: null as number | null,
  });
  const [formError, setFormError] = useState('');
  // Un mensaje por campo (en español, pegado al campo que falla) en vez de la burbuja del navegador.
  const [camposError, setCamposError] = useState<Partial<Record<'fullName' | 'email' | 'password' | 'phone', string>>>({});
  const formErrorRef = useRef<HTMLDivElement>(null);
  // El formulario es un modal con scroll: si el aviso sale arriba y la persona ya bajó, que lo vea.
  useEffect(() => {
    if (formError) formErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [formError]);
  // El aviso «Revisa los campos» se va solo cuando ya no queda ningún campo marcado en rojo.
  useEffect(() => {
    if (formError === MENSAJE_REVISA && Object.values(camposError).every((v) => !v)) setFormError('');
  }, [camposError, formError]);
  // Cualquier cambio en el formulario (también si el aviso vino del servidor, p. ej. «ese correo ya existe») quita el aviso rojo
  // de arriba: la persona ya está corrigiendo, y un aviso viejo se leería como que sigue mal.
  const formDataRef = useRef<string | null>(null);
  useEffect(() => {
    const firma = JSON.stringify(formData);
    if (formDataRef.current !== null && formDataRef.current !== firma) setFormError('');
    formDataRef.current = firma;
  }, [formData]);
  const [formLoading, setFormLoading] = useState(false);
  const [confirmandoDesactivar, setConfirmandoDesactivar] = useState<{ id: number; name: string } | null>(null);
  const [showAddLocation, setShowAddLocation] = useState(false);
  const [newLocationName, setNewLocationName] = useState('');
  const [addLocationLoading, setAddLocationLoading] = useState(false);
  const columnPrefs = useColumnPreferences('admin-usuarios', COLUMNAS_USUARIO_DEFECTO);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS_USUARIO.some((c) => c.key === k));
  const tablaRef = useResizableColumns('admin-users', ['fullName', ...columnasVisibles, 'acciones']);

  const currentUser = getUser();
  // El Gerente entra en SOLO LECTURA: ve la lista de usuarios y sus cifras, sin
  // crear/editar/borrar (el backend lo impone igual con @Roles(ADMIN)) y sin el
  // panel de proyectos, cuyos datos son solo de administradores.
  // Quién puede cambiar usuarios lo decide la casilla «Escribir» de Administración (no el rol), desde
  // 2026-11-26. El panel de proyectos sigue siendo solo del rol administrador.
  const { canWrite } = usePerm();
  const esAdmin = currentUser?.role === 'ADMIN';
  const soloLectura = !canWrite('ADMIN');
  // Si el Gerente intenta cambiar algo, se le explica por qué no puede y a
  // quién acudir (en vez de esconderle los botones).
  const [avisoSoloAdmin, setAvisoSoloAdmin] = useState('');
  const soloAdmin = (accion: string, fn: () => void) =>
    !soloLectura ? fn : () => setAvisoSoloAdmin(accion);

  useEffect(() => {
    // El acceso a esta pantalla ya lo controla SectionRoute («ADMIN»).
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [usersData, statsData, projStats, projectsData, locationsData] = await Promise.all([
        getUsers(),
        getUserStats(),
        esAdmin ? getProjectStats() : Promise.resolve(null),
        esAdmin ? getProjects() : Promise.resolve(null),
        getCompanyLocations().catch(() => []),
      ]);
      setUsers(usersData);
      setUserStats(statsData);
      if (projStats) setProjectStats(projStats);
      if (projectsData) setAllProjects(projectsData.data);
      setLocations(locationsData);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  };

  // Los filtros viven en la cabecera de cada columna; aquí solo falta el buscador general (nombre o correo).
  const cf = useColumnFilters<AdminUser>(users, [
    { key: 'fullName', etiqueta: 'Nombre', tipo: 'texto', getValue: (u) => u.fullName },
    { key: 'email', etiqueta: 'Correo', tipo: 'texto', getValue: (u) => u.email },
    { key: 'role', etiqueta: 'Rol', tipo: 'valores', orden: Object.keys(ROLE_LABELS), getValues: (u) => ({ valor: u.role, etiqueta: ROLE_LABELS[u.role] || u.role }) },
    { key: 'position', etiqueta: 'Cargo', tipo: 'valores', vacio: 'Sin cargo', getValues: (u) => u.position },
    { key: 'phone', etiqueta: 'Teléfono', tipo: 'texto', getValue: (u) => u.phone },
    {
      key: 'location', etiqueta: 'Ubicación', tipo: 'valores', vacio: 'Sin ubicación',
      getValues: (u) => (u.location ? { valor: String(u.location.id), etiqueta: u.location.nombre } : null),
    },
    { key: 'isActive', etiqueta: 'Estado', tipo: 'valores', orden: ['1', '0'], getValues: (u) => ({ valor: u.isActive ? '1' : '0', etiqueta: u.isActive ? 'Activo' : 'Inactivo' }) },
    { key: 'proyectos', etiqueta: 'Proyectos', tipo: 'numero', getValue: (u) => u._count.createdProjects + u._count.projectMemberships, formato: (n) => String(n) },
  ]);
  const filteredUsers = cf.filas.filter((u) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
  });

  const hayFiltrosUsuarios = !!search || cf.hayFiltros;
  const limpiarFiltrosUsuarios = () => {
    setSearch('');
    cf.limpiar();
  };

  const { filas: filasUsuarios, thProps, ordenDe } = useSortableTable(
    filteredUsers,
    {
      fullName: (u) => u.fullName,
      email: (u) => u.email,
      role: (u) => ROLE_LABELS[u.role] || u.role,
      position: (u) => u.position,
      phone: (u) => u.phone,
      location: (u) => u.location?.nombre,
      isActive: (u) => (u.isActive ? 1 : 0),
      proyectos: (u) => u._count.createdProjects + u._count.projectMemberships,
    },
    'fullName',
  );

  const celdaUsuario = (k: string, u: AdminUser) => {
    switch (k) {
      case 'email': return <span className="truncate" title={u.email}>{u.email}</span>;
      case 'role':
        return <span className="kanban-priority" style={{ backgroundColor: ROLE_COLORS[u.role] }}>{ROLE_LABELS[u.role]}</span>;
      case 'position': return u.position || '—';
      case 'phone': return u.phone || '—';
      case 'location': return u.location?.nombre || '—';
      case 'isActive':
        return (
          <span className="status-badge" style={{ backgroundColor: u.isActive ? '#dcfce7' : '#fee2e2', color: u.isActive ? '#16a34a' : '#dc2626' }}>
            {u.isActive ? 'Activo' : 'Inactivo'}
          </span>
        );
      case 'proyectos': return u._count.createdProjects + u._count.projectMemberships;
      default: return null;
    }
  };

  const openCreateForm = () => {
    setEditingUser(null);
    setFormData({
      fullName: '',
      email: '',
      password: '',
      role: 'EMPLOYEE',
      documentNumber: '',
      position: '',
      phone: '',
      locationId: null,
    });
    setFormError('');
    setCamposError({});
    setShowAddLocation(false);
    setNewLocationName('');
    setShowForm(true);
  };

  const openEditForm = (user: AdminUser) => {
    setEditingUser(user);
    setFormData({
      fullName: user.fullName,
      email: user.email,
      password: '',
      role: user.role,
      documentNumber: user.documentNumber || '',
      position: user.position || '',
      phone: user.phone || '',
      locationId: user.location?.id ?? null,
    });
    setFormError('');
    setCamposError({});
    setShowAddLocation(false);
    setNewLocationName('');
    setShowForm(true);
  };

  const handleLocationSelectChange = (value: string) => {
    if (value === NUEVA_UBICACION) {
      setShowAddLocation(true);
      return;
    }
    setFormData((prev) => ({ ...prev, locationId: value ? Number(value) : null }));
  };

  const handleAddLocation = async () => {
    const nombre = newLocationName.trim();
    if (!nombre) return;
    setAddLocationLoading(true);
    setFormError('');
    try {
      const created = await createCompanyLocation(nombre);
      setLocations((prev) => [...prev, created].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
      setFormData((prev) => ({ ...prev, locationId: created.id }));
      setShowAddLocation(false);
      setNewLocationName('');
    } catch (err: any) {
      const msg = err.response?.data?.message || 'No se pudo crear la ubicación';
      setFormError(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setAddLocationLoading(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setFormError('');
    // Se revisa todo antes de enviar y se marca cada campo que falla, con la regla escrita (nada de «datos no válidos»).
    const errores: typeof camposError = {};
    if (!formData.fullName.trim()) errores.fullName = 'Escribe el nombre completo.';
    if (!formData.email.trim()) errores.email = 'Escribe el correo.';
    else if (!/^\S+@\S+\.\S+$/.test(formData.email.trim())) errores.email = 'Escribe un correo válido, por ejemplo nombre@empresa.com.';
    if (!editingUser && !formData.password) errores.password = 'Escribe una contraseña de al menos 8 caracteres.';
    else if (formData.password && formData.password.length < LARGO_MIN_CLAVE) errores.password = `La contraseña debe tener al menos ${LARGO_MIN_CLAVE} caracteres (tiene ${formData.password.length}).`;
    const errTel = errorTelefono(formData.phone);
    if (errTel) errores.phone = errTel;
    setCamposError(errores);
    if (Object.keys(errores).length > 0) {
      setFormError(MENSAJE_REVISA);
      return;
    }
    setFormLoading(true);
    try {
      if (editingUser) {
        const data: any = {
          fullName: formData.fullName,
          email: formData.email,
          role: formData.role,
          documentNumber: formData.documentNumber || null,
          position: formData.position || null,
          phone: formData.phone.trim() || null,
          locationId: formData.locationId,
        };
        if (formData.password) data.password = formData.password;
        await updateUser(editingUser.id, data);
      } else {
        await createUser({
          fullName: formData.fullName,
          email: formData.email,
          password: formData.password,
          role: formData.role,
          documentNumber: formData.documentNumber || undefined,
          position: formData.position || undefined,
          phone: formData.phone.trim() || undefined,
        });
      }
      setShowForm(false);
      showToast(editingUser ? `Cambios guardados: ${formData.fullName.trim()}.` : `Usuario creado: ${formData.fullName.trim()}. Ya puede entrar con su correo y su contraseña.`, 'success');
      loadData();
    } catch (err: any) {
      console.error(err);
      const crudo = err.response?.data?.message;
      const msg: string = (Array.isArray(crudo) ? crudo.join('. ') : crudo) || 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.';
      // Si el servidor dice qué campo falla, se marca también ese campo.
      const marca: typeof camposError = {};
      if (/correo|email/i.test(msg)) marca.email = msg;
      else if (/contrase/i.test(msg)) marca.password = msg;
      else if (/tel[eé]fono/i.test(msg)) marca.phone = msg;
      else if (/nombre/i.test(msg)) marca.fullName = msg;
      setCamposError(marca);
      setFormError(msg);
    } finally {
      setFormLoading(false);
    }
  };

  const handleDelete = (userId: number, userName: string) => {
    setConfirmandoDesactivar({ id: userId, name: userName });
  };

  const confirmarDesactivar = async () => {
    if (!confirmandoDesactivar) return;
    const { id: userId } = confirmandoDesactivar;
    setConfirmandoDesactivar(null);
    try {
      await deleteUser(userId);
      loadData();
    } catch {
      // silent
    }
  };

  const handleToggleActive = async (user: AdminUser) => {
    try {
      await updateUser(user.id, { isActive: !user.isActive });
      loadData();
    } catch {
      // silent
    }
  };


  return (
    <div className="page-container">
      <div className="page-header-row">
        <div>
          <p className="page-eyebrow">Panel de administración</p>
          <h1>Administración del sistema</h1>
        </div>
      </div>

      {soloLectura && (
        <div className="auth-info-banner" style={{ marginBottom: 16 }}>
          Estás viendo esta pantalla en modo solo lectura. Para crear o cambiar usuarios, contacta
          a un administrador de tu empresa.
        </div>
      )}

      {userStats && (!esAdmin || projectStats) && (
        <div className="admin-stats-grid">
          <div className="admin-stat-card">
            <span className="admin-stat-number">{userStats.active}</span>
            <span className="admin-stat-label">Usuarios activos</span>
          </div>
          <div className="admin-stat-card">
            <span className="admin-stat-number">{userStats.inactive}</span>
            <span className="admin-stat-label">Usuarios inactivos</span>
          </div>
          {projectStats && (<>
          <div className="admin-stat-card">
            <span className="admin-stat-number">{projectStats.totalProjects}</span>
            <span className="admin-stat-label">Proyectos totales</span>
          </div>
          <div className="admin-stat-card">
            <span className="admin-stat-number">{projectStats.tasks.completionRate}%</span>
            <span className="admin-stat-label">Tareas completadas</span>
          </div>
          </>)}
        </div>
      )}

      <div className="admin-tabs">
        <button
          className={`admin-tab ${tab === 'users' ? 'active' : ''}`}
          onClick={() => setTab('users')}
        >
          {soloLectura ? 'Usuarios' : 'Gestionar usuarios'}
        </button>
        {esAdmin && (
          <button
            className={`admin-tab ${tab === 'projects' ? 'active' : ''}`}
            onClick={() => setTab('projects')}
          >
            Panel de proyectos
          </button>
        )}
      </div>

      {tab === 'users' && (
        <div className="admin-section">
          <div className="filter-bar filter-bar--apilable">
            <div className="filter-bar-fields">
              <input
                type="text"
                placeholder="Buscar por nombre o email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="admin-search"
              />
            </div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu
                columns={COLUMNAS_USUARIO}
                visible={columnPrefs.visible}
                pinned={columnPrefs.pinned}
                maxPinned={columnPrefs.maxPinned}
                fixedLabel="Nombre"
                onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
              />
              <ClearFiltersButton onClear={limpiarFiltrosUsuarios} disabled={!hayFiltrosUsuarios} />
              <button
                className="auth-btn"
                onClick={soloAdmin('cree el usuario nuevo', openCreateForm)}
              >
                + Nuevo usuario
              </button>
            </div>
          </div>

          <ChipsFiltros cf={cf} />

          {loading ? (
            <div className="loading-state">Cargando...</div>
          ) : (
            <>
            <div className="tasks-table-wrapper solo-escritorio">
              <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                <thead>
                  <tr>
                    <th {...thProps('fullName')} style={{ width: 230 }}>Nombre <ColumnFilter cf={cf} col="fullName" orden={ordenDe('fullName')} /></th>
                    {columnasVisibles.map((k) => (
                      <th key={k} {...thProps(k)} style={{ width: ANCHO_USUARIO[k] }}>
                        {COLUMNAS_USUARIO.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} />
                      </th>
                    ))}
                    <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filasUsuarios.length === 0 && (
                    <FilaSinResultados
                      columnas={columnasVisibles.length + 2}
                      mensaje="No se encontraron usuarios"
                      onLimpiar={hayFiltrosUsuarios ? limpiarFiltrosUsuarios : undefined}
                    />
                  )}
                  {filasUsuarios.map((u) => (
                    <tr key={u.id} className="tasks-table-row">
                      <td className="tasks-table-title"><span className="truncate" title={u.fullName}>{u.fullName}</span></td>
                      {columnasVisibles.map((k) => <td key={k}>{celdaUsuario(k, u)}</td>)}
                      <td className="col-acciones">
                        <RowActionsMenu
                          actions={[
                            { label: 'Editar', onClick: soloAdmin('edite este usuario', () => openEditForm(u)) },
                            {
                              label: u.isActive ? 'Desactivar' : 'Activar',
                              onClick: soloAdmin(u.isActive ? 'desactive este usuario' : 'active este usuario', () => handleToggleActive(u)),
                            },
                            ...(u.role !== 'ADMIN'
                              ? [{ label: 'Eliminar', danger: true, onClick: soloAdmin('elimine este usuario', () => handleDelete(u.id, u.fullName)) }]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Celular: cada persona es una tarjeta (la tabla de 9 columnas no cabe en 390 px). */}
            <div className="tarjetas-movil solo-movil">
              {filasUsuarios.length === 0 && <div className="tarjeta-movil-vacia">No se encontraron usuarios</div>}
              {filasUsuarios.map((u) => (
                <div key={u.id} className="tarjeta-movil">
                  <div className="tarjeta-movil-cab">
                    <div className="tarjeta-movil-titulo">{u.fullName}</div>
                    <RowActionsMenu
                      actions={[
                        { label: 'Editar', onClick: soloAdmin('edite este usuario', () => openEditForm(u)) },
                        {
                          label: u.isActive ? 'Desactivar' : 'Activar',
                          onClick: soloAdmin(u.isActive ? 'desactive este usuario' : 'active este usuario', () => handleToggleActive(u)),
                        },
                        ...(u.role !== 'ADMIN'
                          ? [{ label: 'Eliminar', danger: true, onClick: soloAdmin('elimine este usuario', () => handleDelete(u.id, u.fullName)) }]
                          : []),
                      ]}
                    />
                  </div>
                  <div className="tarjeta-movil-sub">{u.email}</div>
                  <div className="tarjeta-movil-fichas">
                    <span className="kanban-priority" style={{ backgroundColor: ROLE_COLORS[u.role] }}>{ROLE_LABELS[u.role]}</span>
                    <span className="status-badge" style={{ backgroundColor: u.isActive ? '#dcfce7' : '#fee2e2', color: u.isActive ? '#16a34a' : '#dc2626' }}>
                      {u.isActive ? 'Activo' : 'Inactivo'}
                    </span>
                  </div>
                  <dl className="tarjeta-movil-datos">
                    {u.position && <><dt>Cargo</dt><dd>{u.position}</dd></>}
                    {u.phone && <><dt>Teléfono</dt><dd>{u.phone}</dd></>}
                    {u.location?.nombre && <><dt>Ubicación</dt><dd>{u.location.nombre}</dd></>}
                    <dt>Proyectos</dt><dd>{u._count.createdProjects + u._count.projectMemberships}</dd>
                  </dl>
                </div>
              ))}
            </div>
            </>
          )}
        </div>
      )}

      {esAdmin && tab === 'projects' && projectStats && (
        <div className="admin-section">
          <div className="admin-project-health">
            <h3>Salud global de proyectos</h3>
            <div className="admin-health-grid">
              {projectStats.byStatus.map((s) => (
                <div key={s.status} className="admin-health-card">
                  <div
                    className="admin-health-indicator"
                    style={{ backgroundColor: STATUS_COLORS[s.status] }}
                  />
                  <div>
                    <span className="admin-health-count">{s.count}</span>
                    <span className="admin-health-label">{STATUS_LABELS[s.status] || s.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="admin-project-health" style={{ marginTop: '24px' }}>
            <h3>Resumen de tareas</h3>
            <div className="admin-health-grid">
              {projectStats.tasks.byStatus.map((s) => (
                <div key={s.status} className="admin-health-card">
                  <div
                    className="admin-health-indicator"
                    style={{ backgroundColor: STATUS_COLORS[s.status] || '#6b7280' }}
                  />
                  <div>
                    <span className="admin-health-count">{s.count}</span>
                    <span className="admin-health-label">{STATUS_LABELS[s.status] || s.status}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="admin-completion-bar">
              <div className="admin-completion-track">
                <div
                  className="admin-completion-fill"
                  style={{ width: `${projectStats.tasks.completionRate}%` }}
                />
              </div>
              <span className="admin-completion-text">
                {projectStats.tasks.completionRate}% completado ({projectStats.tasks.completed}/{projectStats.tasks.total})
              </span>
            </div>
          </div>

          <div style={{ marginTop: '24px' }}>
            <button className="auth-btn" onClick={() => navigate('/projects')}>
              Ver todos los proyectos
            </button>
          </div>

          <div className="admin-project-health" style={{ marginTop: '24px' }}>
            <h3>Listado de proyectos</h3>
            <div className="tasks-table-wrapper">
              <table className="tasks-table">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Estado</th>
                    <th>Creado por</th>
                    <th>Tareas</th>
                    <th>Miembros</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {allProjects.map((p) => (
                    <tr key={p.id} className="tasks-table-row">
                      <td className="tasks-table-title">{p.name}</td>
                      <td>
                        <span
                          className="status-badge"
                          style={{
                            backgroundColor: STATUS_COLORS[p.status] + '20',
                            color: STATUS_COLORS[p.status],
                          }}
                        >
                          {STATUS_LABELS[p.status]}
                        </span>
                      </td>
                      <td>{p.createdBy.fullName}</td>
                      <td>{p._count.tasks}</td>
                      <td>{p._count.members}</td>
                      <td>
                        <button
                          className="btn-secondary"
                          style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                          onClick={() => navigate(`/projects/${p.id}`)}
                        >
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <FormModal
          title={editingUser ? 'Editar usuario' : 'Nuevo usuario'}
          onClose={() => setShowForm(false)}
          onSubmit={() => handleSubmit()}
          submitLabel={editingUser ? 'Guardar cambios' : 'Crear usuario'}
          saving={formLoading}
          error={formError}
        >
          <div className="form-group">
            <label>Nombre completo *</label>
            <input
              type="text"
              value={formData.fullName}
              className={camposError.fullName ? 'input-error' : ''}
              onChange={(e) => { setFormData({ ...formData, fullName: e.target.value }); setCamposError((c) => ({ ...c, fullName: undefined })); }}
            />
            {camposError.fullName && <span className="field-error">{camposError.fullName}</span>}
          </div>
          <div className="form-group">
            <label>Correo *</label>
            <input
              type="email"
              value={formData.email}
              className={camposError.email ? 'input-error' : ''}
              onChange={(e) => { setFormData({ ...formData, email: e.target.value }); setCamposError((c) => ({ ...c, email: undefined })); }}
            />
            {camposError.email && <span className="field-error">{camposError.email}</span>}
          </div>
          {!editingUser ? (
            <div className="form-group">
              <label>Contraseña *</label>
              <PasswordInput
                value={formData.password}
                autoComplete="new-password"
                className={camposError.password ? 'input-error' : ''}
                onChange={(e) => { setFormData({ ...formData, password: e.target.value }); setCamposError((c) => ({ ...c, password: undefined })); }}
                placeholder={`Mínimo ${LARGO_MIN_CLAVE} caracteres`}
              />
              {camposError.password
                ? <span className="field-error">{camposError.password}</span>
                : <small style={{ color: 'var(--text-muted, #6b7280)' }}>Mínimo {LARGO_MIN_CLAVE} caracteres.</small>}
            </div>
          ) : (
            <div className="form-group">
              <label>Nueva contraseña</label>
              <PasswordInput
                value={formData.password}
                autoComplete="new-password"
                className={camposError.password ? 'input-error' : ''}
                onChange={(e) => { setFormData({ ...formData, password: e.target.value }); setCamposError((c) => ({ ...c, password: undefined })); }}
                placeholder="Déjala vacía para no cambiarla"
              />
              {camposError.password
                ? <span className="field-error">{camposError.password}</span>
                : <small style={{ color: 'var(--text-muted, #6b7280)' }}>
                    Mínimo {LARGO_MIN_CLAVE} caracteres. Si la cambias, se cierran las sesiones abiertas de esta persona.
                  </small>}
            </div>
          )}
          <div className="form-row">
            <div className="form-group">
              <label>Rol *</label>
              <select
                className="select-propio"
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
              >
                <option value="ADMIN">Administrador</option>
                <option value="MANAGER">Gerente</option>
                <option value="EMPLOYEE">Empleado</option>
              </select>
            </div>
            <div className="form-group">
              <label>Cargo</label>
              <input
                type="text"
                value={formData.position}
                onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                placeholder="Ej: Analista"
              />
            </div>
          </div>
          <div className="form-group">
            <label>Teléfono</label>
            <input
              type="tel"
              value={formData.phone}
              maxLength={25}
              className={camposError.phone ? 'input-error' : ''}
              onChange={(e) => { setFormData({ ...formData, phone: e.target.value }); setCamposError((c) => ({ ...c, phone: undefined })); }}
              placeholder="Ej: +593 99 897 4909"
            />
            {camposError.phone && <span className="field-error">{camposError.phone}</span>}
          </div>
          <div className="form-group">
            <label>Documento de identidad</label>
            <input
              type="text"
              value={formData.documentNumber}
              onChange={(e) => setFormData({ ...formData, documentNumber: e.target.value })}
            />
          </div>
          {editingUser && (
            <div className="form-group">
              <label>Ubicación</label>
              <select
                className="select-propio"
                value={showAddLocation ? NUEVA_UBICACION : (formData.locationId ?? '')}
                onChange={(e) => handleLocationSelectChange(e.target.value)}
              >
                <option value="">Sin ubicación</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.nombre}</option>
                ))}
                <option value={NUEVA_UBICACION}>+ Agregar nueva ubicación...</option>
              </select>
              {showAddLocation && (
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                  <input
                    type="text"
                    value={newLocationName}
                    onChange={(e) => setNewLocationName(e.target.value)}
                    placeholder="Nombre de la ubicación"
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleAddLocation}
                    disabled={addLocationLoading || !newLocationName.trim()}
                  >
                    {addLocationLoading ? 'Guardando...' : 'Agregar'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => { setShowAddLocation(false); setNewLocationName(''); }}
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          )}
        </FormModal>
      )}

      {avisoSoloAdmin && (
        <SoloAdminDialog accion={avisoSoloAdmin} onClose={() => setAvisoSoloAdmin('')} />
      )}

      {confirmandoDesactivar && (
        <ConfirmDialog
          title="Desactivar usuario"
          message={`¿Desactivar usuario "${confirmandoDesactivar.name}"?`}
          confirmLabel="Desactivar"
          danger
          onConfirm={confirmarDesactivar}
          onCancel={() => setConfirmandoDesactivar(null)}
        />
      )}
    </div>
  );
}
