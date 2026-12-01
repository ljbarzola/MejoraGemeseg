import { useCallback, useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClienteFormModal from '../ventas/ClienteFormModal';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { actualizarClienteContab, getClienteContab, type PorFacturar } from '../../services/contabilidad.service';
import { getSalesClientFields, type SalesClient, type SalesClientField } from '../../services/ventas.service';
import { TIPO_ID_LABEL, mensajeDe, textoDia } from '../../utils/facturacion';

/**
 * Detalle de una oportunidad ganada que espera factura: lo que se vendió y los datos del cliente. Esos datos (RUC, razón
 * social, correo de facturación, público/privado, tipo de negocio…) son LOS MISMOS de la ficha de Ventas: Contabilidad
 * los completa o corrige aquí y se ven en los dos lados. Desde aquí también se crea el borrador.
 */
export default function OportunidadFacturarModal({
  oportunidad, puedeEscribir, onClose, onCambio, onCrear, onVerBorrador,
}: {
  oportunidad: PorFacturar;
  puedeEscribir: boolean;
  onClose: () => void;
  /** Se guardaron datos del cliente: la lista se recarga. */
  onCambio: () => void;
  onCrear: (p: PorFacturar) => void;
  onVerBorrador: (facturaId: number) => void;
}) {
  const [cliente, setCliente] = useState<SalesClient | null>(null);
  const [campos, setCampos] = useState<SalesClientField[]>([]);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState(false);

  const cargar = useCallback(() => {
    if (!oportunidad.salesClientId) return;
    Promise.all([getClienteContab(oportunidad.salesClientId), getSalesClientFields().catch(() => [] as SalesClientField[])])
      .then(([c, f]) => { setCliente(c); setCampos(f); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los datos del cliente. Inténtalo de nuevo.')));
  }, [oportunidad.salesClientId]);
  useEffect(cargar, [cargar]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editando) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, editando]);

  const extra = (cliente?.extra ?? {}) as Record<string, string>;
  // Campos configurables que ya tienen valor (Público/Privado, Tipo de negocio…). Los de servicio son de la oportunidad, no del cliente.
  const camposConValor = campos.filter((f) => !f.key.startsWith('servicio') && !f.key.startsWith('subservicio') && extra[f.key]);
  const opcionDe = (f: SalesClientField, v: string) => f.options?.find((o) => o.key === v)?.label ?? v;
  const falta = (v?: string | null) => !v || !v.trim();

  const dato = (titulo: string, valor: string | null | undefined, aviso?: string) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: '#718096', textTransform: 'uppercase' }}>{titulo}</div>
      {falta(valor)
        ? <div style={{ fontSize: 14, color: '#b7791f' }}>{aviso ?? 'Falta completarlo'}</div>
        : <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{valor}</div>}
    </div>
  );

  const faltanFiscales = !!cliente && (falta(cliente.ruc) || falta(cliente.razonSocial) || falta(cliente.emailFacturacion));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Detalle de la oportunidad" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{oportunidad.nombre}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <ErrorBanner mensaje={error} />

          <section>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#718096', textTransform: 'uppercase', marginBottom: 8 }}>Venta</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14 }}>
              {dato('Cliente', oportunidad.clienteNombre)}
              {dato('Monto en Ventas', oportunidad.monto > 0 ? dinero(oportunidad.monto) : '', 'Sin monto')}
              {dato('Ganada el', textoDia(oportunidad.ganadaEn))}
              {dato('Cotización', oportunidad.tieneCotizacion ? 'Aceptada' : '', 'Sin cotización: las líneas se escriben a mano')}
            </div>
          </section>

          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#718096', textTransform: 'uppercase' }}>Datos del cliente (los mismos de Ventas)</div>
              {puedeEscribir && cliente && (
                <button type="button" className="btn-secondary" onClick={() => setEditando(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', fontSize: 13 }}>
                  <Pencil size={14} /> Editar datos
                </button>
              )}
            </div>
            {!oportunidad.salesClientId ? (
              <p style={{ margin: 0, color: '#718096', fontSize: 14 }}>Esta oportunidad no tiene un cliente del Directorio.</p>
            ) : !cliente ? (
              <p style={{ margin: 0, color: '#718096', fontSize: 14 }}>Cargando datos del cliente...</p>
            ) : (
              <>
                {faltanFiscales && (
                  <div className="dash-aviso" role="status" style={{ marginBottom: 12 }}>
                    <span><strong>Faltan datos para facturar.</strong> Completa el RUC o cédula, la razón social y el correo de facturación con «Editar datos».</span>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
                  {dato('Tipo de identificación', cliente.tipoIdentificacion ? TIPO_ID_LABEL[cliente.tipoIdentificacion as keyof typeof TIPO_ID_LABEL] ?? cliente.tipoIdentificacion : '')}
                  {dato('RUC / cédula', cliente.ruc)}
                  {dato('Razón social', cliente.razonSocial)}
                  {dato('Correo de facturación', cliente.emailFacturacion)}
                  {dato('Correo', cliente.email, 'Sin correo')}
                  {dato('Teléfono', cliente.phone, 'Sin teléfono')}
                  {dato('Dirección', cliente.address, 'Sin dirección')}
                  {camposConValor.map((f) => <div key={f.key}>{dato(f.label, opcionDe(f, extra[f.key]))}</div>)}
                </div>
              </>
            )}
          </section>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          {puedeEscribir && (oportunidad.facturaBorradorId ? (
            <button type="button" className="auth-btn" onClick={() => { onClose(); onVerBorrador(oportunidad.facturaBorradorId!); }}>Ver borrador</button>
          ) : (
            <button type="button" className="auth-btn" onClick={() => { onClose(); onCrear(oportunidad); }}>
              {oportunidad.tieneCotizacion ? 'Crear borrador' : 'Crear factura'}
            </button>
          ))}
        </div>
      </div>

      {editando && cliente && (
        <ClienteFormModal
          client={cliente}
          fields={campos}
          guardar={actualizarClienteContab}
          onClose={() => setEditando(false)}
          onSaved={() => { setEditando(false); cargar(); onCambio(); }}
        />
      )}
    </div>
  );
}
