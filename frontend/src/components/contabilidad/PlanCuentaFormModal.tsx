import { useMemo, useState } from 'react';
import SelectPropio from './SelectPropio';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import BuscadorSelect from '../common/BuscadorSelect';
import { crearCuenta, editarCuenta, type Cuenta, type PlanCuentas, type TipoCuenta } from '../../services/contabilidad-plan.service';
import { mensajeDe } from '../../utils/facturacion';

/** Código que se propone dentro de un grupo: el del grupo + el siguiente número libre con el mismo ancho que sus hermanas. */
export function siguienteCodigo(padre: Cuenta | null, cuentas: Cuenta[]): string {
  const hermanas = cuentas.filter((c) => (c.padreId ?? null) === (padre?.id ?? null));
  const ultimo = [...hermanas].map((c) => c.codigo).sort().pop();
  const prefijo = padre ? `${padre.codigo}.` : '';
  const cola = ultimo ? ultimo.slice(prefijo.length) : '';
  const n = /^\d+$/.test(cola) ? Number(cola) + 1 : hermanas.length + 1;
  const ancho = /^\d+$/.test(cola) ? cola.length : 2;
  return `${prefijo}${String(n).padStart(ancho, '0')}`;
}

/**
 * Crear o editar una cuenta del plan. La cuenta padre se elige entre los grupos activos; el tipo lo manda el padre (solo
 * se elige en una cuenta de primer nivel). «De movimiento» = la que recibe gastos; «Grupo» = solo agrupa otras cuentas.
 */
export default function PlanCuentaFormModal({
  plan, cuenta, padreInicial, onClose, onGuardado,
}: {
  plan: PlanCuentas;
  /** Edición: la cuenta; sin ella se crea una nueva. */
  cuenta?: Cuenta | null;
  /** Alta desde «Agregar cuenta dentro»: el grupo donde va. */
  padreInicial?: Cuenta | null;
  onClose: () => void;
  onGuardado: (c: Cuenta | null, creada: boolean) => void;
}) {
  const [padreId, setPadreId] = useState<number | null>(cuenta ? cuenta.padreId : padreInicial?.id ?? null);
  const padre = plan.cuentas.find((c) => c.id === padreId) ?? null;
  const [codigo, setCodigo] = useState(cuenta?.codigo ?? (padreInicial ? siguienteCodigo(padreInicial, plan.cuentas) : ''));
  const [nombre, setNombre] = useState(cuenta?.nombre ?? '');
  const [tipoPropio, setTipoPropio] = useState<TipoCuenta | ''>(cuenta?.tipo ?? '');
  const [esGrupo, setEsGrupo] = useState(cuenta?.esGrupo ?? false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  const tipo: TipoCuenta | '' = padre ? padre.tipo : tipoPropio;
  const conHijas = (cuenta?.hijas ?? 0) > 0;
  const enUso = (cuenta?.categorias ?? 0) > 0;

  // Lo que se puede elegir como padre: grupos activos, sin la propia cuenta ni lo que cuelga de ella.
  const opcionesPadre = useMemo(() => {
    const dentro = new Set<number>();
    if (cuenta) {
      dentro.add(cuenta.id);
      for (let cambio = true; cambio;) {
        cambio = false;
        for (const c of plan.cuentas) if (c.padreId && dentro.has(c.padreId) && !dentro.has(c.id)) { dentro.add(c.id); cambio = true; }
      }
    }
    return plan.cuentas.filter((c) => c.esGrupo && c.activa && !dentro.has(c.id))
      .map((c) => ({ value: c.id, label: `${c.codigo}  ${c.nombre}`, detalle: c.tipoEtiqueta }));
  }, [plan.cuentas, cuenta]);

  const faltan: FaltaFormulario[] = [];
  if (!codigo.trim()) faltan.push({ id: 'plan-codigo', etiqueta: 'Código' });
  if (!nombre.trim()) faltan.push({ id: 'plan-nombre', etiqueta: 'Nombre' });
  if (!tipo) faltan.push({ id: 'plan-tipo', etiqueta: 'Tipo' });
  const codigoMalo = codigo.trim() !== '' && !/^[0-9A-Za-z][0-9A-Za-z.-]*$/.test(codigo.trim());
  if (codigoMalo) faltan.push({ id: 'plan-codigo', etiqueta: 'Código (solo números, letras, puntos y guiones)', tipo: 'revisar' });

  async function guardar() {
    setIntentado(true);
    if (faltan.length) return;
    setGuardando(true);
    setError('');
    try {
      const datos = { emisorId: plan.empresa.id, codigo: codigo.trim(), nombre: nombre.trim(), tipo: tipo || undefined, padreId, esGrupo };
      const r = cuenta ? await editarCuenta(cuenta.id, datos) : await crearCuenta(datos);
      onGuardado(r, !cuenta);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar la cuenta. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title={cuenta ? 'Editar cuenta' : padreInicial ? `Nueva cuenta dentro de ${padreInicial.codigo}` : 'Nueva cuenta'}
      descripcion={`Plan de cuentas de ${plan.empresa.nombre}.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={cuenta ? 'Guardar cambios' : 'Crear cuenta'}
      saving={guardando}
      error={error}
      faltan={intentado ? faltan : []}
      tamano="sm"
      alineado
    >
      <div className="form-group">
        <label htmlFor="plan-padre">Cuenta padre</label>
        <BuscadorSelect id="plan-padre" value={padreId ?? ''} options={opcionesPadre} vacio="Ninguna (cuenta de primer nivel)" placeholder="Buscar por código o nombre…"
          onChange={(v) => {
            const id = v === '' ? null : Number(v);
            setPadreId(id);
            if (!cuenta && id) {
              const p = plan.cuentas.find((c) => c.id === id) ?? null;
              if (p && (!codigo.trim() || /^[0-9.]+$/.test(codigo))) setCodigo(siguienteCodigo(p, plan.cuentas));
            }
          }} />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="plan-codigo">Código *</label>
          <input id="plan-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value)} maxLength={30} placeholder="5.01.02.09.02" style={{ fontFamily: 'monospace' }}
            className={intentado && (!codigo.trim() || codigoMalo) ? 'gasto-campo-error' : undefined} autoComplete="off" />
        </div>
        <div className="form-group">
          <label htmlFor="plan-tipo">Tipo *</label>
          <SelectPropio id="plan-tipo" value={tipo} disabled={!!padre || conHijas} onChange={(e) => setTipoPropio(e.target.value as TipoCuenta)}
            className={intentado && !tipo ? 'gasto-campo-error' : undefined}>
            <option value="">Elige el tipo…</option>
            {plan.tipos.map((t) => <option key={t.clave} value={t.clave}>{t.etiqueta}</option>)}
          </SelectPropio>
          {padre && <p className="gasto-ayuda">Es el de su cuenta padre.</p>}
          {!padre && conHijas && <p className="gasto-ayuda">Tiene cuentas dentro: no se le puede cambiar el tipo.</p>}
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="plan-nombre">Nombre *</label>
        <input id="plan-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={160} autoComplete="off"
          className={intentado && !nombre.trim() ? 'gasto-campo-error' : undefined} />
      </div>
      <div className="form-group">
        <label>Función de la cuenta</label>
        <div style={{ display: 'grid', gap: 6 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}>
            <input type="radio" name="plan-funcion" checked={!esGrupo} disabled={conHijas} onChange={() => setEsGrupo(false)} style={{ marginTop: 3 }} />
            <span><strong>De movimiento</strong><br /><span className="gasto-ayuda">Recibe los gastos y registros. No puede tener cuentas dentro.</span></span>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}>
            <input type="radio" name="plan-funcion" checked={esGrupo} disabled={enUso} onChange={() => setEsGrupo(true)} style={{ marginTop: 3 }} />
            <span><strong>Grupo</strong><br /><span className="gasto-ayuda">Solo agrupa otras cuentas; no recibe gastos.</span></span>
          </label>
        </div>
        {conHijas && <p className="gasto-ayuda">Tiene cuentas dentro: tiene que seguir siendo un grupo.</p>}
        {enUso && <p className="gasto-ayuda">La usa una categoría de gasto: tiene que seguir siendo de movimiento.</p>}
      </div>
    </FormModal>
  );
}
