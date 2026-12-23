import { useNavigate } from 'react-router-dom';
import { Lock, Compass } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';

/**
 * Pantallas de aviso dentro del menú (2026-12-22): «No tienes acceso» cuando alguien abre por dirección una
 * pantalla que no tiene habilitada, y «No existe» para una dirección que no es de la app. Antes las dos
 * quedaban en blanco (o saltaban a otra pantalla sin decir por qué). Ambas ofrecen volver al Inicio de esa persona.
 */
function Aviso({ icono, titulo, texto }: { icono: React.ReactNode; titulo: string; texto: string }) {
  const navigate = useNavigate();
  const { landingRoute } = usePerm();
  return (
    <div className="pantalla-aviso" role="alert">
      <div className="pantalla-aviso-caja">
        <div className="pantalla-aviso-icono" aria-hidden>{icono}</div>
        <h1>{titulo}</h1>
        <p>{texto}</p>
        <div className="pantalla-aviso-acciones">
          <button type="button" className="btn-secondary" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(landingRoute || '/'))}>Volver</button>
          <button type="button" className="auth-btn" onClick={() => navigate(landingRoute || '/', { replace: true })}>Ir al Inicio</button>
        </div>
      </div>
    </div>
  );
}

export function PantallaSinAcceso() {
  return <Aviso icono={<Lock size={26} />} titulo="No tienes acceso a esta pantalla" texto="Tu usuario no tiene habilitada esta sección. Si la necesitas, pídele al administrador de tu empresa que te la active en Permisos de usuarios." />;
}

export function PantallaNoExiste() {
  return <Aviso icono={<Compass size={26} />} titulo="Esta página no existe" texto="La dirección no corresponde a ninguna pantalla. Puede que el enlace esté mal escrito o que la pantalla haya cambiado de lugar." />;
}
