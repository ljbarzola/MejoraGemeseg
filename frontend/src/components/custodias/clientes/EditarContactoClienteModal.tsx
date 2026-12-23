import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import FormModal from '../../common/FormModal';
import { mensajeDeError } from '../ClienteSelect';
import AvisoCampo from '../AvisoCampo';
import {
  editarContactoClienteCustodias,
  type ClienteCustodias,
  type ValorContactoCliente,
} from '../../../services/custodiasClientes.service';
import { irAlCampo } from '../../../utils/irAlCampo';
import { avisoCorreo, avisoRuc, avisoTelefono } from '../../../utils/validacionDatos';
import { problemaCorreo, problemaRuc, problemaTelefono } from '../../../utils/validacionCliente';
import { useTocados } from '../useTocados';
import Selector from '../../common/Selector';

const ETIQUETAS: { valor: string; texto: string }[] = [
  { valor: 'WHATSAPP', texto: 'WhatsApp' },
  { valor: 'CASA', texto: 'Casa' },
  { valor: 'TRABAJO', texto: 'Trabajo' },
  { valor: 'OTRO', texto: 'Otro' },
];

interface ContactoForm {
  /** Solo las personas que ya existían; las nuevas no tienen. */
  id?: number;
  /** Para identificar el campo al saltar al primero con error. */
  clave: number;
  name: string;
  role: string;
  phones: ValorContactoCliente[];
  emails: ValorContactoCliente[];
}

/** Lista de teléfonos o correos de una persona, cada uno con su etiqueta; el aviso ámbar sale bajo el valor dudoso. */
function ListaValores({
  valores, onChange, tipo,
}: {
  valores: ValorContactoCliente[];
  onChange: (v: ValorContactoCliente[]) => void;
  tipo: 'telefono' | 'correo';
}) {
  const nombre = tipo === 'telefono' ? 'teléfono' : 'correo';
  const aviso = tipo === 'telefono' ? avisoTelefono : avisoCorreo;
  const cambiar = (i: number, campo: 'label' | 'value', v: string) =>
    onChange(valores.map((x, idx) => (idx === i ? { ...x, [campo]: v } : x)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {valores.map((v, i) => (
        <div key={i}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <Selector
              value={v.label}
              onChange={(e) => cambiar(i, 'label', e.target.value)}
              style={{ width: 120, flex: '0 0 auto' }}
              aria-label={`Etiqueta del ${nombre}`}
            >
              {ETIQUETAS.map((et) => <option key={et.valor} value={et.valor}>{et.texto}</option>)}
              {!ETIQUETAS.some((et) => et.valor === v.label) && <option value={v.label}>{v.label}</option>}
            </Selector>
            <input
              value={v.value}
              onChange={(e) => cambiar(i, 'value', e.target.value)}
              placeholder={tipo === 'telefono' ? 'Ej: 0991234567' : 'Ej: contacto@empresa.com'}
              maxLength={254}
              aria-label={nombre}
              style={{ flex: 1, minWidth: 0 }}
            />
            <button
              type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }}
              onClick={() => onChange(valores.filter((_, idx) => idx !== i))}
              title={`Quitar este ${nombre}`} aria-label={`Quitar este ${nombre}`}
            >
              <Trash2 size={14} />
            </button>
          </div>
          <AvisoCampo aviso={aviso(v.value)} />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...valores, { label: 'TRABAJO', value: '' }])}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#2b6cb0', fontSize: 12.5, padding: 0, display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
      >
        <Plus size={13} /> Agregar {nombre}
      </button>
    </div>
  );
}

/**
 * «Editar contacto»: solo los datos para comunicarse con el cliente (teléfono, correo, dirección y sus personas de
 * contacto). El nombre y el RUC los mantiene Ventas y no se cambian aquí. Es el mismo registro del Directorio, así que
 * Ventas ve lo que se cambie. Los teléfonos y correos dudosos avisan en ámbar pero no impiden guardar.
 */
export default function EditarContactoClienteModal({
  cliente, onClose, onGuardado,
}: {
  cliente: ClienteCustodias;
  onClose: () => void;
  onGuardado: (cliente: ClienteCustodias) => void;
}) {
  const [ruc, setRuc] = useState(cliente.ruc ?? '');
  const { tocar, visto, intentar } = useTocados();
  const [telefono, setTelefono] = useState(cliente.telefono ?? '');
  const [correo, setCorreo] = useState(cliente.correo ?? '');
  const [direccion, setDireccion] = useState(cliente.direccion ?? '');
  const [siguienteClave, setSiguienteClave] = useState(cliente.contactos.length);
  const [contactos, setContactos] = useState<ContactoForm[]>(() =>
    cliente.contactos.map((c, i) => ({ id: c.id, clave: i, name: c.name, role: c.role ?? '', phones: c.phones, emails: c.emails })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const cambiarContacto = (clave: number, cambio: Partial<ContactoForm>) =>
    setContactos((lista) => lista.map((c) => (c.clave === clave ? { ...c, ...cambio } : c)));

  const agregarContacto = () => {
    setContactos((lista) => [...lista, { clave: siguienteClave, name: '', role: '', phones: [], emails: [] }]);
    setSiguienteClave((n) => n + 1);
  };

  // Solo se revisa lo que CAMBIÓ: un dato viejo mal escrito no impide guardar los demás campos (el servidor hace lo mismo).
  const cambioRuc = ruc.trim() !== (cliente.ruc ?? '').trim();
  const errRuc = cambioRuc ? (ruc.trim() ? problemaRuc(ruc) : 'Escribe el RUC o la cédula del cliente.') : null;
  const errTel = telefono.trim() !== (cliente.telefono ?? '').trim() ? problemaTelefono(telefono) : null;
  const errCorreo = correo.trim() !== (cliente.correo ?? '').trim() ? problemaCorreo(correo) : null;
  const rucViejoMalo = !cambioRuc ? problemaRuc(cliente.ruc ?? '') : null;
  const conCambios = cambioRuc || telefono !== (cliente.telefono ?? '') || correo !== (cliente.correo ?? '') || direccion !== (cliente.direccion ?? '')
    || contactos.length !== cliente.contactos.length || JSON.stringify(contactos.map((c) => [c.name, c.role, c.phones, c.emails]))
      !== JSON.stringify(cliente.contactos.map((c) => [c.name, c.role ?? '', c.phones, c.emails]));

  // Cada persona de contacto necesita un nombre: mientras falte alguno el botón queda desactivado.
  const faltan = [
    ...(errRuc ? [{ id: 'cliente-ruc', etiqueta: 'RUC o cédula', tipo: 'revisar' as const }] : []),
    ...(errTel ? [{ id: 'cliente-telefono', etiqueta: 'Teléfono', tipo: 'revisar' as const }] : []),
    ...(errCorreo ? [{ id: 'cliente-correo', etiqueta: 'Correo', tipo: 'revisar' as const }] : []),
  ].concat(contactos
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !c.name.trim())
    .map(({ c, i }) => ({
      id: `contacto-cliente-nombre-${c.clave}`,
      etiqueta: contactos.length > 1 ? `Nombre de la persona ${i + 1}` : 'Nombre de la persona',
    })) as any[]);

  async function guardar() {
    setError('');
    // Cada persona de contacto necesita nombre: se salta al primer campo que falta.
    const sinNombre = contactos.find((c) => !c.name.trim());
    if (sinNombre) {
      setError('Cada persona de contacto necesita un nombre.');
      irAlCampo(`contacto-cliente-nombre-${sinNombre.clave}`);
      return;
    }
    setSaving(true);
    try {
      const actualizado = await editarContactoClienteCustodias(cliente.id, {
        ...(cambioRuc ? { ruc: ruc.replace(/[\s.-]/g, '') } : {}),
        telefono: telefono.trim(),
        correo: correo.trim(),
        direccion: direccion.trim(),
        contactos: contactos.map((c) => ({
          ...(c.id ? { id: c.id } : {}),
          name: c.name.trim(),
          role: c.role.trim(),
          phones: c.phones.filter((p) => p.value.trim()).map((p) => ({ label: p.label, value: p.value.trim() })),
          emails: c.emails.filter((e) => e.value.trim()).map((e) => ({ label: e.label, value: e.value.trim() })),
        })),
      });
      onGuardado(actualizado);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo guardar el contacto. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={`Editar contacto de ${cliente.nombre}`}
      descripcion="Los datos para comunicarse con el cliente y su RUC o cédula, por si hay que corregirlo. El nombre lo mantiene Ventas. Lo que cambies aquí también se ve en la lista de clientes de Ventas."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Guardar contacto"
      saving={saving}
      error={error}
      tamano="md"
      faltan={faltan}
      onIrACampo={intentar}
      conCambios={conCambios}
      alineado
    >
      <div className="form-group">
        <label htmlFor="cliente-ruc">RUC o cédula</label>
        <input
          id="cliente-ruc" value={ruc} onChange={(e) => setRuc(e.target.value)} onBlur={() => tocar('ruc')} maxLength={20}
          inputMode="numeric" autoComplete="off" placeholder="Ej: 0912345675001" className={errRuc && visto('ruc') ? 'input-error' : undefined}
        />
        {errRuc && visto('ruc')
          ? <span className="field-error" role="alert">{errRuc}</span>
          : <AvisoCampo aviso={rucViejoMalo ? `El RUC guardado no es válido (${rucViejoMalo}) Corrígelo aquí.` : (!errRuc && cambioRuc ? avisoRuc(ruc) : null)} />}
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cliente-telefono">Teléfono de la empresa</label>
          <input id="cliente-telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)} onBlur={() => tocar('telefono')} maxLength={40} inputMode="tel" placeholder="Ej: 042345678" className={errTel && visto('telefono') ? 'input-error' : undefined} />
          {errTel && visto('telefono') ? <span className="field-error" role="alert">{errTel}</span> : <AvisoCampo aviso={!errTel ? avisoTelefono(telefono) : null} />}
        </div>
        <div className="form-group">
          <label htmlFor="cliente-correo">Correo de la empresa</label>
          <input id="cliente-correo" value={correo} onChange={(e) => setCorreo(e.target.value)} onBlur={() => tocar('correo')} maxLength={254} inputMode="email" placeholder="Ej: contacto@empresa.com" className={errCorreo && visto('correo') ? 'input-error' : undefined} />
          {errCorreo && visto('correo') ? <span className="field-error" role="alert">{errCorreo}</span> : <AvisoCampo aviso={!errCorreo ? avisoCorreo(correo) : null} />}
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="cliente-direccion">Dirección o ciudad</label>
        <input id="cliente-direccion" value={direccion} onChange={(e) => setDireccion(e.target.value)} maxLength={300} placeholder="Ej: Guayaquil, Av. 9 de Octubre" />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
        <h4 style={{ margin: 0, fontSize: '0.92rem', flex: 1 }}>Personas de contacto</h4>
        <button type="button" className="btn-secondary btn-compacto" onClick={agregarContacto}>
          <Plus size={14} /> Agregar persona
        </button>
      </div>
      {contactos.length === 0 && (
        <p style={{ margin: 0, fontSize: '0.82rem', color: '#a0aec0' }}>Todavía no hay personas de contacto. Agrega a quien atiende a Custodias.</p>
      )}
      {contactos.map((c) => (
        <div key={c.clave} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, background: '#f7fafc', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor={`contacto-cliente-nombre-${c.clave}`}>Nombre *</label>
              <input
                id={`contacto-cliente-nombre-${c.clave}`} value={c.name} maxLength={150} placeholder="Ej: Juan Pérez"
                onChange={(e) => cambiarContacto(c.clave, { name: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label htmlFor={`contacto-cliente-cargo-${c.clave}`}>Cargo</label>
              <input
                id={`contacto-cliente-cargo-${c.clave}`} value={c.role} maxLength={100} placeholder="Ej: Jefe de Seguridad"
                onChange={(e) => cambiarContacto(c.clave, { role: e.target.value })}
              />
            </div>
          </div>
          <div className="form-group">
            <label>Teléfonos</label>
            <ListaValores tipo="telefono" valores={c.phones} onChange={(v) => cambiarContacto(c.clave, { phones: v })} />
          </div>
          <div className="form-group">
            <label>Correos</label>
            <ListaValores tipo="correo" valores={c.emails} onChange={(v) => cambiarContacto(c.clave, { emails: v })} />
          </div>
          {!c.id && (
            <button
              type="button" className="btn-secondary btn-compacto" style={{ alignSelf: 'flex-end', color: '#c53030' }}
              onClick={() => setContactos((lista) => lista.filter((x) => x.clave !== c.clave))}
            >
              <Trash2 size={13} /> Quitar esta persona
            </button>
          )}
        </div>
      ))}
    </FormModal>
  );
}
