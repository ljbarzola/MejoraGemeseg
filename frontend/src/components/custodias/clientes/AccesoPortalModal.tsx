import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, MailPlus, Plus, Power, RotateCw } from 'lucide-react';
import ConfirmDialog from '../../common/ConfirmDialog';
import ErrorBanner from '../../common/ErrorBanner';
import FormModal, { type FaltaFormulario } from '../../common/FormModal';
import AvisoCampo from '../AvisoCampo';
import { mensajeDeError } from '../ClienteSelect';
import { useToast } from '../../../contexts/ToastContext';
import {
  activarAccesoPortal, crearAccesoPortal, desactivarAccesoPortal, getAccesosPortal, reenviarAccesoPortal,
} from '../../../services/custodiaPortalAccesos.service';
import type { ClienteCustodias } from '../../../services/custodiasClientes.service';
import { fechaHoraEC } from '../../../utils/formatoCampo';
import { avisoCorreo } from '../../../utils/validacionDatos';
import type { AccesoPortal, EstadoAccesoPortal, ResultadoEnlaceAccesoPortal } from '../../../types/custodiaPortal';
import '../../../styles/portalCustodias.css';

const ESTADO: Record<EstadoAccesoPortal, { texto: string; bg: string; fg: string }> = {
  PENDIENTE: { texto: 'Pendiente', bg: '#fefcbf', fg: '#975a16' },
  ACTIVO: { texto: 'Activo', bg: '#c6f6d5', fg: '#276749' },
  DESACTIVADO: { texto: 'Desactivado', bg: '#e2e8f0', fg: '#4a5568' },
};

const CORREO_VALIDO = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/;

/** Ventana «+ Dar acceso»: nombre y correo de la persona. El servidor crea el acceso y le manda el enlace. */
function DarAccesoModal({ cliente, onClose, onCreado }: {
  cliente: ClienteCustodias;
  onClose: () => void;
  onCreado: (r: ResultadoEnlaceAccesoPortal) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const faltan: FaltaFormulario[] = [];
  if (!nombre.trim()) faltan.push({ id: 'acceso-portal-nombre', etiqueta: 'Nombre' });
  if (!email.trim()) faltan.push({ id: 'acceso-portal-correo', etiqueta: 'Correo' });
  else if (!CORREO_VALIDO.test(email.trim())) faltan.push({ id: 'acceso-portal-correo', etiqueta: 'Correo', tipo: 'revisar' });

  async function guardar() {
    setError('');
    setSaving(true);
    try {
      onCreado(await crearAccesoPortal(cliente.id, { nombre: nombre.trim(), email: email.trim().toLowerCase() }));
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo dar el acceso. Inténtalo de nuevo.'));
      setSaving(false);
    }
  }

  return (
    <FormModal
      title="Dar acceso al portal"
      descripcion={`La persona recibirá un correo con un enlace para crear su contraseña y ver los viajes de ${cliente.nombre}.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Dar acceso y enviar enlace"
      saving={saving}
      error={error}
      tamano="sm"
      faltan={faltan}
      alineado
    >
      <div className="form-group">
        <label htmlFor="acceso-portal-nombre">Nombre *</label>
        <input id="acceso-portal-nombre" value={nombre} maxLength={120} placeholder="Ej: Juan Pérez" onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className="form-group">
        <label htmlFor="acceso-portal-correo">Correo *</label>
        <input
          id="acceso-portal-correo" type="email" inputMode="email" value={email} maxLength={254} placeholder="Ej: juan@empresa.com"
          onChange={(e) => setEmail(e.target.value)}
        />
        <AvisoCampo aviso={avisoCorreo(email)} />
      </div>
    </FormModal>
  );
}

/** El enlace recién generado (al dar acceso o reenviar): para copiarlo y mandarlo por WhatsApp si el correo no salió. */
function EnlaceGenerado({ resultado, alCrear }: { resultado: ResultadoEnlaceAccesoPortal; alCrear: boolean }) {
  const [copiado, setCopiado] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const enviado = resultado.correoEnviado;

  async function copiar() {
    try {
      await navigator.clipboard.writeText(resultado.enlace);
    } catch {
      // Sin permiso para el portapapeles: se selecciona el texto para que la persona lo copie con Ctrl+C.
      campo.current?.select();
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 2000);
  }

  return (
    <div className={enviado ? 'pc-aviso pc-aviso--ok' : 'pc-aviso pc-aviso--ambar'} role="status" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <strong>
        {alCrear ? `Acceso creado para ${resultado.acceso.nombre}.` : `Enlace nuevo para ${resultado.acceso.nombre}.`}{' '}
        {enviado ? `Enviamos el enlace a ${resultado.acceso.email}.` : 'El correo no salió.'}
      </strong>
      {!enviado && (
        <span>
          {resultado.correoMensaje ? `${resultado.correoMensaje} ` : ''}Puedes enviarle el enlace por WhatsApp.
        </span>
      )}
      <div className="pc-enlace">
        <input ref={campo} readOnly value={resultado.enlace} aria-label="Enlace de acceso" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn-secondary" onClick={copiar}>
          {copiado ? <Check size={15} style={{ verticalAlign: '-3px', marginRight: 5 }} aria-hidden="true" /> : <Copy size={15} style={{ verticalAlign: '-3px', marginRight: 5 }} aria-hidden="true" />}
          {copiado ? 'Copiado' : 'Copiar enlace'}
        </button>
      </div>
      <small style={{ opacity: 0.85 }}>
        {resultado.acceso.enlaceVence ? `Vale hasta el ${fechaHoraEC(resultado.acceso.enlaceVence)} y sirve una sola vez. ` : ''}
        Guárdalo ahora: por seguridad no se vuelve a mostrar (puedes generar otro con «Reenviar enlace»).
      </small>
    </div>
  );
}

/**
 * Custodias › Clientes › «Acceso al portal»: las personas de un cliente que pueden entrar al portal de clientes. Quien
 * puede escribir en Operaciones da acceso, reenvía el enlace y activa o desactiva; quien solo ve, consulta la lista.
 * Desactivar cierra sus sesiones al instante.
 */
export default function AccesoPortalModal({
  cliente, puedeEscribir, onClose,
}: {
  cliente: ClienteCustodias;
  puedeEscribir: boolean;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const [accesos, setAccesos] = useState<AccesoPortal[] | null>(null);
  const [error, setError] = useState('');
  const [dando, setDando] = useState(false);
  const [desactivando, setDesactivando] = useState<AccesoPortal | null>(null);
  const [trabajando, setTrabajando] = useState<number | null>(null);
  const [enlace, setEnlace] = useState<{ resultado: ResultadoEnlaceAccesoPortal; alCrear: boolean } | null>(null);
  const empezoEnFondo = useRef(false);

  const cargar = useCallback(() => {
    getAccesosPortal(cliente.id)
      .then((l) => { setAccesos(l); setError(''); })
      .catch((err) => { setAccesos((a) => a ?? []); setError(mensajeDeError(err, 'No se pudo cargar la lista de accesos. Inténtalo de nuevo.')); });
  }, [cliente.id]);
  useEffect(cargar, [cargar]);

  // Escape cierra solo esta ventana: si hay otra encima (dar acceso, confirmar), ésa se encarga.
  const hayEncima = dando || !!desactivando;
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !hayEncima) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, hayEncima]);

  async function reenviar(a: AccesoPortal) {
    setError('');
    setTrabajando(a.id);
    try {
      const r = await reenviarAccesoPortal(cliente.id, a.id);
      setEnlace({ resultado: r, alCrear: false });
      cargar();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo generar el enlace. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(null);
    }
  }

  async function activar(a: AccesoPortal) {
    setError('');
    setTrabajando(a.id);
    try {
      const r = await activarAccesoPortal(cliente.id, a.id);
      showToast(r.estado === 'PENDIENTE'
        ? `${a.nombre} se activó, pero aún no creó su contraseña: usa «Reenviar enlace» para darle uno nuevo.`
        : `${a.nombre} puede volver a entrar al portal.`, 'success');
      cargar();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo activar el acceso. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(null);
    }
  }

  async function confirmarDesactivar() {
    const a = desactivando;
    if (!a) return;
    setDesactivando(null);
    setError('');
    setTrabajando(a.id);
    try {
      await desactivarAccesoPortal(cliente.id, a.id);
      showToast(`${a.nombre} ya no puede entrar al portal. Sus sesiones abiertas se cerraron.`, 'success');
      cargar();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo desactivar el acceso. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(null);
    }
  }

  return (
    <>
      <div
        className="modal-overlay"
        onMouseDown={(e) => { empezoEnFondo.current = e.target === e.currentTarget; }}
        onClick={(e) => { if (empezoEnFondo.current && e.target === e.currentTarget && !hayEncima) onClose(); }}
      >
        <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label={`Acceso al portal de ${cliente.nombre}`}>
          <div className="modal-header">
            <h3>Acceso al portal · {cliente.nombre}</h3>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
          <div className="modal-body">
            <p style={{ margin: 0, color: '#718096', fontSize: '13px' }}>
              Las personas de este cliente con acceso ven en el portal solo sus propios viajes: en curso, historial, fotos, guía y reporte de trazabilidad.
            </p>
            <ErrorBanner mensaje={error} />
            {enlace && <EnlaceGenerado resultado={enlace.resultado} alCrear={enlace.alCrear} />}

            {puedeEscribir ? (
              <div>
                <button type="button" className="auth-btn" style={{ padding: '10px 18px', fontSize: '0.9rem' }} onClick={() => setDando(true)}>
                  <Plus size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />Dar acceso
                </button>
              </div>
            ) : (
              <div className="pc-aviso pc-aviso--info">Estás viendo esta lista en modo solo lectura. Para dar o quitar accesos pide a un administrador de tu empresa que te dé permiso de escritura en Operaciones.</div>
            )}

            {!accesos ? (
              <div className="loading-state" style={{ padding: 24 }}>Cargando accesos…</div>
            ) : accesos.length === 0 ? (
              <div className="empty-state" style={{ padding: '28px 16px' }}>
                <MailPlus size={32} color="#a0aec0" aria-hidden="true" />
                <p style={{ margin: '8px 0 0', fontSize: '0.95rem' }}>
                  Nadie de este cliente tiene acceso al portal todavía.{puedeEscribir ? ' Usa «Dar acceso» para invitar a la primera persona.' : ''}
                </p>
              </div>
            ) : (
              <div className="tasks-table-wrapper">
                <table className="pc-acc-tabla">
                  <thead>
                    <tr><th>Nombre</th><th>Correo</th><th>Estado</th><th>Último ingreso</th>{puedeEscribir && <th><span className="visually-hidden">Acciones</span></th>}</tr>
                  </thead>
                  <tbody>
                    {accesos.map((a) => {
                      const e = ESTADO[a.estado];
                      const ocupado = trabajando === a.id;
                      return (
                        <tr key={a.id} style={{ opacity: a.estado === 'DESACTIVADO' ? 0.7 : 1 }}>
                          <td style={{ fontWeight: 700 }}>{a.nombre}</td>
                          <td style={{ overflowWrap: 'anywhere' }}>{a.email}</td>
                          <td>
                            <span className="status-badge" style={{ background: e.bg, color: e.fg }}>{e.texto}</span>
                            {a.estado === 'PENDIENTE' && a.enlaceVencido && (
                              <div style={{ fontSize: '0.72rem', color: '#975a16', marginTop: 3 }}>Su enlace venció</div>
                            )}
                          </td>
                          <td>{a.ultimoIngresoEn ? fechaHoraEC(a.ultimoIngresoEn) : <span style={{ color: '#a0aec0' }}>Nunca</span>}</td>
                          {puedeEscribir && (
                            <td className="acciones">
                              {a.estado !== 'DESACTIVADO' && (
                                <button
                                  type="button" className="btn-secondary btn-compacto" disabled={ocupado} onClick={() => reenviar(a)}
                                  title={a.estado === 'ACTIVO' ? 'Le envía un enlace para crear una contraseña nueva' : 'Genera un enlace nuevo; el anterior deja de servir'}
                                >
                                  <RotateCw size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} aria-hidden="true" />Reenviar enlace
                                </button>
                              )}
                              {a.estado === 'DESACTIVADO' ? (
                                <button type="button" className="btn-secondary btn-compacto" disabled={ocupado} onClick={() => activar(a)}>
                                  <Power size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} aria-hidden="true" />Activar
                                </button>
                              ) : (
                                <button type="button" className="btn-secondary btn-compacto" style={{ color: '#c53030' }} disabled={ocupado} onClick={() => setDesactivando(a)}>
                                  <Power size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} aria-hidden="true" />Desactivar
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>

      {dando && (
        <DarAccesoModal
          cliente={cliente}
          onClose={() => setDando(false)}
          onCreado={(r) => { setDando(false); setEnlace({ resultado: r, alCrear: true }); cargar(); }}
        />
      )}

      {desactivando && (
        <ConfirmDialog
          title="Desactivar acceso"
          message={`¿Desactivar el acceso de ${desactivando.nombre} (${desactivando.email})? Sus sesiones abiertas se cierran al instante y no podrá volver a entrar hasta que lo actives de nuevo. Sus viajes y documentos no se tocan.`}
          confirmLabel="Sí, desactivar"
          danger
          onConfirm={confirmarDesactivar}
          onCancel={() => setDesactivando(null)}
        />
      )}
    </>
  );
}
