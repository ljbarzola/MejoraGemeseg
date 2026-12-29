import { useState, useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';
import { ChevronRight, Send } from 'lucide-react';
import {
  detectarCorreoEnvio,
  getCorreoEnvioModulo,
  updateCorreoEnvioModulo,
  type CorreoEnvioModulo,
  type DeteccionCorreoEnvio,
  type ModuloCorreo,
  type TipoCorreo,
} from '../../services/entidades.service';
import { usePerm } from '../../contexts/PermissionsContext';
import PanelConfig, { SinGuardar } from './PanelConfig';
import PruebaCorreoModal from './PruebaCorreoModal';
import Selector from '../common/Selector';

/** `GENERAL` es la casilla de toda la empresa (Mi Empresa); las demás son la de cada módulo. */
export type ModuloPanelCorreo = ModuloCorreo | 'GENERAL';

/**
 * Correo de envío: desde qué dirección salen los correos. Desde 2026-12-09 cada módulo tiene el suyo en su pantalla de
 * Configuración (Ventas, Operaciones y Custodias —una sola casilla—, Contratación pública y RRHH) y Mi Empresa guarda el
 * «Correo general (respaldo)», que se usa solo si el módulo no tiene el suyo. Es el mismo panel para todos: cambia el
 * módulo (`modulo`) y con él el permiso que se pide para editar.
 */
const TEXTOS: Record<ModuloPanelCorreo, { descripcion: ReactNode; placeholder: string; placeholderNombre: string; permisoEn: string }> = {
  GENERAL: {
    descripcion: <>Se usa solo cuando el módulo desde el que se envía (Ventas, Operaciones y Custodias, Contratación pública, RRHH o Contabilidad) no tiene el suyo en su Configuración.</>,
    placeholder: 'correo@tuempresa.com',
    placeholderNombre: 'Nombre de tu empresa',
    permisoEn: 'en Mi Empresa',
  },
  VENTAS: {
    descripcion: <>Desde qué dirección salen los correos de Ventas, por ejemplo el enlace que se le envía al cliente para que complete su documento. No cambia a quién se le envía.</>,
    placeholder: 'ventas@tuempresa.com',
    placeholderNombre: 'Ventas - Tu empresa',
    permisoEn: 'en Ventas',
  },
  OPERACIONES: {
    descripcion: <>Desde qué dirección salen los correos de Operaciones y Custodias: las guías que se envían a los clientes y los accesos al portal de clientes. Es la misma casilla en Operaciones → Configuración y en Custodias → Configuración.</>,
    placeholder: 'operaciones@tuempresa.com',
    placeholderNombre: 'Operaciones - Tu empresa',
    permisoEn: 'en Operaciones o Custodias',
  },
  CONTRATACION_PUBLICA: {
    descripcion: <>Desde qué dirección salen los avisos por correo de Contratación pública (entregas de documentos y recordatorios).</>,
    placeholder: 'contratacion@tuempresa.com',
    placeholderNombre: 'Contratación Pública - Tu empresa',
    permisoEn: 'en Contratación pública',
  },
  RRHH: {
    descripcion: <>Desde qué dirección salen los correos de RRHH: los recordatorios de documentos a los guardias y los avisos de encuestas. No cambia a quién se le envía: eso sigue siendo el correo de cada persona.</>,
    placeholder: 'rrhh@tuempresa.com',
    placeholderNombre: 'Recursos Humanos - Tu empresa',
    permisoEn: 'en RRHH',
  },
  CONTABILIDAD: {
    descripcion: <>Desde qué dirección salen los correos de Contabilidad: las facturas que se envían a los clientes y los recordatorios de cobro. No cambia a quién se le envía: eso sigue siendo el correo del cliente.</>,
    placeholder: 'contabilidad@tuempresa.com',
    placeholderNombre: 'Contabilidad - Tu empresa',
    permisoEn: 'en Contabilidad',
  },
};

/** Qué tipo de casilla se guarda según lo detectado (null = no se puede guardar todavía). */
const tipoDeDeteccion = (d: DeteccionCorreoEnvio | null): TipoCorreo | null =>
  d?.tipo === 'GOOGLE' ? 'GOOGLE' : d?.tipo === 'SMTP' || d?.tipo === 'GMAIL_PERSONAL' ? 'SMTP' : null;

/** Lo que la pantalla que aloja el panel necesita para guardarlo junto con lo suyo (un solo «Guardar»). */
export interface ControlCorreoEnvio {
  /** Hay cambios sin guardar en el correo. */
  sucio: boolean;
  /** Guarda el correo. Devuelve true si quedó guardado (o no había nada que guardar); si falla, el aviso sale en el panel. */
  guardar: () => Promise<boolean>;
}

export default function CorreoEnvioPanel({
  onSucio,
  modulo = 'GENERAL',
  sinMarco,
  controlRef,
}: {
  onSucio?: (sucio: boolean) => void;
  modulo?: ModuloPanelCorreo;
  /** Dentro de otra tarjeta (Mi Empresa, un bloque de Custodias, el panel de Ventas): sin el marco propio. */
  sinMarco?: boolean;
  /** Si se pasa, el panel NO pinta su botón «Guardar»: la pantalla guarda con el suyo llamando a `controlRef.current.guardar()`. */
  controlRef?: MutableRefObject<ControlCorreoEnvio | null>;
}) {
  const { canWrite } = usePerm();
  const esGeneral = modulo === 'GENERAL';
  // Una sola casilla «Operaciones y Custodias»: sirve el permiso de escribir en cualquiera de las dos.
  const puedeEditar = modulo === 'OPERACIONES'
    ? canWrite('OPERACIONES') || canWrite('CUSTODIAS')
    : canWrite(esGeneral ? 'COMPANY_SETTINGS' : modulo);
  const t = TEXTOS[modulo];

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [probando, setProbando] = useState(false); // diálogo «Enviar correo de prueba» abierto
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [senderEmail, setSenderEmail] = useState('');
  const [senderName, setSenderName] = useState('');
  // Lo que se detectó para un correo concreto (por el registro MX de su dominio). Si el correo cambia, deja de valer.
  const [deteccion, setDeteccion] = useState<(DeteccionCorreoEnvio & { de: string }) | null>(null);
  // Opciones avanzadas: vacío = automático (servidor del MX, puerto 465 y luego 587, usuario = el correo).
  const [avanzadas, setAvanzadas] = useState(false);
  const [host, setHost] = useState('');
  const [puerto, setPuerto] = useState('');
  const [usuario, setUsuario] = useState('');
  // La contraseña guardada NUNCA llega aquí: solo se sabe si existe.
  const [password, setPassword] = useState('');
  const [tienePassword, setTienePassword] = useState(false);
  const [cambiandoPassword, setCambiandoPassword] = useState(false);
  const [cifradoDisponible, setCifradoDisponible] = useState(true);
  // Lo último guardado, para saber si hay cambios pendientes y qué servidor se está usando.
  const [guardado, setGuardado] = useState({ email: '', nombre: '', tipo: 'GOOGLE' as TipoCorreo, servidor: '' });
  // La casilla general de la empresa: es la que usa el módulo si deja la suya vacía.
  const [general, setGeneral] = useState<CorreoEnvioModulo['general'] | null>(null);

  const email = senderEmail.trim();
  const detec = deteccion && deteccion.de === email ? deteccion : null;
  // Con servidor escrito a mano en «Opciones avanzadas» manda el servidor; si no, lo detectado.
  const tipo: TipoCorreo | null = !email ? null : host.trim() ? 'SMTP' : tipoDeDeteccion(detec);
  const esSmtp = tipo === 'SMTP';
  const passGuardada = tienePassword && email === guardado.email && guardado.tipo === 'SMTP';
  const sucio =
    email !== guardado.email ||
    senderName.trim() !== guardado.nombre ||
    host.trim() !== '' ||
    puerto !== '' ||
    usuario.trim() !== '' ||
    password !== '';
  const sinLlave = esSmtp && !cifradoDisponible;

  const errorRef = useRef<HTMLDivElement>(null);
  // El aviso puede quedar fuera de vista si la persona ya bajó en la pantalla.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // La pantalla avisa antes de cambiar de pestaña si hay algo sin guardar.
  useEffect(() => {
    onSucio?.(sucio);
    return () => onSucio?.(false);
  }, [sucio, onSucio]);

  const aplicar = (c: CorreoEnvioModulo) => {
    const smtp = c.smtp;
    const correo = (c.senderEmail || '').trim();
    setSenderEmail(c.senderEmail || '');
    setSenderName(c.senderName || '');
    setDeteccion(correo ? { de: correo, tipo: c.tipo !== 'SMTP' ? 'GOOGLE' : smtp?.host === 'smtp.gmail.com' ? 'GMAIL_PERSONAL' : 'SMTP', host: smtp?.host ?? null, mensaje: null } : null);
    setHost('');
    setPuerto('');
    setUsuario('');
    setPassword('');
    setCambiandoPassword(false);
    setTienePassword(!!smtp?.tienePassword);
    setCifradoDisponible(c.cifradoDisponible !== false);
    setGuardado({
      email: correo,
      nombre: (c.senderName || '').trim(),
      tipo: c.tipo || 'GOOGLE',
      servidor: c.tipo === 'SMTP' && smtp ? `${smtp.host}:${smtp.port}` : '',
    });
    if (c.general) setGeneral(c.general);
  };

  useEffect(() => {
    getCorreoEnvioModulo(modulo)
      .then((c) => aplicar(c))
      .catch(() => setError('No se pudo cargar la configuración del correo.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulo]);

  const mensajeDe = (err: any, porDefecto: string) => {
    const m = err.response?.data?.message;
    return (Array.isArray(m) ? m[0] : m) || porDefecto;
  };

  /** Pregunta al servidor de qué tipo es ese correo (registro MX del dominio). Devuelve lo detectado. */
  const comprobar = async (correo: string): Promise<(DeteccionCorreoEnvio & { de: string }) | null> => {
    if (!correo) return null;
    setBuscando(true);
    try {
      const d = await detectarCorreoEnvio(modulo, correo);
      const r = { ...d, de: correo };
      setDeteccion(r);
      return r;
    } catch (err: any) {
      const r = { tipo: 'SIN_MX' as const, host: null, mensaje: mensajeDe(err, 'No se pudo comprobar el correo. Inténtalo de nuevo.'), de: correo };
      setDeteccion(r);
      return r;
    } finally {
      setBuscando(false);
    }
  };

  const alSalirDelCorreo = () => {
    if (!puedeEditar || !email || buscando || saving) return;
    if (detec) return;
    void comprobar(email);
  };

  const handleSave = async (): Promise<boolean> => {
    setError('');
    setSuccess('');
    let d = detec;
    if (email && !host.trim() && !d) {
      setSaving(true);
      d = await comprobar(email);
      setSaving(false);
    }
    const tipoFinal: TipoCorreo | null = !email ? 'GOOGLE' : host.trim() ? 'SMTP' : tipoDeDeteccion(d);
    if (!tipoFinal) {
      setError(d?.mensaje || 'No encontramos el servidor de correo de ese dominio; revisa el correo o abre Opciones avanzadas.');
      return false;
    }
    if (tipoFinal === 'SMTP' && !passGuardada && !password) {
      setError('Escribe la contraseña del correo.');
      return false;
    }
    setSaving(true);
    try {
      aplicar(await updateCorreoEnvioModulo(modulo, {
        tipo: tipoFinal,
        senderEmail: email,
        senderName: senderName.trim(),
        smtp: tipoFinal === 'SMTP'
          ? { host: host.trim() || undefined, port: puerto ? Number(puerto) : undefined, usuario: usuario.trim() || undefined, password: password || undefined }
          : undefined,
      }));
      setSuccess(tipoFinal === 'SMTP' && email ? 'Conexión comprobada y configuración guardada correctamente.' : 'Configuración guardada correctamente.');
      return true;
    } catch (err: any) {
      setError(mensajeDe(err, 'No se pudo guardar la configuración.'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  // La pantalla que aloja el panel (Mi Empresa) guarda el correo junto con lo suyo.
  if (controlRef) controlRef.current = { sucio, guardar: () => (sucio ? handleSave() : Promise.resolve(true)) };

  const handleProbar = () => {
    setError('');
    setSuccess('');
    setProbando(true);
  };

  const cambio = () => setSuccess('');

  if (loading) return <div className="admin-section"><div className="loading-state">Cargando configuración...</div></div>;

  const guardadoCompleto = !sucio && !!guardado.email;
  const ayuda = { fontSize: '0.74rem', color: '#a0aec0', margin: '4px 0 0' } as const;

  return (
    <PanelConfig
      sinMarco={sinMarco}
      descripcion={t.descripcion}
      acciones={puedeEditar ? (
        <>
          <SinGuardar visible={sucio} />
          <button
            type="button"
            className="btn-secondary"
            onClick={handleProbar}
            disabled={probando || saving || !guardadoCompleto}
            title={guardadoCompleto ? 'Envía un correo de prueba con la casilla guardada' : controlRef ? 'Guarda primero los cambios para probar el correo' : 'Guarda primero el correo de envío para probarlo'}
          >
            <Send size={15} aria-hidden="true" /> Enviar correo de prueba
          </button>
          {!controlRef && (
            <button type="button" className="auth-btn" onClick={() => void handleSave()} disabled={saving || probando || !sucio || sinLlave}>
              {saving ? (esSmtp ? 'Comprobando y guardando...' : 'Guardando...') : 'Guardar'}
            </button>
          )}
        </>
      ) : undefined}
      estado={<>
        <div ref={errorRef}>{error && <div className="form-error">{error}</div>}</div>
        {!puedeEditar && (
          <div className="form-error" style={{ background: '#fffaf0', borderColor: '#fbd38d', color: '#7b341e' }}>
            Tu usuario solo puede ver esta configuración. Pide a alguien con permiso de escribir {t.permisoEn} que la cambie.
          </div>
        )}
        {sinLlave && (
          <div className="form-error" style={{ background: '#fffaf0', borderColor: '#fbd38d', color: '#7b341e' }}>
            El servidor todavía no tiene configurada la llave para guardar contraseñas de correo, así que por ahora no se puede
            guardar una casilla por servidor de correo. Pide a Sistemas que la configure.
          </div>
        )}
        {success && (
          <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: '0.84rem', fontWeight: 600 }}>
            {success}
          </div>
        )}
      </>}
    >
      <h4 style={{ fontSize: '0.88rem', color: 'var(--azul-oscuro)', margin: '0 0 10px' }}>
        Cuenta desde la que se envía
      </h4>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', marginBottom: 18 }}>
        <div className="form-group" style={{ margin: 0 }}>
          <label htmlFor={`correo-envio-${modulo}`} style={{ fontSize: '0.8rem' }}>Dirección de correo</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              id={`correo-envio-${modulo}`}
              type="text"
              inputMode="email"
              value={senderEmail}
              disabled={!puedeEditar}
              onChange={(e) => { setSenderEmail(e.target.value); cambio(); setError(''); }}
              onBlur={alSalirDelCorreo}
              placeholder={t.placeholder}
              style={{ fontSize: '0.84rem', flex: 1, minWidth: 0 }}
            />
            {puedeEditar && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '0.75rem', padding: '7px 12px', whiteSpace: 'nowrap' }}
                onClick={() => void comprobar(email)}
                title="Averigua cómo se envía este correo: con Google o con un servidor de correo"
                disabled={!email || buscando || saving}
              >
                {buscando ? 'Revisando...' : 'Revisar correo'}
              </button>
            )}
          </div>
          {buscando && <p style={ayuda}>Revisando cómo se envía este correo...</p>}
          {!buscando && email && !host.trim() && detec?.tipo === 'GOOGLE' && (
            <p style={{ ...ayuda, color: '#276749', fontWeight: 600 }}>Google Workspace. Se envía con Google, no necesitas contraseña.</p>
          )}
          {!buscando && email && !host.trim() && detec?.tipo === 'SMTP' && (
            <p style={{ ...ayuda, color: '#276749', fontWeight: 600 }}>
              Servidor de correo{detec.host ? ` (${detec.host})` : ''}. Escribe la contraseña de esta casilla.
            </p>
          )}
          {!buscando && email && !host.trim() && detec?.tipo === 'GMAIL_PERSONAL' && (
            <p style={{ ...ayuda, color: '#276749', fontWeight: 600 }}>
              Cuenta Gmail personal: usa una contraseña de aplicación (Cuenta de Google → Seguridad → Verificación en 2 pasos → Contraseñas de aplicación).
            </p>
          )}
          {!buscando && email && !host.trim() && (detec?.tipo === 'SIN_MX' || detec?.tipo === 'NO_WORKSPACE') && (
            <p style={{ ...ayuda, color: '#c05621', fontWeight: 600 }}>
              {detec.mensaje || 'No encontramos el servidor de correo de ese dominio; revisa el correo o abre Opciones avanzadas.'}
            </p>
          )}
          {!detec && !buscando && <p style={ayuda}>Escribe el correo y sal del campo: detectamos solos cómo enviarlo.</p>}
          {!esGeneral && !senderEmail.trim() && (
            <p style={{ fontSize: '0.74rem', color: '#4a5568', margin: '4px 0 0' }}>
              {general?.senderEmail
                ? <>Vacío: los correos de este módulo salen desde el correo general de la empresa (<strong>{general.senderEmail}</strong>).</>
                : modulo === 'CONTRATACION_PUBLICA'
                  ? <>Vacío y sin correo general: los avisos salen desde sistemas@gemeseg.com hasta que lo configures aquí o en Mi Empresa.</>
                  : <>Vacío y sin correo general: los correos de este módulo no se podrán enviar hasta que lo configures aquí o en Mi Empresa.</>}
            </p>
          )}
        </div>
        <div className="form-group" style={{ margin: 0 }}>
          <label htmlFor={`correo-nombre-${modulo}`} style={{ fontSize: '0.8rem' }}>Nombre del remitente</label>
          <input
            id={`correo-nombre-${modulo}`}
            type="text"
            value={senderName}
            disabled={!puedeEditar}
            onChange={(e) => { setSenderName(e.target.value); cambio(); }}
            placeholder={t.placeholderNombre}
            style={{ fontSize: '0.84rem' }}
          />
          <p style={ayuda}>
            Opcional. Es el nombre que ve quien recibe el correo
            {senderName.trim() && email ? `: "${senderName.trim()} <${email}>"` : '.'}
          </p>
        </div>
        {esSmtp && (
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor={`correo-clave-${modulo}`} style={{ fontSize: '0.8rem' }}>Contraseña</label>
            {passGuardada && !cambiandoPassword ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 38 }}>
                <span id={`correo-clave-${modulo}`} style={{ fontSize: '0.84rem', color: '#276749', fontWeight: 600 }}>••• guardada</span>
                {puedeEditar && (
                  <button type="button" className="btn-secondary" style={{ fontSize: '0.75rem', padding: '5px 10px' }} onClick={() => { setCambiandoPassword(true); cambio(); }}>
                    Cambiar
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  id={`correo-clave-${modulo}`}
                  type="password"
                  value={password}
                  disabled={!puedeEditar}
                  onChange={(e) => { setPassword(e.target.value); cambio(); }}
                  placeholder={detec?.tipo === 'GMAIL_PERSONAL' ? 'Contraseña de aplicación' : 'Contraseña de la casilla'}
                  autoComplete="new-password"
                  style={{ fontSize: '0.84rem', flex: 1, minWidth: 0 }}
                />
                {passGuardada && (
                  <button type="button" className="btn-secondary" style={{ fontSize: '0.75rem', padding: '5px 10px' }} onClick={() => { setCambiandoPassword(false); setPassword(''); }}>
                    Cancelar
                  </button>
                )}
              </div>
            )}
            <p style={ayuda}>
              Se guarda cifrada y no se vuelve a mostrar. Al guardar se comprueba la conexión (sin enviar ningún correo); si algo falla, te avisa aquí y no se guarda.
            </p>
          </div>
        )}
      </div>

      <div style={{ marginBottom: 18 }}>
        <button
          type="button"
          onClick={() => setAvanzadas((v) => !v)}
          aria-expanded={avanzadas}
          aria-controls={`correo-avanzadas-${modulo}`}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, color: 'var(--azul-oscuro)', display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <ChevronRight size={14} aria-hidden="true" style={{ transform: avanzadas ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
          Opciones avanzadas
        </button>
        {avanzadas && (
          <div id={`correo-avanzadas-${modulo}`} style={{ marginTop: 10 }}>
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor={`correo-host-${modulo}`} style={{ fontSize: '0.8rem' }}>Servidor de correo</label>
                <input
                  id={`correo-host-${modulo}`}
                  type="text"
                  value={host}
                  disabled={!puedeEditar}
                  onChange={(e) => { setHost(e.target.value); cambio(); }}
                  placeholder={detec?.host || guardado.servidor.split(':')[0] || 'mail.tuempresa.com'}
                  style={{ fontSize: '0.84rem' }}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor={`correo-puerto-${modulo}`} style={{ fontSize: '0.8rem' }}>Tipo de conexión</label>
                <Selector
                  id={`correo-puerto-${modulo}`}
                  aria-label="Tipo de conexión"
                  value={puerto}
                  disabled={!puedeEditar}
                  onChange={(v) => { setPuerto(v); cambio(); }}
                  options={[
                    { value: '', label: 'Automática (recomendado)' },
                    { value: '465', label: 'Segura SSL (puerto 465)' },
                    { value: '587', label: 'Segura STARTTLS (puerto 587)' },
                  ]}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor={`correo-usuario-${modulo}`} style={{ fontSize: '0.8rem' }}>Usuario de la cuenta</label>
                <input
                  id={`correo-usuario-${modulo}`}
                  type="text"
                  value={usuario}
                  disabled={!puedeEditar}
                  onChange={(e) => { setUsuario(e.target.value); cambio(); }}
                  placeholder={email || 'el mismo correo de envío'}
                  autoComplete="off"
                  style={{ fontSize: '0.84rem' }}
                />
              </div>
            </div>
            <p style={ayuda}>
              Solo si el sistema no detecta el correo solo; si no sabes estos datos, pídeselos a quien administra tu correo. Si los dejas vacíos, se usan los del proveedor del correo, la conexión que funcione y el mismo correo como usuario.
              Si escribes un servidor de correo, se enviará desde ese servidor y pedirá la contraseña de la cuenta.
              {guardado.servidor ? ` Hoy se usa ${guardado.servidor}.` : ''}
            </p>
          </div>
        )}
      </div>

      {/* WhatsApp: bloqueado hasta tener proveedor y cuenta de WhatsApp Business aprobada por Meta. El campo se deja
          visible (para que se sepa que está previsto) pero sin poder escribirse, en vez de dejar configurar algo
          que no enviaría. */}
      {probando && <PruebaCorreoModal modulo={modulo} onCerrar={() => setProbando(false)} />}

      {modulo === 'RRHH' && <div style={{ opacity: 0.65, marginBottom: 14 }}>
        <h4 style={{ fontSize: '0.88rem', color: 'var(--azul-oscuro)', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 8 }}>
          WhatsApp Business
          <span style={{ fontSize: '0.65rem', background: '#e2e8f0', color: '#718096', borderRadius: 999, padding: '2px 8px', fontWeight: 700 }}>
            Próximamente
          </span>
        </h4>
        <div className="form-group" style={{ margin: 0, maxWidth: 420 }}>
          <label htmlFor="rrhh-whatsapp" style={{ fontSize: '0.8rem' }}>Número de WhatsApp Business</label>
          <input
            id="rrhh-whatsapp"
            type="text"
            value=""
            disabled
            placeholder="+593991234567"
            style={{ fontSize: '0.84rem', background: '#f1f5f9', cursor: 'not-allowed' }}
          />
          <p style={{ fontSize: '0.74rem', color: '#a0aec0', margin: '4px 0 0' }}>
            Todavía no disponible: hace falta contratar el proveedor de mensajería y obtener una cuenta de WhatsApp Business
            aprobada por Meta. Mientras tanto, los recordatorios se envían por correo.
          </p>
        </div>
      </div>}
    </PanelConfig>
  );
}
