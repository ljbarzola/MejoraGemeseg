import { useState } from 'react';
import FormModal from '../../common/FormModal';
import ClienteSelect, { mensajeDeError } from '../ClienteSelect';
import AvisoCampo from '../AvisoCampo';
import { agregarClienteCustodias, type ClienteCustodias } from '../../../services/custodiasClientes.service';
import { irAlCampo } from '../../../utils/irAlCampo';
import { avisoRuc } from '../../../utils/validacionDatos';
import { AvisoRucRepetido, useClienteConRuc } from '../RucRepetido';
import { problemaCorreo, problemaRuc, problemaTelefono } from '../../../utils/validacionCliente';
import { useTocados } from '../useTocados';

type Modo = 'BUSCAR' | 'CREAR';

const FORM_VACIO = { nombre: '', ruc: '', telefono: '', correo: '', direccion: '' };

/**
 * «+ Agregar cliente»: o se busca uno que ya está en el Directorio, o se crea uno nuevo con solo sus datos (sin abrir
 * una oportunidad de venta). Si el nuevo ya existía (mismo RUC o mismo nombre), el servidor usa el que ya está.
 */
export default function AgregarClienteModal({
  onClose, onAgregado,
}: {
  onClose: () => void;
  onAgregado: (cliente: ClienteCustodias, yaExistia: boolean) => void;
}) {
  const [modo, setModo] = useState<Modo>('BUSCAR');
  const [elegido, setElegido] = useState<{ id: number; nombre: string } | null>(null);
  const [textoBuscado, setTextoBuscado] = useState('');
  const [form, setForm] = useState(FORM_VACIO);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { tocar, visto, intentar } = useTocados();

  // Lo que el servidor no deja guardar: se avisa al salir de cada campo.
  const errRuc = problemaRuc(form.ruc);
  const errTel = problemaTelefono(form.telefono);
  const errCorreo = problemaCorreo(form.correo);
  // Si ese RUC ya es de otro cliente se avisa antes de guardar y se ofrece usar el que ya existe.
  const repetido = useClienteConRuc(modo === 'CREAR' ? form.ruc : '', !errRuc);

  // Lo obligatorio que aún está vacío: con algo pendiente el botón queda desactivado y «Falta: …» lleva hasta el campo.
  const faltan = modo === 'BUSCAR'
    ? (elegido ? [] : [{ id: 'agregar-cliente-buscar', etiqueta: 'Cliente' }])
    : [
        ...(form.nombre.trim().length >= 2 ? [] : [{ id: 'agregar-cliente-nombre', etiqueta: 'Nombre o razón social' }]),
        ...(errRuc ? [{ id: 'agregar-cliente-ruc', etiqueta: 'RUC o cédula', tipo: 'revisar' as const }] : []),
        ...(!errRuc && repetido ? [{ id: 'agregar-cliente-ruc', etiqueta: 'RUC (ya existe)', tipo: 'revisar' as const }] : []),
        ...(errTel ? [{ id: 'agregar-cliente-telefono', etiqueta: 'Teléfono', tipo: 'revisar' as const }] : []),
        ...(errCorreo ? [{ id: 'agregar-cliente-correo', etiqueta: 'Correo', tipo: 'revisar' as const }] : []),
      ];
  const conCambios = modo === 'CREAR' ? Object.values(form).some((v) => v.trim()) : !!elegido || textoBuscado.trim().length > 0;

  const cambiar = (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  async function guardar() {
    setError('');
    if (modo === 'BUSCAR' && !elegido) {
      setError('Elige un cliente de la lista de Ventas.');
      irAlCampo('agregar-cliente-buscar');
      return;
    }
    if (modo === 'CREAR' && form.nombre.trim().length < 2) {
      setError('Escribe el nombre del cliente.');
      irAlCampo('agregar-cliente-nombre');
      return;
    }
    setSaving(true);
    try {
      const datos = modo === 'BUSCAR'
        ? { salesClientId: elegido!.id }
        : {
            nombre: form.nombre.trim(),
            ...(form.ruc.trim() ? { ruc: form.ruc.replace(/[\s.-]/g, '') } : {}),
            ...(form.telefono.trim() ? { telefono: form.telefono.trim() } : {}),
            ...(form.correo.trim() ? { correo: form.correo.trim() } : {}),
            ...(form.direccion.trim() ? { direccion: form.direccion.trim() } : {}),
          };
      const r = await agregarClienteCustodias(datos);
      onAgregado(r, modo === 'CREAR' && r.yaExistia);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo agregar el cliente. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  /** «Usar ese cliente»: lo agrega a la lista de Custodias tal como está en el Directorio. */
  async function usarExistente(salesClientId: number) {
    setError('');
    setSaving(true);
    try {
      const r = await agregarClienteCustodias({ salesClientId });
      onAgregado(r, true);
    } catch (err) {
      console.error(err);
      setError(mensajeDeError(err, 'No se pudo agregar el cliente. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  const botonModo = (valor: Modo, texto: string) => (
    <button
      type="button"
      className={modo === valor ? 'auth-btn' : 'btn-secondary'}
      onClick={() => { setModo(valor); setError(''); }}
      style={{ flex: 1 }}
    >
      {texto}
    </button>
  );

  return (
    <FormModal
      title="Agregar cliente"
      descripcion="Elige un cliente que ya está en la lista de clientes de Ventas, o crea uno nuevo con sus datos. Queda en la lista de Custodias y en la lista de clientes de Ventas, sin abrir ninguna venta."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Agregar a la lista"
      saving={saving}
      error={error}
      ancho={560}
      faltan={faltan}
      onIrACampo={intentar}
      conCambios={conCambios}
      alineado
    >
      <div style={{ display: 'flex', gap: 8 }}>
        {botonModo('BUSCAR', 'Buscar en clientes de Ventas')}
        {botonModo('CREAR', 'Crear nuevo')}
      </div>

      {modo === 'BUSCAR' ? (
        <div className="form-group" id="agregar-cliente-buscar">
          <label>Cliente *</label>
          <ClienteSelect
            value={{ id: elegido?.id ?? null, nombre: elegido?.nombre ?? '' }}
            onChange={(c) => setElegido(c ? { id: c.id, nombre: c.name } : null)}
            permitirCrear={false}
            onTexto={setTextoBuscado}
          />
        </div>
      ) : (
        <>
          <div className="form-group">
            <label htmlFor="agregar-cliente-nombre">Nombre o razón social *</label>
            <input id="agregar-cliente-nombre" name="nombre" value={form.nombre} onChange={cambiar} maxLength={160} placeholder="Ej: Exportadora Andina S.A." />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="agregar-cliente-ruc">RUC o cédula</label>
              <input id="agregar-cliente-ruc" name="ruc" value={form.ruc} onChange={cambiar} onBlur={() => tocar('ruc')} maxLength={20} inputMode="numeric" autoComplete="off" placeholder="Ej: 0912345675001" className={errRuc && visto('ruc') ? 'input-error' : undefined} />
              {errRuc && visto('ruc') ? <span className="field-error" role="alert">{errRuc}</span> : <AvisoCampo aviso={!errRuc && !repetido ? avisoRuc(form.ruc) : null} />}
              {!errRuc && repetido && <AvisoRucRepetido cliente={repetido} usando={saving} onUsar={() => { void usarExistente(repetido.id); }} />}
            </div>
            <div className="form-group">
              <label htmlFor="agregar-cliente-telefono">Teléfono</label>
              <input id="agregar-cliente-telefono" name="telefono" value={form.telefono} onChange={cambiar} onBlur={() => tocar('telefono')} maxLength={40} inputMode="tel" placeholder="Ej: 0991234567" className={errTel && visto('telefono') ? 'input-error' : undefined} />
              {errTel && visto('telefono') && <span className="field-error" role="alert">{errTel}</span>}
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="agregar-cliente-correo">Correo</label>
            <input id="agregar-cliente-correo" name="correo" value={form.correo} onChange={cambiar} onBlur={() => tocar('correo')} maxLength={254} inputMode="email" placeholder="Ej: contacto@empresa.com" className={errCorreo && (visto('correo') || form.correo.includes('@')) ? 'input-error' : undefined} />
            {errCorreo && (visto('correo') || form.correo.includes('@')) && <span className="field-error" role="alert">{errCorreo}</span>}
          </div>
          <div className="form-group">
            <label htmlFor="agregar-cliente-direccion">Dirección o ciudad</label>
            <input id="agregar-cliente-direccion" name="direccion" value={form.direccion} onChange={cambiar} maxLength={300} placeholder="Ej: Guayaquil, Av. de las Américas" />
          </div>
          <p style={{ margin: 0, fontSize: '0.78rem', color: '#718096' }}>
            Solo el nombre es obligatorio. Si ya existe un cliente con ese RUC (o con ese nombre, cuando no pones RUC), no se duplica: se usa el que ya está.
          </p>
        </>
      )}
    </FormModal>
  );
}
