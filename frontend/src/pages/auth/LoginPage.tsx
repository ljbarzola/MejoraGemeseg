import { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from 'react-router-dom';
import { login as loginService, saveAuth, requestPasswordReset, confirmPasswordReset, SESSION_EXPIRED_FLAG } from '../../services/auth.service';
import { cachedThemeForDomain, useCompany } from '../../contexts/ThemeContext';
import PasswordInput from '../../components/common/PasswordInput';

const loginSchema = z.object({
  email: z
    .string()
    .min(1, 'El correo es requerido')
    .email('Formato de correo inválido'),
  // Solo se pide que no esté vacía: el largo mínimo (8) rige al crear o cambiar una clave, no al entrar (hay claves
  // antiguas más cortas que deben seguir entrando).
  password: z
    .string()
    .min(1, 'Escribe tu contraseña'),
});

type LoginForm = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const navigate = useNavigate();
  const { theme, loadThemeByDomain, loadThemeForSession, applyTheme } = useCompany();
  const [serverError, setServerError] = useState('');
  // Aviso de una sola vez cuando se llegó aquí porque la sesión venció.
  // La marca se borra en un efecto, no en el inicializador: en desarrollo
  // (StrictMode) el inicializador corre dos veces y la segunda ya no la vería.
  const [sessionExpired] = useState(() => {
    try {
      return sessionStorage.getItem(SESSION_EXPIRED_FLAG) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.removeItem(SESSION_EXPIRED_FLAG);
    } catch {
      /* ignore */
    }
  }, []);
  const [loading, setLoading] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  // Recuperar contraseña son DOS pasos: primero se pide el código al correo,
  // después se canjea por la contraseña nueva. Antes bastaba con poner un
  // correo y una contraseña para cambiarla, sin verificar nada.
  const [forgotPaso, setForgotPaso] = useState<'PEDIR_CODIGO' | 'CONFIRMAR'>('PEDIR_CODIGO');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotPassword2, setForgotPassword2] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotError, setForgotError] = useState('');

  const cerrarForgot = () => {
    setShowForgot(false);
    setForgotPaso('PEDIR_CODIGO');
    setForgotCode('');
    setForgotPassword2('');
    setForgotMsg('');
    setForgotError('');
  };
  const [detectedCompany, setDetectedCompany] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });
  const emailValue = watch('email');

  useEffect(() => {
    const domain = (emailValue || '').split('@')[1]?.trim().toLowerCase() || '';
    const tld = domain.split('.').pop() || '';
    if (!domain.includes('.') || tld.length < 2) {
      setDetectedCompany(false);
      return;
    }
    const cached = cachedThemeForDomain(domain);
    if (cached?.logoUrl) {
      applyTheme(cached);
      setDetectedCompany(true);
    }
    let cancelled = false;
    loadThemeByDomain(domain).then((found) => {
      if (!cancelled) setDetectedCompany(found);
    });
    return () => { cancelled = true; };
  }, [emailValue, loadThemeByDomain, applyTheme]);

  const onSubmit = async (data: LoginForm) => {
    setServerError('');
    setLoading(true);
    try {
      localStorage.removeItem('company_theme');
      const res = await loginService(data);
      saveAuth(res);
      // La marca sale de la EMPRESA a la que pertenece esta persona, no del dominio de su correo (puede
      // ser gmail, outlook, o la empresa no tener dominio). No bloquear la navegación: es cosmético y no
      // debe demorar el ingreso.
      void loadThemeForSession();
      // A la raiz, no a /dashboard: RootRedirect decide la primera seccion
      // que este usuario puede ver (ver App.tsx).
      navigate('/');
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        'Credenciales inválidas';
      setServerError(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotMsg('');
    if (!/^\S+@\S+\.\S+$/.test(forgotEmail.trim())) {
      setForgotError('Escribe un correo válido, por ejemplo nombre@empresa.com');
      return;
    }
    if (forgotPaso === 'CONFIRMAR' && forgotCode.length !== 6) {
      setForgotError('Escribe el código de 6 dígitos que te enviamos');
      return;
    }
    setForgotLoading(true);
    try {
      if (forgotPaso === 'PEDIR_CODIGO') {
        const res = await requestPasswordReset({ email: forgotEmail });
        setForgotMsg(res.message);
        setForgotPaso('CONFIRMAR');
        return;
      }

      if (forgotPassword2.length < 8) {
        setForgotError('La contraseña debe tener al menos 8 caracteres');
        return;
      }
      const res = await confirmPasswordReset({
        email: forgotEmail,
        code: forgotCode,
        newPassword: forgotPassword2,
      });
      setForgotMsg(res.message);
      setForgotPaso('PEDIR_CODIGO');
      setForgotCode('');
      setForgotPassword2('');
    } catch (err: any) {
      const msg = err.response?.data?.message || 'No se pudo completar la recuperación. Inténtalo de nuevo.';
      setForgotError(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          {/* El espacio de la marca es fijo: al escribir el correo y aparecer el logo de la empresa, la tarjeta no salta. */}
          <div className="auth-marca">
          {detectedCompany && theme.logoUrl ? (
            <img src={theme.logoUrl} alt={theme.name} className="auth-logo" />
          ) : (
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, #4a5568, #718096)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              </svg>
            </div>
          )}
          </div>
          <h1>{showForgot ? 'Recuperar contraseña' : 'Iniciar sesión'}</h1>
          <p className="auth-subtitle">
            {!showForgot
              ? 'Ingresa con tu correo corporativo para acceder al sistema'
              : forgotPaso === 'PEDIR_CODIGO'
                ? 'Te enviaremos un código a tu correo para verificar que eres tú'
                : `Escribe el código que te enviamos a ${forgotEmail} y tu nueva contraseña`}
          </p>
        </div>

        {!showForgot ? (
          <>
            <form onSubmit={handleSubmit(onSubmit)} className="auth-form" noValidate>
              {sessionExpired && !serverError && (
                <div className="auth-info-banner">Tu sesión expiró. Vuelve a iniciar sesión para continuar.</div>
              )}
              {serverError && (
                <div className="auth-error-banner">{serverError}</div>
              )}

              <div className="form-group">
                <label htmlFor="email">Correo electrónico</label>
                <input
                  id="email"
                  type="email"
                  placeholder="tu@correo.com"
                  {...register('email')}
                  className={errors.email ? 'input-error' : ''}
                />
                {errors.email && (
                  <span className="field-error">{errors.email.message}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="password">Contraseña</label>
                <Controller
                  name="password"
                  control={control}
                  defaultValue=""
                  render={({ field }) => (
                    <PasswordInput
                      id="password"
                      autoComplete="current-password"
                      placeholder="Tu contraseña"
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      className={errors.password ? 'input-error' : ''}
                    />
                  )}
                />
                {errors.password && (
                  <span className="field-error">{errors.password.message}</span>
                )}
              </div>

              <button type="submit" className="auth-btn" disabled={loading}>
                {loading ? 'Ingresando...' : 'Iniciar sesión'}
              </button>
            </form>

            <div className="auth-footer">
              <span
                onClick={() => setShowForgot(true)}
                className="auth-link"
                style={{ cursor: 'pointer' }}
              >
                ¿Olvidaste tu contraseña?
              </span>
            </div>

            <div className="auth-footer">
              ¿No tienes cuenta? Pide a un administrador de tu empresa que la cree.
            </div>
          </>
        ) : (
          <>
            {forgotError && <div className="auth-error-banner">{forgotError}</div>}
            {forgotMsg && (
              <div style={{ padding: '12px 16px', background: '#dcfce7', color: '#166534', borderRadius: 8, marginBottom: 16 }}>
                {forgotMsg}
              </div>
            )}

            <form onSubmit={handleForgotSubmit} className="auth-form" noValidate>
              <div className="form-group">
                <label htmlFor="forgot-email">Correo electrónico</label>
                <input
                  id="forgot-email"
                  type="email"
                  placeholder="tu@correo.com"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  disabled={forgotPaso === 'CONFIRMAR'}
                />
              </div>

              {forgotPaso === 'CONFIRMAR' && (
                <>
                  <div className="form-group">
                    <label htmlFor="forgot-code">Código de 6 dígitos</label>
                    <input
                      id="forgot-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="000000"
                      value={forgotCode}
                      onChange={(e) => setForgotCode(e.target.value.replace(/\D/g, ''))}
                      style={{ letterSpacing: '0.35em', fontSize: '1.15rem', textAlign: 'center', fontFamily: 'monospace' }}
                      autoFocus
                    />
                    <p style={{ fontSize: '0.75rem', color: '#718096', margin: '6px 0 0' }}>
                      Caduca en 15 minutos y solo sirve una vez.
                    </p>
                  </div>

                  <div className="form-group">
                    <label htmlFor="forgot-password">Nueva contraseña</label>
                    <PasswordInput
                      id="forgot-password"
                      autoComplete="new-password"
                      placeholder="Mínimo 8 caracteres"
                      value={forgotPassword2}
                      onChange={(e) => setForgotPassword2(e.target.value)}
                    />
                  </div>
                </>
              )}

              <button type="submit" className="auth-btn" disabled={forgotLoading}>
                {forgotLoading
                  ? (forgotPaso === 'PEDIR_CODIGO' ? 'Enviando...' : 'Actualizando...')
                  : (forgotPaso === 'PEDIR_CODIGO' ? 'Enviarme el código' : 'Cambiar contraseña')}
              </button>
            </form>

            <div className="auth-footer">
              {forgotPaso === 'CONFIRMAR' && (
                <span
                  onClick={() => { setForgotPaso('PEDIR_CODIGO'); setForgotCode(''); setForgotError(''); setForgotMsg(''); }}
                  className="auth-link"
                  style={{ cursor: 'pointer', display: 'block', marginBottom: 8 }}
                >
                  No me llegó, enviar otro código
                </span>
              )}
              <span onClick={cerrarForgot} className="auth-link" style={{ cursor: 'pointer' }}>
                Volver al inicio de sesión
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
