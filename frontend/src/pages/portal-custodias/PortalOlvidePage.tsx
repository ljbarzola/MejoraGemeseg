import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import PortalEntrada from '../../components/custodias/portal/PortalEntrada';
import { rutaPortal, usePortalSlug } from '../../components/custodias/portal/marca';
import AvisoCampo from '../../components/custodias/AvisoCampo';
import ErrorBanner from '../../components/common/ErrorBanner';
import FaltaLista, { type FaltaFormulario } from '../../components/common/FaltaLista';
import { mensajePortal, olvidePortal } from '../../services/custodiaPortal.service';
import { avisoCorreo } from '../../utils/validacionDatos';

/**
 * «Olvidé mi contraseña» del portal (`/portal/olvide`). El servidor responde SIEMPRE lo mismo exista o no el correo
 * (para no revelar quién tiene acceso), así que la pantalla muestra ese mensaje tal cual.
 */
export default function PortalOlvidePage() {
  const slug = usePortalSlug();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [respuesta, setRespuesta] = useState('');

  const faltan: FaltaFormulario[] = email.trim() ? [] : [{ id: 'portal-olvide-email', etiqueta: 'Correo' }];

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando || faltan.length > 0) return;
    setError('');
    setEnviando(true);
    try {
      const r = await olvidePortal({ email: email.trim().toLowerCase(), ...(slug ? { empresa: slug } : {}) });
      setRespuesta(r.mensaje || 'Si el correo tiene acceso al portal, te enviamos un enlace para crear una contraseña nueva.');
    } catch (err) {
      setError(mensajePortal(err, 'No se pudo enviar el enlace. Inténtalo de nuevo en un momento.'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <PortalEntrada titulo="Recuperar contraseña" subtitulo="Te enviaremos un enlace a tu correo para crear una contraseña nueva.">
      {respuesta ? (
        <div className="pc-centrado">
          <MailCheck size={40} color="#276749" aria-hidden="true" />
          <div className="pc-aviso pc-aviso--ok" role="status">{respuesta}</div>
          <p style={{ margin: 0, fontSize: '0.84rem', color: '#718096' }}>Si no lo ves en unos minutos, revisa la carpeta de spam. El enlace vale poco tiempo y sirve una sola vez.</p>
        </div>
      ) : (
        <form onSubmit={enviar} className="auth-form" noValidate>
          <ErrorBanner mensaje={error} />
          <div className="form-group">
            <label htmlFor="portal-olvide-email">Correo *</label>
            <input
              id="portal-olvide-email" type="email" autoComplete="username" inputMode="email" maxLength={254}
              placeholder="Ej: juan@empresa.com" value={email} onChange={(e) => setEmail(e.target.value)}
            />
            <AvisoCampo aviso={avisoCorreo(email)} />
          </div>
          <button type="submit" className="auth-btn" disabled={enviando || faltan.length > 0}>{enviando ? 'Enviando…' : 'Enviarme el enlace'}</button>
          <FaltaLista faltan={faltan} />
        </form>
      )}
      <div className="auth-footer">
        <Link className="auth-link" to={rutaPortal('/portal/ingresar', slug)}>Volver a ingresar</Link>
      </div>
    </PortalEntrada>
  );
}
