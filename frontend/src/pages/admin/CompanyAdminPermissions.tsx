import { useState, useEffect, useRef } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, MousePointerClick, Settings2 } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { useToast } from '../../contexts/ToastContext';
import { useEsMovil } from '../../hooks/useEsMovil';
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
  DASHBOARD: '⌂', PROJECTS: '📁', ADMIN: '👥',
  CACAO: '🫘', COMPANY_SETTINGS: '🎨', COMPANIES: '🏢', CONTABILIDAD: '🧾', RRHH: '👤',
  VENTAS: '💼', SISTEMAS: '🖥️', GERENCIA: '📈',
  QUEJAS: '📮', ENCUESTAS: '📝', CONTRATACION_PUBLICA: '🏛️', OPERACIONES: '🛡️', CUSTODIAS: '🚚',
  BITACORA: '📒', MARKETING: '📣',
};

// Etiquetas de rol en español (las mismas de Administración).
const ROL_ETIQUETA: Record<string, string> = { ADMIN: 'Administrador', MANAGER: 'Gerente', EMPLOYEE: 'Empleado' };

// Orden de las filas: primero lo básico, igual que el menú lateral; el resto como lo manda el servidor.
const ORDEN_MENU = ['DASHBOARD', 'QUEJAS', 'ENCUESTAS', 'PROJECTS', 'ADMIN', 'COMPANY_SETTINGS'];

type PermMap = Record<string, { canView: boolean; canWrite: boolean }>;

// Interruptor (mismo que Configuración): es una casilla, se maneja con teclado.
function Interruptor({ checked, onChange, disabled, etiqueta }: { checked: boolean; onChange: () => void; disabled?: boolean; etiqueta: string }) {
  return (
    <label className="cfg-switch" title={etiqueta}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} aria-label={etiqueta} />
      <span />
    </label>
  );
}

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
  const [userPerms, setUserPerms] = useState<PermMap>({});
  // Lo que había guardado al elegir a la persona: con esto se sabe si hay cambios sin guardar.
  const [base, setBase] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const { showToast } = useToast();
  const esMovil = useEsMovil();
  const [moduloAbierto, setModuloAbierto] = useState<string | null>(null);
  // Acción que espera la respuesta de «¿Descartar los cambios?» (cancelar, cambiar de persona o salir).
  const [descartar, setDescartar] = useState<null | (() => void)>(null);
  const sucio = !!selectedUser && JSON.stringify(userPerms) !== base;
  const sucioRef = useRef(false);
  sucioRef.current = sucio && !soloLectura;
  const pedirDescartar = (despues: () => void) => {
    if (sucioRef.current) setDescartar(() => despues);
    else despues();
  };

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

  const enabledSections = sections
    .filter(s => s.enabled)
    .sort((a, b) => {
      const ia = ORDEN_MENU.indexOf(a.key), ib = ORDEN_MENU.indexOf(b.key);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });

  // Salir con cambios sin guardar: al cerrar la pestaña y al pulsar un enlace del menú.
  useEffect(() => {
    const antesDeIrse = (e: BeforeUnloadEvent) => { if (sucioRef.current) { e.preventDefault(); e.returnValue = ''; } };
    const alEnlace = (e: MouseEvent) => {
      if (!sucioRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const a = (e.target as HTMLElement).closest?.('a[href^="/"]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank') return;
      e.preventDefault();
      e.stopPropagation();
      const destino = a.getAttribute('href')!;
      setDescartar(() => () => navigate(destino));
    };
    window.addEventListener('beforeunload', antesDeIrse);
    document.addEventListener('click', alEnlace, true);
    return () => {
      window.removeEventListener('beforeunload', antesDeIrse);
      document.removeEventListener('click', alEnlace, true);
    };
  }, [navigate]);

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
    // El administrador de la empresa escribe en Recursos Humanos aunque no tenga fila (igual que el servidor).
    const adminEnRrhh = u.role === 'ADMIN' && s.key === 'RRHH';
    return { canView: abierta, canWrite: abierta && (!s.soloVerPorDefecto || adminEnRrhh) };
  };

  const selectUser = (u: UserWithPermissions) => {
    setSelectedUser(u);
    const permMap: PermMap = {};
    for (const s of enabledSections) {
      permMap[s.key] = permisoEfectivo(u, s);
    }
    setUserPerms(permMap);
    setBase(JSON.stringify(permMap));
    setModuloAbierto(null);
    setSuccess('');
  };

  const cerrarUsuario = () => { setSelectedUser(null); setUserPerms({}); setBase(''); setModuloAbierto(null); };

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
      setBase(JSON.stringify(userPerms));
      // Aviso flotante (no una franja arriba que se pierde al bajar).
      showToast('Permisos guardados correctamente', 'success');
    } catch (err) {
      console.error(err);
      showToast('No se pudieron guardar los permisos. Inténtalo de nuevo; si sigue igual, avisa a Sistemas.', 'error');
    } finally { setSaving(false); }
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
      {/* Cabecera estándar (2026-12-29): el botón va al pie del título, no arriba junto a la campana. */}
      <PageHeader
        eyebrow="Administración"
        title="Permisos de Usuarios"
        actions={
          <button
            type="button"
            className="btn-secondary"
            onClick={soloLectura
              ? (e) => { e.preventDefault(); setAvisoSoloAdmin('cambie los módulos visibles para todos'); }
              : () => setShowModulosFijos(true)}
            disabled={!selectedCompanyId}
            title="Los módulos que ve todo el personal de la empresa, sin importar su rol"
          >
            <Settings2 size={16} /> Módulos visibles para todos
          </button>
        }
      />

      {soloLectura && (
        <div className="auth-info-banner" style={{ marginBottom: 16 }}>
          Estás viendo los permisos en modo solo lectura. Para cambiarlos, contacta a un
          administrador de tu empresa.
        </div>
      )}

      <p className="permisos-leyenda"><strong>Ver</strong> = puede entrar y leer. <strong>Escribir</strong> = puede crear y editar.</p>

      <div style={{ display: 'grid', gridTemplateColumns: esMovil ? 'minmax(0, 1fr)' : '320px 1fr', gap: '20px', alignItems: 'start' }}>
        {/* Left: User list (en celular, solo mientras no se haya elegido a nadie) */}
        <div style={esMovil && selectedUser ? { display: 'none' } : undefined}>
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
            <div style={{ maxHeight: esMovil ? 'none' : 'calc(100vh - 280px)', overflowY: 'auto' }}>
              {filteredUsers.map((u) => {
                const permsCount = enabledSections.filter(s => permisoEfectivo(u, s).canView).length;
                const isSelected = selectedUser?.id === u.id;
                return (
                  <div
                    key={u.id}
                    onClick={() => { if (u.id !== selectedUser?.id) pedirDescartar(() => selectUser(u)); }}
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
                        {ROL_ETIQUETA[u.role] ?? u.role}
                      </span>
                      <span style={{ fontSize: '11px', color: '#a0aec0' }}>
                        Entra a {permsCount} de {enabledSections.length} módulos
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
        <div style={esMovil && !selectedUser ? { display: 'none' } : undefined}>
          {!selectedUser ? (
            <div className="admin-section" style={{ textAlign: 'center', padding: '80px 40px' }}>
              <MousePointerClick size={40} color="#94a3b8" aria-hidden="true" style={{ marginBottom: 14 }} />
              <div style={{ fontSize: '16px', color: '#4a5568', fontWeight: 500 }}>Selecciona un usuario de la izquierda</div>
              <div style={{ fontSize: '13px', color: '#718096', marginTop: '4px' }}>para configurar sus permisos de acceso</div>
            </div>
          ) : (
            <div className="admin-section permisos-panel">
              {esMovil && (
                <button type="button" className="permisos-volver" onClick={() => pedirDescartar(cerrarUsuario)}>
                  <ArrowLeft size={16} /> Volver a la lista
                </button>
              )}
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

              {esMovil ? (
                /* Celular: se elige un módulo y se ven sus acciones como interruptores (la matriz no cabe en 390 px). */
                <div className="permisos-modulos">
                  {enabledSections.map((s) => {
                    const perm = userPerms[s.key];
                    const fija = SECCIONES_SIEMPRE_VISIBLES.includes(s.key) || Boolean(s.fixedForAll);
                    const ve = fija || !!perm?.canView;
                    const escribe = !!perm?.canWrite;
                    const abierto = moduloAbierto === s.key;
                    const resumen = !ve ? 'Sin acceso' : escribe ? 'Ve y edita' : 'Solo ve';
                    return (
                      <div key={s.key} className={`permisos-modulo${abierto ? ' abierto' : ''}`}>
                        <button type="button" className="permisos-modulo-cab" aria-expanded={abierto} onClick={() => setModuloAbierto(abierto ? null : s.key)}>
                          <span className="permisos-modulo-icono">{SECTION_ICONS[s.key] || '📦'}</span>
                          <span className="permisos-modulo-nombre">{s.label}</span>
                          <span className={`permisos-chip ${!ve ? 'no' : escribe ? 'edita' : 've'}`}>{resumen}</span>
                          <ChevronRight size={16} className="permisos-modulo-flecha" aria-hidden />
                        </button>
                        {abierto && (
                          <div className="permisos-modulo-acciones">
                            {fija && <p className="permisos-modulo-nota">Todo usuario la ve siempre: es la pantalla de inicio y el menú básico.</p>}
                            <div className="permisos-accion">
                              <div><strong>Puede ver</strong><small>Entra a las pantallas del módulo y lee.</small></div>
                              <Interruptor
                                etiqueta={`Puede ver ${s.label}`}
                                checked={ve}
                                disabled={fija && !soloLectura}
                                onChange={() => (soloLectura ? setAvisoSoloAdmin('cambie los permisos de este usuario') : togglePerm(s.key, 'canView'))}
                              />
                            </div>
                            <div className="permisos-accion">
                              <div><strong>Puede escribir</strong><small>Crea y edita datos del módulo.</small></div>
                              <Interruptor
                                etiqueta={`Puede escribir en ${s.label}`}
                                checked={escribe}
                                disabled={!soloLectura && !fija && !perm?.canView}
                                onChange={() => (soloLectura ? setAvisoSoloAdmin('cambie los permisos de este usuario') : togglePerm(s.key, 'canWrite'))}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40%' }}>Módulo</th>
                      <th style={{ textAlign: 'center', width: '100px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                          Ver
                          <input
                            type="checkbox"
                            className="check-propio"
                            checked={allView}
                            onChange={() => toggleAll('canView')}
                            onClick={soloLectura ? bloquear : undefined}
                            aria-label="Marcar o desmarcar Ver en todos los módulos"
                          />
                        </div>
                      </th>
                      <th style={{ textAlign: 'center', width: '100px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                          Escribir
                          <input
                            type="checkbox"
                            className="check-propio"
                            checked={allWrite}
                            onChange={() => toggleAll('canWrite')}
                            onClick={soloLectura ? bloquear : undefined}
                            aria-label="Marcar o desmarcar Escribir en todos los módulos"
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
                              className="check-propio"
                              checked={fija ? true : perm?.canView || false}
                              onChange={() => togglePerm(s.key, 'canView')}
                              onClick={soloLectura && !fija ? bloquear : undefined}
                              disabled={fija}
                              aria-label={`Ver ${s.label}`}
                              title={fija ? 'Esta sección la ve siempre todo usuario' : undefined}
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              className="check-propio"
                              checked={perm?.canWrite || false}
                              onChange={() => togglePerm(s.key, 'canWrite')}
                              onClick={soloLectura ? bloquear : undefined}
                              disabled={!soloLectura && !fija && !perm?.canView}
                              aria-label={`Escribir en ${s.label}`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}

              {/* Barra de guardar: siempre a la vista al pie de la pantalla. Los botones van a la izquierda y el lado
                  derecho queda libre para los botones flotantes (llave y chat), que no se mueven. */}
              <div className="permisos-barra">
                <button className="auth-btn" onClick={soloLectura ? bloquear : handleSave} disabled={saving || (!soloLectura && !sucio)}>
                  {saving ? 'Guardando...' : 'Guardar Permisos'}
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => pedirDescartar(cerrarUsuario)}
                >
                  {soloLectura ? 'Cerrar' : 'Cancelar'}
                </button>
                {!soloLectura && (
                  <span className={`permisos-barra-estado${sucio ? ' sucio' : ''}`} role="status">
                    {sucio ? 'Tienes cambios sin guardar' : 'Sin cambios'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {descartar && (
        <ConfirmDialog
          title="¿Descartar los cambios?"
          message="Cambiaste permisos de esta persona y todavía no los guardaste. Si sigues, se pierden."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { const seguir = descartar; setDescartar(null); seguir(); }}
          onCancel={() => setDescartar(null)}
        />
      )}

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
