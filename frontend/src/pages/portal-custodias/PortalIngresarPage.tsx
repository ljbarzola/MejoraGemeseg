import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import PortalEntrada from '../../components/custodias/portal/PortalEntrada';
import { rutaPortal, usePortalSlug } from '../../components/custodias/portal/marca';
import AvisoCampo from '../../components/custodias/AvisoCampo';
import ErrorBanner from '../../components/common/ErrorBanner';
import FaltaLista, { type FaltaFormulario } from '../../components/common/FaltaLista';
import PasswordInput from '../../components/common/PasswordInput';
import { guardarSesionPortal, hayTokenPortal, ingresarPortal, mensajePortal, tomarAvisoPortal } from '../../services/custodiaPortal.service';
import { avisoCorreo } from '../../utils/validacionDatos';

/**
 * Entrada al portal de clientes de Custodias (`/portal/ingresar`). Sin menú ni sesión de la app. Los enlaces del correo
 * traen `?empresa=<slug>` para que el logo y los colores salgan antes de entrar.
 */
export default function PortalIngresarPage() {
  const navigate = useNavigate();
  const slug = usePortalSlug();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  // El aviso de una sesión terminada se lee una sola vez, al abrir la pantalla.
  const [aviso] = useState(() => tomarAvisoPortal());

  if (hayTokenPortal()) return <Navigate to="/portal" replace />;

  const faltan: FaltaFormulario[] = [];
  if (!email.trim()) faltan.push({ id: 'portal-email', etiqueta: 'Correo' });
  if (!password) faltan.push({ id: 'portal-password', etiqueta: 'Contraseña' });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando || faltan.length > 0) return;
    setError('');
    setEnviando(true);
    try {
      const sesion = await ingresarPortal({ email: email.trim().toLowerCase(), password, ...(slug ? { empresa: slug } : {}) });
      guardarSesionPortal(sesion);
      navigate('/portal', { replace: true });
    } catch (err) {
      setError(mensajePortal(err, 'No se pudo ingresar. Inténtalo de nuevo en un momento.'));
      setEnviando(false);
    }
  }

  return (
    <PortalEntrada titulo="Ingresar" subtitulo="Revisa tus viajes de custodia, su recorrido y sus documentos.">
      <form onSubmit={enviar} className="auth-form" noValidate>
        {aviso && !error && <div className="pc-aviso pc-aviso--info" role="status">{aviso}</div>}
        <ErrorBanner mensaje={error} />
        <div className="form-group">
          <label htmlFor="portal-email">Correo *</label>
          <input
            id="portal-email" type="email" autoComplete="username" inputMode="email" maxLength={254}
            placeholder="Ej: juan@empresa.com" value={email} onChange={(e) => setEmail(e.target.value)}
          />
          <AvisoCampo aviso={avisoCorreo(email)} />
        </div>
        <div className="form-group">
          <label htmlFor="portal-password">Contraseña *</label>
          <PasswordInput id="portal-password" autoComplete="current-password" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button type="submit" className="auth-btn" disabled={enviando || faltan.length > 0}>{enviando ? 'Ingresando…' : 'Ingresar'}</button>
        <FaltaLista faltan={faltan} />
      </form>
      <div className="auth-footer">
        <Link className="auth-link" to={rutaPortal('/portal/olvide', slug)}>¿Olvidaste tu contraseña?</Link>
      </div>
      <div className="auth-footer">¿Aún no tienes acceso? Pídeselo a la empresa de custodia que te presta el servicio.</div>
    </PortalEntrada>
  );
}
