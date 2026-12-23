import { useState } from 'react';
import SelectPropio from './SelectPropio';
import FormModal from '../common/FormModal';
import {
  actualizarClienteContab,
  type CampoCliente, type ClienteFiscal,
} from '../../services/contabilidad.service';
import { TIPO_ID_LABEL, mensajeDe } from '../../utils/facturacion';

/**
 * Completar o corregir los datos FISCALES de un cliente del Directorio desde Contabilidad: identificación, razón social,
 * correo de facturación, contacto, Público/Privado y tipo de negocio. Son los mismos datos que se ven en Ventas, pero aquí
 * solo se pueden cambiar estos (el nombre y el resto de la ficha se editan en Ventas): el servidor ignora cualquier otro campo.
 */
export default function ClienteFiscalModal({
  cliente, campos, onClose, onSaved,
}: {
  cliente: ClienteFiscal;
  campos: CampoCliente[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tipoIdentificacion, setTipoIdentificacion] = useState(cliente.tipoIdentificacion ?? '');
  const [ruc, setRuc] = useState(cliente.ruc ?? '');
  const [razonSocial, setRazonSocial] = useState(cliente.razonSocial ?? '');
  const [emailFacturacion, setEmailFacturacion] = useState(cliente.emailFacturacion ?? '');
  const [email, setEmail] = useState(cliente.email ?? '');
  const [phone, setPhone] = useState(cliente.phone ?? '');
  const [address, setAddress] = useState(cliente.address ?? '');
  const [extra, setExtra] = useState({ sector: cliente.extra?.sector ?? '', tipo_negocio: cliente.extra?.tipo_negocio ?? '' });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const campo = (clave: 'sector' | 'tipo_negocio') => campos.find((c) => c.key === clave);

  async function guardar() {
    setError('');
    // Mismo criterio que el servidor y el SRI: RUC de 13 dígitos y cédula de 10 (sin tipo, se deduce del largo).
    // Solo si se cambió el número o el tipo, para no frenar otra corrección de un cliente antiguo.
    const id = /^[\d\s.-]+$/.test(ruc.trim()) ? ruc.replace(/[\s.-]/g, '') : ruc.trim();
    if (id && (id !== (cliente.ruc ?? '') || tipoIdentificacion !== (cliente.tipoIdentificacion ?? ''))) {
      const tipo = tipoIdentificacion || (id.replace(/\D/g, '').length === 13 ? 'RUC' : 'CEDULA');
      if (tipo === 'RUC' && !/^\d{13}$/.test(id)) { setError('El RUC debe tener 13 dígitos, sin letras ni espacios.'); return; }
      if (tipo === 'CEDULA' && !/^\d{10}$/.test(id)) { setError('La cédula debe tener 10 dígitos, sin letras ni espacios. Si es un RUC, elige el tipo «RUC» (13 dígitos).'); return; }
    }
    setGuardando(true);
    try {
      await actualizarClienteContab(cliente.id, {
        tipoIdentificacion, ruc, razonSocial, emailFacturacion, email, phone, address,
        // Solo se mandan los campos que se pueden elegir (si no cargaron, se deja lo que ya tenía).
        extra: Object.fromEntries((['sector', 'tipo_negocio'] as const).filter((k) => campo(k)).map((k) => [k, extra[k]])),
      });
      onSaved();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudieron guardar los datos. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const lista = (clave: 'sector' | 'tipo_negocio') => {
    const c = campo(clave);
    if (!c) return null;
    const opciones = c.options ?? [];
    // Un valor guardado que ya no está en la lista se conserva a la vista para no perderlo sin querer.
    const fuera = extra[clave] && !opciones.some((o) => o.key === extra[clave]);
    return (
      <div className="form-group">
        <label>{c.label}</label>
        <SelectPropio value={extra[clave]} onChange={(e) => setExtra({ ...extra, [clave]: e.target.value })}>
          <option value="">Sin definir</option>
          {opciones.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          {fuera && <option value={extra[clave]}>{extra[clave]}</option>}
        </SelectPropio>
      </div>
    );
  };

  return (
    <FormModal avisarAlDescartar
      title={`Datos para facturar: ${cliente.name}`}
      descripcion="Los mismos datos que se ven en Ventas. Aquí solo se corrigen los fiscales y de contacto; el nombre y el resto de la ficha se editan en Ventas."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Guardar datos"
      saving={guardando}
      error={error}
      tamano="md"
    >
      <div className="form-row">
        <div className="form-group">
          <label>Tipo de identificación</label>
          <SelectPropio value={tipoIdentificacion} onChange={(e) => setTipoIdentificacion(e.target.value)}>
            <option value="">Elegir...</option>
            {Object.entries(TIPO_ID_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectPropio>
        </div>
        <div className="form-group">
          <label>RUC o cédula</label>
          <input value={ruc} onChange={(e) => setRuc(e.target.value)} maxLength={30} />
        </div>
      </div>
      <div className="form-group">
        <label>Razón social (para facturar)</label>
        <input value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} maxLength={300} placeholder="Si es distinta del nombre" />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Correo de facturación</label>
          <input type="email" value={emailFacturacion} onChange={(e) => setEmailFacturacion(e.target.value)} maxLength={200} placeholder="Donde se envían las facturas" />
        </div>
        <div className="form-group">
          <label>Correo</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Teléfono</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={50} />
        </div>
        <div className="form-group">
          <label>Dirección</label>
          <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} />
        </div>
      </div>
      {(campo('sector') || campo('tipo_negocio')) && (
        <div className="form-row">
          {lista('sector')}
          {lista('tipo_negocio')}
        </div>
      )}
    </FormModal>
  );
}
