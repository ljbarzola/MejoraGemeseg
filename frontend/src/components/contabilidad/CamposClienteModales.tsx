import { useRef, useState } from 'react';
import { limpiarCambiosEn } from '../../utils/cierreDeModales';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Trash2, Undo2 } from 'lucide-react';
import FormModal from '../common/FormModal';
import DateInput from '../common/DateInput';
import SelectPropio from './SelectPropio';
import { mensajeDe } from '../../utils/facturacion';
import {
  crearCampoPropio, editarCampoPropio, guardarValoresCliente, ordenarCamposPropios, quitarCampoPropio, restaurarCampoPropio,
  TIPO_CAMPO_LABEL, type CampoPropio, type CamposClientes, type TipoCampo,
} from '../../services/contabilidad-clientes-campos.service';

const VACIO = { id: 0, nombre: '', tipo: 'TEXTO' as TipoCampo, opciones: '', obligatorio: false };

/** «Campos» de la pantalla Clientes: Contabilidad crea, ordena, oculta o quita sus propios datos para todos los clientes. */
export function CamposClientesModal({ campos, onCambio, onClose }: { campos: CampoPropio[]; onCambio: (d: CamposClientes) => void; onClose: () => void }) {
  const [form, setForm] = useState(VACIO);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const marca = useRef<HTMLDivElement>(null);
  const activos = campos.filter((c) => !c.eliminado);
  const quitados = campos.filter((c) => c.eliminado);

  async function hacer(accion: () => Promise<CamposClientes>, despues?: () => void) {
    setError('');
    setOcupado(true);
    try {
      onCambio(await accion());
      // Ya quedó guardado: cerrar no debe preguntar «¿Descartar lo que escribiste?».
      limpiarCambiosEn(marca.current);
      despues?.();
    } catch (e) {
      console.error(e);
      setError(mensajeDe(e, 'No se pudo guardar el campo. Inténtalo de nuevo.'));
    } finally {
      setOcupado(false);
    }
  }
  const guardar = () => {
    if (form.nombre.trim().length < 2) { setError('Escribe el nombre del campo.'); return; }
    const datos = { nombre: form.nombre.trim(), tipo: form.tipo, opciones: form.opciones.split('\n').map((o) => o.trim()).filter(Boolean), obligatorio: form.obligatorio };
    void hacer(() => (form.id ? editarCampoPropio(form.id, datos) : crearCampoPropio(datos)), () => setForm(VACIO));
  };
  const mover = (i: number, paso: number) => {
    const ids = activos.map((c) => c.id);
    [ids[i], ids[i + paso]] = [ids[i + paso], ids[i]];
    void hacer(() => ordenarCamposPropios(ids));
  };
  const boton = (etiqueta: string, icono: React.ReactNode, alPulsar: () => void, desactivado = false) => (
    <button type="button" className="btn-secondary" title={etiqueta} aria-label={etiqueta} disabled={ocupado || desactivado} onClick={alPulsar} style={{ padding: '4px 8px', display: 'inline-flex' }}>{icono}</button>
  );

  return (
    <FormModal title="Campos de Contabilidad" descripcion="Datos tuyos para todos los clientes. Se llenan en la ficha de cada uno y Ventas no los ve."
      onClose={onClose} onSubmit={guardar} submitLabel={form.id ? 'Guardar campo' : 'Agregar campo'} saving={ocupado} error={error} cancelarTexto="Cerrar" tamano="md">
      <div ref={marca} hidden />
      {activos.length === 0 && <p style={{ margin: 0, fontSize: 13, color: '#718096' }}>Todavía no hay campos. Ejemplos: «Código contable», «Días de crédito», «Contacto de pagos».</p>}
      {activos.map((c, i) => (
        <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 10px', border: '1px solid #e2e8f0', borderRadius: 8 }}>
          <span style={{ flex: '1 1 180px', fontSize: 13, opacity: c.visible ? 1 : 0.55 }}>
            <strong>{c.nombre}</strong> · {TIPO_CAMPO_LABEL[c.tipo]}{c.obligatorio ? ' · obligatorio' : ''}{c.visible ? '' : ' · oculto'}
          </span>
          {boton(`Subir ${c.nombre}`, <ArrowUp size={14} />, () => mover(i, -1), i === 0)}
          {boton(`Bajar ${c.nombre}`, <ArrowDown size={14} />, () => mover(i, 1), i === activos.length - 1)}
          {boton(`Editar ${c.nombre}`, <Pencil size={14} />, () => setForm({ id: c.id, nombre: c.nombre, tipo: c.tipo, opciones: c.opciones.join('\n'), obligatorio: c.obligatorio }))}
          {boton(c.visible ? `Ocultar ${c.nombre}` : `Mostrar ${c.nombre}`, c.visible ? <EyeOff size={14} /> : <Eye size={14} />, () => void hacer(() => editarCampoPropio(c.id, { visible: !c.visible })))}
          {boton(`Quitar ${c.nombre}`, <Trash2 size={14} />, () => void hacer(() => quitarCampoPropio(c.id)))}
        </div>
      ))}
      {quitados.map((c) => (
        <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#718096' }}>
          <span>Quitaste «{c.nombre}». Lo escrito se conserva.</span>
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => void hacer(() => restaurarCampoPropio(c.id))} style={{ padding: '3px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            <Undo2 size={13} /> Deshacer
          </button>
        </div>
      ))}
      <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
        <strong style={{ fontSize: 13 }}>{form.id ? 'Editar campo' : 'Nuevo campo'}</strong>
        {!!form.id && <button type="button" className="btn-secondary" onClick={() => setForm(VACIO)} style={{ marginLeft: 8, padding: '2px 10px', fontSize: 12 }}>Cancelar edición</button>}
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cc-nombre">Nombre</label>
          <input id="cc-nombre" value={form.nombre} maxLength={60} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej: Código contable" />
        </div>
        <div className="form-group">
          <label>Tipo de dato</label>
          <SelectPropio value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoCampo })}>
            {Object.entries(TIPO_CAMPO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectPropio>
        </div>
      </div>
      {form.tipo === 'LISTA' && (
        <div className="form-group">
          <label htmlFor="cc-opciones">Opciones (una por línea)</label>
          <textarea id="cc-opciones" rows={4} value={form.opciones} onChange={(e) => setForm({ ...form, opciones: e.target.value })} />
        </div>
      )}
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
        <input type="checkbox" checked={form.obligatorio} onChange={(e) => setForm({ ...form, obligatorio: e.target.checked })} />
        Obligatorio al llenar la ficha
      </label>
    </FormModal>
  );
}

/** Llenar los datos propios de un cliente. */
export function ValoresClienteModal({ cliente, campos, valores, onGuardado, onClose }: {
  cliente: { id: number; name: string }; campos: CampoPropio[]; valores: Record<number, string>;
  onGuardado: (d: CamposClientes) => void; onClose: () => void;
}) {
  const [datos, setDatos] = useState<Record<number, string>>(() => Object.fromEntries(campos.map((c) => [c.id, valores[c.id] ?? ''])));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      onGuardado(await guardarValoresCliente(cliente.id, datos));
    } catch (e) {
      console.error(e);
      setError(mensajeDe(e, 'No se pudieron guardar los datos. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar title={`Datos de Contabilidad: ${cliente.name}`} descripcion="Solo los ve Contabilidad."
      onClose={onClose} onSubmit={guardar} submitLabel="Guardar datos" saving={guardando} error={error} tamano="md">
      {campos.map((c) => {
        const valor = datos[c.id] ?? '';
        const poner = (v: string) => setDatos((d) => ({ ...d, [c.id]: v }));
        const opciones = c.tipo === 'SI_NO' ? ['Sí', 'No'] : c.opciones;
        return (
          <div key={c.id} className="form-group">
            <label htmlFor={`cv-${c.id}`}>{c.nombre}{c.obligatorio ? ' *' : ''}</label>
            {c.tipo === 'FECHA' ? <DateInput value={valor} onChange={poner} />
              : c.tipo === 'LISTA' || c.tipo === 'SI_NO' ? (
                <SelectPropio value={valor} onChange={(e) => poner(e.target.value)}>
                  <option value="">Sin definir</option>
                  {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
                  {valor && !opciones.includes(valor) && <option value={valor}>{valor}</option>}
                </SelectPropio>
              ) : <input id={`cv-${c.id}`} value={valor} maxLength={500} inputMode={c.tipo === 'NUMERO' ? 'decimal' : undefined} onChange={(e) => poner(e.target.value)} />}
          </div>
        );
      })}
    </FormModal>
  );
}
