import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { BookOpen, History, LogOut, Navigation } from 'lucide-react';
import { rutaPortal, useMarcaPortal } from '../../components/custodias/portal/marca';
import {
  cerrarSesionLocalPortal, getYoPortal, guardarPerfilPortal, hayTokenPortal, perfilGuardadoPortal, salirPortal,
} from '../../services/custodiaPortal.service';
import type { PerfilPortal } from '../../types/custodiaPortal';
import '../../styles/portalCustodias.css';

const clasePestana = ({ isActive }: { isActive: boolean }) => (isActive ? 'pc-tab activa' : 'pc-tab');

/**
 * Marco de la zona con sesión del portal de clientes (`/portal`, `/portal/historial`, `/portal/procedimientos`): logo y
 * nombre de la empresa, el cliente que entró y las pestañas. Es independiente de la app: sin menú lateral, sin chat y
 * sin la sesión interna; usa su propio token y la marca de la empresa que viene en el perfil.
 */
export default function PortalLayout() {
  const navigate = useNavigate();
  const [perfil, setPerfil] = useState<PerfilPortal | null>(() => perfilGuardadoPortal());
  const marca = useMarcaPortal(perfil?.empresa);
  const conSesion = hayTokenPortal();

  useEffect(() => {
    if (!conSesion) return;
    let vigente = true;
    // Un 401 aquí cierra la sesión y lleva a /portal/ingresar (lo hace el servicio); cualquier otro fallo deja lo guardado.
    getYoPortal()
      .then((p) => { if (vigente) { guardarPerfilPortal(p); setPerfil(p); } })
      .catch(() => { /* se queda con el perfil guardado */ });
    return () => { vigente = false; };
  }, [conSesion]);

  useEffect(() => {
    document.title = `Portal de clientes${perfil ? ` · ${perfil.empresa.nombre}` : ''}`;
  }, [perfil]);

  if (!conSesion) return <Navigate to={rutaPortal('/portal/ingresar', perfil?.empresa.slug || marca.slug)} replace />;

  async function salir() {
    const slug = perfil?.empresa.slug || '';
    try { await salirPortal(); } catch { /* si el servidor no responde, igual se cierra aquí */ }
    cerrarSesionLocalPortal();
    navigate(rutaPortal('/portal/ingresar', slug), { replace: true });
  }

  return (
    <div className="pc-raiz" style={marca.estilo}>
      <header className="pc-cab">
        <div className="pc-cab-in">
          {marca.logo
            ? <img className="pc-logo" src={marca.logo} alt={perfil?.empresa.nombre || 'Logo de la empresa'} />
            : <span className="pc-marca-texto">{perfil?.empresa.nombre || 'Portal de clientes'}</span>}
          {perfil && (
            <div className="pc-cab-cliente">
              <strong>{perfil.cliente.nombre}</strong>
              <span>{perfil.nombre}</span>
            </div>
          )}
        </div>
      </header>
      <nav className="pc-tabs-barra" aria-label="Secciones del portal">
        <div className="pc-tabs">
          <NavLink to="/portal" end className={clasePestana}><Navigation size={16} aria-hidden="true" />En curso</NavLink>
          <NavLink to="/portal/historial" className={clasePestana}><History size={16} aria-hidden="true" />Historial</NavLink>
          <NavLink to="/portal/procedimientos" className={clasePestana}><BookOpen size={16} aria-hidden="true" />Procedimientos</NavLink>
          <button type="button" className="pc-tab pc-tab--salir" onClick={salir}><LogOut size={16} aria-hidden="true" />Salir</button>
        </div>
      </nav>
      <main className="pc-cuerpo">
        <Outlet />
      </main>
    </div>
  );
}
