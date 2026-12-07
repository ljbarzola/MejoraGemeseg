import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Circle, Link2Off } from 'lucide-react';
import PortalEntrada from '../../components/custodias/portal/PortalEntrada';
import { rutaPortal, usePortalSlug } from '../../components/custodias/portal/marca';
import ErrorBanner from '../../components/common/ErrorBanner';
import FaltaLista, { type FaltaFormulario } from '../../components/common/FaltaLista';
import PasswordInput from '../../components/common/PasswordInput';
import {
  definirContrasenaPortal, guardarSesionPortal, mensajePortal, validarEnlacePortal,
} from '../../services/custodiaPortal.service';
import type { ValidarEnlaceResponse } from '../../types/custodiaPortal';

type EnlaceValido = Extract<ValidarEnlaceResponse, { valido: true }>;
type Estado = { tipo: 'validando' } | { tipo: 'fallo' } | { tipo: 'listo'; datos: EnlaceValido } | { tipo: 'invalido' };

/** Lo que se puede comprobar en vivo; lo demás («muy común») lo decide el servidor. */
function requisitos(password: string, email: string) {
  const local = email.split('@')[0]?.toLowerCase() || '';
  return [
    { ok: password.length >= 8, texto: 'Al menos 8 caracteres' },
    { ok: /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(password) && /\d/.test(password), texto: 'Una letra y un número' },
    { ok: local.length < 3 || !password.toLowerCase().includes(local), texto: 'Sin tu correo dentro de la contraseña' },
  ];
}

/**
 * Crear (invitación) o restablecer la contraseña desde el enlace del correo: `/portal/definir-contrasena?token=…`. Primero
 * se valida el enlace; uno vencido o ya usado muestra un mensaje amable con «Pedir otro enlace». Al guardar, la sesión
 * queda abierta y se entra directo al portal.
 */
export default function PortalDefinirContrasenaPage() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const slug = usePortalSlug();
  const token = useMemo(() => new URLSearchParams(search).get('token')?.trim() || '', [search]);
  const [estado, setEstado] = useState<Estado>({ tipo: token ? 'validando' : 'invalido' });
  const [password, setPassword] = useState('');
  const [repetir, setRepetir] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!token) return;
    let vigente = true;
    validarEnlacePortal(token)
      .then((r) => { if (vigente) setEstado(r.valido ? { tipo: 'listo', datos: r } : { tipo: 'invalido' }); })
      .catch(() => { if (vigente) setEstado({ tipo: 'fallo' }); });
    return () => { vigente = false; };
  }, [token]);

  const datos = estado.tipo === 'listo' ? estado.datos : null;
  const reglas = requisitos(password, datos?.email || '');
  const faltan: FaltaFormulario[] = [];
  if (!password) faltan.push({ id: 'portal-nueva', etiqueta: 'Contraseña' });
  else if (reglas.some((r) => !r.ok)) faltan.push({ id: 'portal-nueva', etiqueta: 'Contraseña', tipo: 'revisar' });
  if (!repetir) faltan.push({ id: 'portal-repetir', etiqueta: 'Repetir la contraseña' });
  else if (repetir !== password) faltan.push({ id: 'portal-repetir', etiqueta: 'Las contraseñas no coinciden', tipo: 'revisar' });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando || faltan.length > 0) return;
    setError('');
    setEnviando(true);
    try {
      const sesion = await definirContrasenaPortal({ token, password });
      guardarSesionPortal(sesion);
      navigate('/portal', { replace: true });
    } catch (err) {
      setError(mensajePortal(err, 'No se pudo guardar la contraseña. Inténtalo de nuevo en un momento.'));
      setEnviando(false);
    }
  }

  if (estado.tipo === 'validando') {
    return <PortalEntrada titulo="Un momento" subtitulo="Revisando tu enlace…"><div className="pc-centrado" aria-busy="true" /></PortalEntrada>;
  }

  if (estado.tipo === 'fallo') {
    return (
      <PortalEntrada titulo="No pudimos revisar el enlace">
        <div className="pc-centrado">
          <div className="pc-aviso pc-aviso--ambar" role="alert">No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.</div>
          <button type="button" className="auth-btn" onClick={() => window.location.reload()}>Reintentar</button>
        </div>
      </PortalEntrada>
    );
  }

  if (!datos) {
    return (
      <PortalEntrada titulo="Este enlace ya no sirve">
        <div className="pc-centrado">
          <Link2Off size={40} color="#a0aec0" aria-hidden="true" />
          <p style={{ margin: 0, color: '#4a5568', lineHeight: 1.5 }}>
            El enlace venció o ya se usó. Por tu seguridad cada enlace sirve una sola vez y por poco tiempo. Pide uno nuevo y te lo enviamos a tu correo.
          </p>
          <Link className="auth-btn" style={{ textDecoration: 'none', textAlign: 'center' }} to={rutaPortal('/portal/olvide', slug)}>Pedir otro enlace</Link>
          <Link className="auth-link" to={rutaPortal('/portal/ingresar', slug)}>Ir a ingresar</Link>
        </div>
      </PortalEntrada>
    );
  }

  return (
    <PortalEntrada
      empresa={datos.empresa}
      titulo={datos.esInvitacion ? `Hola, ${datos.nombre}` : 'Crea una contraseña nueva'}
      subtitulo={datos.esInvitacion ? 'Crea tu contraseña para entrar al portal y ver tus viajes de custodia.' : `Elige la contraseña nueva de ${datos.email}.`}
    >
      <form onSubmit={enviar} className="auth-form" noValidate>
        <ErrorBanner mensaje={error} />
        {datos.esInvitacion && (
          <div className="form-group">
            <label htmlFor="portal-correo-fijo">Tu correo</label>
            <input id="portal-correo-fijo" value={datos.email} readOnly autoComplete="username" style={{ background: '#f7fafc' }} />
          </div>
        )}
        <div className="form-group">
          <label htmlFor="portal-nueva">Contraseña *</label>
          <PasswordInput id="portal-nueva" autoComplete="new-password" maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          <ul className="pc-requisitos" aria-label="Requisitos de la contraseña">
            {reglas.map((r) => (
              <li key={r.texto} className={r.ok ? 'cumple' : ''}>
                {r.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}{r.texto}
              </li>
            ))}
          </ul>
        </div>
        <div className="form-group">
          <label htmlFor="portal-repetir">Repetir la contraseña *</label>
          <PasswordInput id="portal-repetir" autoComplete="new-password" maxLength={128} value={repetir} onChange={(e) => setRepetir(e.target.value)} />
        </div>
        <button type="submit" className="auth-btn" disabled={enviando || faltan.length > 0}>{enviando ? 'Guardando…' : 'Guardar y entrar'}</button>
        <FaltaLista faltan={faltan} />
      </form>
    </PortalEntrada>
  );
}
