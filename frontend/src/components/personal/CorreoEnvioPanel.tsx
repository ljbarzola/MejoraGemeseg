import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  getCorreoEnvioEmpresa,
  getCorreoEnvioModulo,
  updateCorreoEnvioEmpresa,
  updateCorreoEnvioModulo,
  type CorreoEnvioEmpresa,
  type ModuloCorreo,
} from '../../services/entidades.service';
import { usePerm } from '../../contexts/PermissionsContext';
import PanelConfig, { SinGuardar } from './PanelConfig';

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

export default function CorreoEnvioPanel({
  onSucio,
  modulo = 'GENERAL',
  sinMarco,
}: {
  onSucio?: (sucio: boolean) => void;
  modulo?: ModuloPanelCorreo;
  /** Dentro de otra tarjeta (Mi Empresa, un bloque de Custodias, el panel de Ventas): sin el marco propio. */
  sinMarco?: boolean;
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
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [senderEmail, setSenderEmail] = useState('');
  const [senderName, setSenderName] = useState('');
  // Lo último guardado, para saber si hay cambios pendientes.
  const [guardadoEmail, setGuardadoEmail] = useState('');
  const [guardadoNombre, setGuardadoNombre] = useState('');
  // La casilla general de la empresa: es la que usa el módulo si deja la suya vacía.
  const [general, setGeneral] = useState<CorreoEnvioEmpresa | null>(null);

  const sucio = senderEmail.trim() !== guardadoEmail || senderName.trim() !== guardadoNombre;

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

  const aplicar = (c: { senderEmail: string | null; senderName: string | null; general?: CorreoEnvioEmpresa }) => {
    setSenderEmail(c?.senderEmail || '');
    setSenderName(c?.senderName || '');
    setGuardadoEmail((c?.senderEmail || '').trim());
    setGuardadoNombre((c?.senderName || '').trim());
    if (c?.general) setGeneral(c.general);
  };

  useEffect(() => {
    (esGeneral ? getCorreoEnvioEmpresa() : getCorreoEnvioModulo(modulo))
      .then((c) => aplicar(c))
      .catch(() => setError('No se pudo cargar la configuración del correo.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulo]);

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      if (esGeneral) {
        await updateCorreoEnvioEmpresa({ senderEmail: senderEmail.trim() || undefined, senderName: senderName.trim() || undefined });
        setGuardadoEmail(senderEmail.trim());
        setGuardadoNombre(senderName.trim());
      } else {
        aplicar(await updateCorreoEnvioModulo(modulo, { senderEmail: senderEmail.trim(), senderName: senderName.trim() }));
      }
      setSuccess('Configuración guardada correctamente.');
    } catch (err: any) {
      const m = err.response?.data?.message;
      setError((Array.isArray(m) ? m[0] : m) || 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  const cambio = () => setSuccess('');

  if (loading) return <div className="admin-section"><div className="loading-state">Cargando configuración...</div></div>;

  return (
    <PanelConfig
      sinMarco={sinMarco}
      descripcion={t.descripcion}
      acciones={puedeEditar ? (
        <>
          <SinGuardar visible={sucio} />
          <button type="button" className="auth-btn" onClick={handleSave} disabled={saving || !sucio}>
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </>
      ) : undefined}
      estado={<>
        <div ref={errorRef}>{error && <div className="form-error">{error}</div>}</div>
        {!puedeEditar && (
          <div className="form-error" style={{ background: '#fffaf0', borderColor: '#fbd38d', color: '#7b341e' }}>
            Tu usuario solo puede ver esta configuración. Pide a alguien con permiso de escribir {t.permisoEn} que la cambie.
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
        Correo electrónico (Gmail)
      </h4>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginBottom: 18 }}>
        <div className="form-group" style={{ margin: 0 }}>
          <label htmlFor={`correo-envio-${modulo}`} style={{ fontSize: '0.8rem' }}>Correo de envío</label>
          <input
            id={`correo-envio-${modulo}`}
            type="text"
            inputMode="email"
            value={senderEmail}
            disabled={!puedeEditar}
            onChange={(e) => { setSenderEmail(e.target.value); cambio(); }}
            placeholder={t.placeholder}
            style={{ fontSize: '0.84rem' }}
          />
          <p style={{ fontSize: '0.74rem', color: '#a0aec0', margin: '4px 0 0' }}>
            Google exige que sea un usuario real de tu dominio, con buzón propio: los alias y los grupos no sirven. Al guardar se
            comprueba contra Google; si no existe, te avisa aquí mismo y no se guarda.
          </p>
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
          <p style={{ fontSize: '0.74rem', color: '#a0aec0', margin: '4px 0 0' }}>
            Opcional. Es el nombre que ve quien recibe el correo
            {senderName.trim() && senderEmail.trim() ? `: "${senderName.trim()} <${senderEmail.trim()}>"` : '.'}
          </p>
        </div>
      </div>

      {/* WhatsApp: bloqueado hasta tener proveedor y cuenta de WhatsApp Business aprobada por Meta. El campo se deja
          visible (para que se sepa que está previsto) pero sin poder escribirse, en vez de dejar configurar algo
          que no enviaría. */}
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
