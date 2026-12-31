import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import ModulosFijosModal from '../../components/admin/ModulosFijosModal';
import { getCompanySections, getUsersWithPermissions, setUserPermissions, type SectionConfig, type UserWithPermissions, type UserPerm } from '../../services/permissions.service';
import { getUser } from '../../services/auth.service';
import SoloAdminDialog from '../../components/common/SoloAdminDialog';
import { usePerm } from '../../contexts/PermissionsContext';

// Secciones que no se pueden negar a un usuario: son la pantalla de inicio y
// los canales abiertos a cualquier empleado. Espejo de
// SECCIONES_SIEMPRE_VISIBLES en el backend (permissions.service.ts).
// Quitarle el Inicio a alguien lo dejaba sin ningún lugar a donde entrar.
// Fijas por producto, iguales para todas las empresas. Las que cada empresa
// marque además vienen del servidor en SectionConfig.fixedForAll.
const SECCIONES_SIEMPRE_VISIBLES = ['DASHBOARD', 'PROJECTS'];

const SECTION_ICONS: Record<string, string> = {
  DASHBOARD: '📊', PROJECTS: '📁', ADMIN: '👥',
  CACAO: '🫘', COMPANY_SETTINGS: '🎨', COMPANIES: '🏢', CONTABILIDAD: '🧾', RRHH: '👤',
  VENTAS: '💼', SISTEMAS: '🖥️', GERENCIA: '📈', CENTRAL: '🚨',
};

export default function CompanyAdminPermissions() {
  const navigate = useNavigate();
  const user = getUser();
  // El Gerente ve los permisos de su empresa en SOLO LECTURA: sin marcar, sin
  // guardar y sin tocar los módulos fijos (el backend exige ADMIN para escribir).
  // Desde 2026-11-26 lo decide la casilla «Escribir» de Administración (el administrador de empresa siempre la tiene).
  const { canWrite } = usePerm();
  const sinEscritura = !canWrite('ADMIN');
  const [avisoSoloAdmin, setAvisoSoloAdmin] = useState('');
  // Si el Gerente intenta cambiar algo, se le explica por qué no puede.
  const bloquear = (e: React.SyntheticEvent) => {
    e.preventDefault();
    setAvisoSoloAdmin('cambie los permisos de este usuario');
  };
  const [selectedCompanyId, setSelectedCompanyId] = useState<number | null>(null);
  const [sections, setSections] = useState<SectionConfig[]>([]);
  const [users, setUsers] = useState<UserWithPermissions[]>([]);
  const [selectedUser, setSelectedUser] = useState<UserWithPermissions | null>(null);
  // Quien no es administrador no cambia los permisos de un administrador ni los suyos (si no, podría darse
  // más poder del que le corresponde); el servidor lo impone igual.
  const personaProtegida =
    !!selectedUser && user?.role !== 'ADMIN' && (selectedUser.role === 'ADMIN' || selectedUser.id === user?.id);
  const soloLectura = sinEscritura || personaProtegida;
  const [showModulosFijos, setShowModulosFijos] = useState(false);
  const [userPerms, setUserPerms] = useState<Record<string, { canView: boolean; canWrite: boolean }>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    // El acceso a esta pantalla lo controla SectionRoute («ADMIN»).
    if (!user) {
      navigate('/dashboard');
      return;
    }
    // La empresa es la del propio usuario (`companyId` de su sesión). Antes se
    // adivinaba por el dominio del correo (admin@gmail.com → «gmail»), así que
    // una empresa cuyo administrador no usa un correo con el nombre de su slug
    // veía «Usuarios (0)» y ni siquiera se listaba a sí mismo.
    if (user.companyId) {
      setSelectedCompanyId(user.companyId);
      setLoading(false);
      return;
    }
    // Super administrador (sin empresa): esta pantalla es de la empresa, no suya.
    navigate('/dashboard');
  }, []);

  useEffect(() => {
    if (!selectedCompanyId) return;
    setLoading(true);
    setSelectedUser(null);
    setUserPerms({});
    setSuccess('');
    Promise.all([
      getCompanySections(selectedCompanyId),
      getUsersWithPermissions(selectedCompanyId),
    ]).then(([s, u]) => {
      setSections(s);
      setUsers(u);
    }).finally(() => setLoading(false));
  }, [selectedCompanyId]);

  const enabledSections = sections.filter(s => s.enabled);

  // Lo que la persona PUEDE hacer hoy en una sección. Sin fila guardada no es «nada»: en la mayoría
  // de secciones entra y escribe (el servidor es permisivo por omisión) y solo en las cerradas por
  // defecto no entra. Antes la pantalla mostraba todo desmarcado sin fila, y al pulsar Guardar eso
  // se escribía como «negado» aunque la persona sí tuviera acceso.
  const permisoEfectivo = (u: UserWithPermissions, s: SectionConfig) => {
    if (SECCIONES_SIEMPRE_VISIBLES.includes(s.key) || s.fixedForAll) {
      return { canView: true, canWrite: true };
    }
    const fila = u.permissions.find(p => p.section === s.key);
    if (fila) return { canView: fila.canView, canWrite: fila.canWrite };
    const abierta = !s.cerradaPorDefecto;
    return { canView: abierta, canWrite: abierta && !s.soloVerPorDefecto };
  };

  const selectUser = (u: UserWithPermissions) => {
    setSelectedUser(u);
    const permMap: Record<string, { canView: boolean; canWrite: boolean }> = {};
    for (const s of enabledSections) {
      permMap[s.key] = permisoEfectivo(u, s);
    }
    setUserPerms(permMap);
    setSuccess('');
  };

  const togglePerm = (section: string, field: 'canView' | 'canWrite') => {
    setUserPerms(prev => {
      const current = prev[section] || { canView: false, canWrite: false };
      if (field === 'canView') {
        const newView = !current.canView;
        return { ...prev, [section]: { canView: newView, canWrite: newView ? current.canWrite : false } };
      }
      return { ...prev, [section]: { ...current, canWrite: !current.canWrite } };
    });
    setSuccess('');
  };

  const toggleAll = (field: 'canView' | 'canWrite') => {
    setUserPerms(prev => {
      const allHave = enabledSections.every(s => prev[s.key]?.[field]);
      const updated: typeof prev = {};
      for (const s of enabledSections) {
        const cur = prev[s.key] || { canView: false, canWrite: false };
        if (field === 'canView') {
          updated[s.key] = { canView: !allHave, canWrite: !allHave ? false : cur.canWrite };
        } else {
          updated[s.key] = { ...cur, canWrite: !allHave };
        }
      }
      return updated;
    });
    setSuccess('');
  };

  const handleSave = async () => {
    if (!selectedUser) return;
    setSaving(true);
    try {
      const perms: UserPerm[] = Object.entries(userPerms).map(([section, p]) => ({
        section,
        canView: p.canView,
        canWrite: p.canWrite,
      }));
      await setUserPermissions(selectedUser.id, perms);
      const updated = await getUsersWithPermissions(selectedCompanyId!);
      setUsers(updated);
      const updatedUser = updated.find(u => u.id === selectedUser.id);
      if (updatedUser) setSelectedUser(updatedUser);
      setSuccess('Permisos guardados correctamente');
    } catch { /* */ } finally { setSaving(false); }
  };

  if (loading) return <div className="loading-state">Cargando...</div>;

  const filteredUsers = users.filter(u =>
    u.fullName.toLowerCase().includes(search.toLowerCase()) ||
    u.email.toLowerCase().includes(search.toLowerCase())
  );

  const allView = enabledSections.every(s => userPerms[s.key]?.canView);
  const allWrite = enabledSections.every(s => userPerms[s.key]?.canWrite);

  return (
    <div className="page-container">
      <div className="page-header-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div>
            <p className="page-eyebrow">ADMINISTRACIÓN</p>
            <h1>Permisos de Usuarios</h1>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn-icon-toolbar"
            onClick={soloLectura
              ? (e) => { e.preventDefault(); setAvisoSoloAdmin('cambie los módulos visibles para todos'); }
              : () => setShowModulosFijos(true)}
            disabled={!selectedCompanyId}
            title="Módulos visibles para todos"
            aria-label="Módulos visibles para todos"
          >
            <Settings2 size={18} />
          </button>
        </div>
      </div>

      {soloLectura && (
        <div className="auth-info-banner" style={{ marginBottom: 16 }}>
          Estás viendo los permisos en modo solo lectura. Para cambiarlos, contacta a un
          administrador de tu empresa.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: '20px', alignItems: 'start' }}>
        {/* Left: User list */}
        <div>
          <div className="admin-section" style={{ padding: '0', overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#1a202c', marginBottom: '10px' }}>
                Usuarios ({filteredUsers.length})
              </div>
              <input
                type="text"
                placeholder="Buscar usuario..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="admin-search"
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ maxHeight: 'calc(100vh - 280px)', overflowY: 'auto' }}>
              {filteredUsers.map((u) => {
                const permsCount = enabledSections.filter(s => permisoEfectivo(u, s).canView).length;
                const isSelected = selectedUser?.id === u.id;
                return (
                  <div
                    key={u.id}
                    onClick={() => selectUser(u)}
                    style={{
                      padding: '14px 20px',
                      borderBottom: '1px solid #f0f0f0',
                      cursor: 'pointer',
                      background: isSelected ? '#ebf8ff' : 'transparent',
                      borderLeft: isSelected ? '3px solid #4299e1' : '3px solid transparent',
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={(e) => { if (!isSelected) (e.currentTarget as HTMLElement).style.background = '#f7fafc'; }}
                    onMouseLeave={(e) => { if (!isSelected) (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
                  >
                    <div style={{ fontWeight: 600, fontSize: '14px', color: '#1a202c' }}>{u.fullName}</div>
                    <div style={{ fontSize: '12px', color: '#718096', marginTop: '2px' }}>{u.email}</div>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '6px', alignItems: 'center' }}>
                      <span style={{
                        fontSize: '10px',
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: '10px',
                        background: u.role === 'ADMIN' ? '#fed7e2' : u.role === 'MANAGER' ? '#fefcbf' : '#bee3f8',
                        color: u.role === 'ADMIN' ? '#9b2c2c' : u.role === 'MANAGER' ? '#975a16' : '#2b6cb0',
                      }}>
                        {u.role}
                      </span>
                      <span style={{ fontSize: '11px', color: '#a0aec0' }}>
                        {permsCount}/{enabledSections.length} secciones
                      </span>
                    </div>
                  </div>
                );
              })}
              {filteredUsers.length === 0 && (
                <div style={{ padding: '30px', textAlign: 'center', color: '#a0aec0', fontSize: '13px' }}>
                  No se encontraron usuarios
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Permissions grid */}
        <div>
          {!selectedUser ? (
            <div className="admin-section" style={{ textAlign: 'center', padding: '80px 40px' }}>
              <div style={{ fontSize: '48px', marginBottom: '16px', opacity: 0.4 }}>👈</div>
              <div style={{ fontSize: '16px', color: '#a0aec0', fontWeight: 500 }}>Selecciona un usuario de la izquierda</div>
              <div style={{ fontSize: '13px', color: '#cbd5e0', marginTop: '4px' }}>para configurar sus permisos de acceso</div>
            </div>
          ) : (
            <div className="admin-section">
              {/* User header */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '24px', paddingBottom: '20px', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{
                  width: '48px', height: '48px', borderRadius: '14px',
                  background: 'linear-gradient(135deg, var(--azul-oscuro), var(--azul-claro))',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'white', fontWeight: 700, fontSize: '18px',
                }}>
                  {selectedUser.fullName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#1a202c' }}>{selectedUser.fullName}</div>
                  <div style={{ fontSize: '13px', color: '#718096' }}>{selectedUser.email}</div>
                </div>
              </div>

              {success && (
                <div style={{ padding: '12px 16px', background: '#f0fff4', border: '1px solid #c6f6d5', borderRadius: '10px', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>✅</span>
                  <span style={{ color: '#276749', fontWeight: 600, fontSize: '13px' }}>{success}</span>
                </div>
              )}

              {/* Permissions table */}
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40%' }}>Sección</th>
                      <th style={{ textAlign: 'center', width: '100px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                          Ver
                          <input
                            type="checkbox"
                            checked={allView}
                            onChange={() => toggleAll('canView')}
                            onClick={soloLectura ? bloquear : undefined}
                            style={{ width: '14px', height: '14px', cursor: 'pointer' }}
                          />
                        </div>
                      </th>
                      <th style={{ textAlign: 'center', width: '100px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                          Escribir
                          <input
                            type="checkbox"
                            checked={allWrite}
                            onChange={() => toggleAll('canWrite')}
                            onClick={soloLectura ? bloquear : undefined}
                            style={{ width: '14px', height: '14px', cursor: 'pointer' }}
                          />
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {enabledSections.map((s) => {
                      const perm = userPerms[s.key];
                      const fija = SECCIONES_SIEMPRE_VISIBLES.includes(s.key) || Boolean(s.fixedForAll);
                      return (
                        <tr key={s.key} style={{ opacity: fija || perm?.canView ? 1 : 0.5 }}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span style={{ fontSize: '18px' }}>{SECTION_ICONS[s.key] || '📦'}</span>
                              <span style={{ fontWeight: 600, color: '#1a202c' }}>{s.label}</span>
                              {fija && (
                                <span
                                  className="status-badge"
                                  style={{ background: '#e2e8f0', color: '#718096', fontSize: '0.68rem' }}
                                  title="Todo usuario la ve siempre: es la pantalla de inicio y el menú básico. Si se pudiera quitar, esa persona se quedaría sin ningún lugar a donde entrar al iniciar sesión."
                                >
                                  Siempre visible
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={fija ? true : perm?.canView || false}
                              onChange={() => togglePerm(s.key, 'canView')}
                              onClick={soloLectura && !fija ? bloquear : undefined}
                              disabled={fija}
                              title={fija ? 'Esta sección la ve siempre todo usuario' : undefined}
                              style={{ width: '18px', height: '18px', cursor: fija ? 'not-allowed' : 'pointer', accentColor: '#48bb78' }}
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={perm?.canWrite || false}
                              onChange={() => togglePerm(s.key, 'canWrite')}
                              onClick={soloLectura ? bloquear : undefined}
                              disabled={!soloLectura && !fija && !perm?.canView}
                              style={{ width: '18px', height: '18px', cursor: soloLectura || fija || perm?.canView ? 'pointer' : 'not-allowed', accentColor: '#48bb78' }}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Save */}
              <div style={{ marginTop: '24px', display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '20px', borderTop: '1px solid #e2e8f0' }}>
                <button className="btn-secondary" onClick={() => { setSelectedUser(null); setUserPerms({}); }}>
                  {soloLectura ? 'Cerrar' : 'Cancelar'}
                </button>
                <button className="auth-btn" onClick={soloLectura ? bloquear : handleSave} disabled={saving}>
                  {saving ? 'Guardando...' : 'Guardar Permisos'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {avisoSoloAdmin && (
        <SoloAdminDialog accion={avisoSoloAdmin} onClose={() => setAvisoSoloAdmin('')} />
      )}

      {showModulosFijos && selectedCompanyId && (
        <ModulosFijosModal
          companyId={selectedCompanyId}
          sections={sections}
          onClose={() => setShowModulosFijos(false)}
          onSaved={(actualizadas) => {
            // Se refleja al instante en la tabla de permisos: los módulos que
            // pasaron a ser fijos aparecen marcados y bloqueados para todos.
            setSections(actualizadas);
            setSuccess('Módulos visibles para todos actualizados');
          }}
        />
      )}
    </div>
  );
}
