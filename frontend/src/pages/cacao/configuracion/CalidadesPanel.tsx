import { useState, useEffect } from 'react';
import { useIrAlPrimerError } from '../irAlPrimerError';
import { Trash2, Pencil, Plus } from 'lucide-react';
import { useTablaCacao } from '../useTablaCacao';
import { getQualities, createQuality, updateQuality, deleteQuality } from '../../../services/cacao.service';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal, { type FaltaFormulario } from '../../../components/common/FormModal';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { apiErrorMessage } from '../utils';
import { usePerm } from '../../../contexts/PermissionsContext';
import { Seccion, Rejilla, Campo, Casilla, Estado } from '../ui';
import { formatNum, formatMoney } from '../utils';
import '../cacao-tablas.css';

const FORM_VACIO = { name: '', humidityDiscount: '', impurityDiscount: '', isFixedPrice: false, fixedPrice: '', minPrice: '', maxPrice: '' };

/** Un número escrito en un campo; vacío o inválido da NaN (un 0 es un valor válido). */
const numero = (t: string) => (t.trim() === '' ? NaN : Number(t));

/**
 * Calidades de cacao de la empresa y sus descuentos. Cada empresa define las suyas: empieza sin
 * ninguna y los porcentajes no traen valores de fábrica.
 */
export default function CalidadesPanel({ puedeEditar }: { puedeEditar: boolean }) {
  useIrAlPrimerError(); // al intentar guardar con errores, la vista va al primer campo con error
  // Los precios de una calidad (fijo y precio normal mín.–máx.) son dinero: solo con el permiso «Cacao · Pagos y cobros».
  const conDinero = usePerm().canWrite('CACAO_PAGOS');
  const [qualities, setQualities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(FORM_VACIO);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<number | null>(null);
  // El servidor solo deja crear, editar y borrar al administrador: quien no puede, no ve esos botones.

  const load = () => {
    setLoading(true);
    getQualities().then(setQualities).catch(() => setError('No se pudieron cargar las calidades.')).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  function resetForm() {
    setForm(FORM_VACIO);
    setEditingId(null);
    setShowForm(false);
    setError('');
  }

  async function handleSubmit() {
    const humedad = numero(form.humidityDiscount);
    const impurezas = numero(form.impurityDiscount);
    const precio = numero(form.fixedPrice);
    if (!form.name.trim()) { setError('El nombre es requerido'); return; }
    if (Number.isNaN(humedad) || humedad < 0 || humedad > 100) { setError('El descuento por humedad debe estar entre 0 y 100'); return; }
    if (Number.isNaN(impurezas) || impurezas < 0 || impurezas > 100) { setError('El descuento por impurezas debe estar entre 0 y 100'); return; }
    if (conDinero && form.isFixedPrice && (Number.isNaN(precio) || precio <= 0)) { setError('Si el precio es fijo, debes indicar el monto'); return; }
    // El rango es opcional: vacío = sin límite. Un 0 no es un límite útil, así que se pide mayor a cero.
    const minimo = numero(form.minPrice);
    const maximo = numero(form.maxPrice);
    if (conDinero && !Number.isNaN(minimo) && minimo <= 0) { setError('El precio mínimo debe ser mayor a cero'); return; }
    if (conDinero && !Number.isNaN(maximo) && maximo <= 0) { setError('El precio máximo debe ser mayor a cero'); return; }
    if (conDinero && !Number.isNaN(minimo) && !Number.isNaN(maximo) && minimo > maximo) { setError('El precio mínimo no puede ser mayor que el máximo'); return; }
    setSaving(true);
    setError('');
    try {
      const data = {
        name: form.name.trim(),
        humidityDiscount: humedad,
        impurityDiscount: impurezas,
        // Sin el permiso de dinero no se mandan precios: la calidad conserva los que ya tenía.
        ...(conDinero
          ? {
              isFixedPrice: form.isFixedPrice,
              fixedPrice: form.isFixedPrice ? precio : null,
              minPrice: Number.isNaN(minimo) ? null : minimo,
              maxPrice: Number.isNaN(maximo) ? null : maximo,
            }
          : {}),
      };
      if (editingId) await updateQuality(editingId, data);
      else await createQuality(data);
      resetForm();
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo guardar la calidad. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  function startEdit(q: any) {
    setForm({
      name: q.name,
      humidityDiscount: String(q.humidityDiscount ?? ''),
      impurityDiscount: String(q.impurityDiscount ?? ''),
      isFixedPrice: !!q.isFixedPrice,
      fixedPrice: q.fixedPrice != null ? String(q.fixedPrice) : '',
      minPrice: q.minPrice != null ? String(q.minPrice) : '',
      maxPrice: q.maxPrice != null ? String(q.maxPrice) : '',
    });
    setEditingId(q.id);
    setShowForm(true);
    setError('');
  }

  async function confirmarEliminar() {
    const id = confirmandoEliminar;
    if (!id) return;
    setConfirmandoEliminar(null);
    try {
      await deleteQuality(id);
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo eliminar la calidad.'));
    }
  }

  const textoRango = (q: any) => `${q.minPrice != null ? formatMoney(q.minPrice) : '—'} a ${q.maxPrice != null ? formatMoney(q.maxPrice) : '—'} / kg`;
  // «Columnas»: cada persona elige qué ve, en qué orden y de qué ancho. Los precios solo salen con el permiso «Cacao · Pagos y cobros».
  const t = useTablaCacao<any>({
    clave: 'calidades',
    filas: qualities,
    idFila: (q) => q.id,
    anchoAcciones: 100,
    principal: { key: 'nombre', ancho: 200, label: 'Nombre', clase: 'tasks-table-title', filtro: { tipo: 'texto', getValue: (q) => q.name }, orden: (q) => q.name, celda: (q) => q.name },
    columnas: [
      {
        key: 'humedad', ancho: 130, anchoExacto: true, derecha: true, label: 'Descuento por humedad',
        ayuda: 'Es un respaldo: solo se usa cuando la entrega no trae medición. Si la báscula midió la humedad, se descuenta exactamente ese porcentaje del peso.',
        filtro: { tipo: 'numero', getValue: (q) => Number(q.humidityDiscount) || 0, formato: (n: number) => `${formatNum(n, 2)} %` }, orden: (q) => Number(q.humidityDiscount) || 0,
        excel: { titulo: 'Descuento por humedad (%)' },
        celda: (q) => (q.humidityDiscount > 0 ? `${formatNum(q.humidityDiscount, 2)} %` : <span className="cc-vacio" title="Si la entrega no trae medición, no se descuenta humedad">Sin descuento</span>),
      },
      {
        key: 'impurezas', ancho: 130, anchoExacto: true, derecha: true, label: 'Descuento por impurezas',
        ayuda: 'Es un respaldo: solo se usa cuando la entrega no trae medición de impurezas.',
        filtro: { tipo: 'numero', getValue: (q) => Number(q.impurityDiscount) || 0, formato: (n: number) => `${formatNum(n, 2)} %` }, orden: (q) => Number(q.impurityDiscount) || 0,
        excel: { titulo: 'Descuento por impurezas (%)' },
        celda: (q) => (q.impurityDiscount > 0 ? `${formatNum(q.impurityDiscount, 2)} %` : <span className="cc-vacio" title="Si la entrega no trae medición, no se descuentan impurezas">Sin descuento</span>),
      },
      ...(conDinero ? [
        {
          key: 'tipoPrecio', ancho: 130, anchoExacto: true, label: 'Tipo de precio',
          ayuda: 'Fijo: siempre el mismo precio. Provisional: se compra con un precio de partida y el definitivo se acuerda después con el proveedor (fijación).',
          filtro: { tipo: 'valores' as const, getValues: (q: any) => (q.isFixedPrice ? 'Fijo' : 'Provisional') }, orden: (q: any) => (q.isFixedPrice ? 'Fijo' : 'Provisional'),
          celda: (q: any) => <Estado tono={q.isFixedPrice ? 'ok' : 'espera'} title={q.isFixedPrice ? 'El precio de esta calidad no cambia' : 'El precio definitivo se acuerda después con el proveedor (fijación)'}>{q.isFixedPrice ? 'Fijo' : 'Provisional'}</Estado>,
        },
        {
          key: 'precioFijo', ancho: 110, anchoExacto: true, derecha: true, label: 'Precio fijo',
          filtro: { tipo: 'numero' as const, getValue: (q: any) => (q.fixedPrice ? Number(q.fixedPrice) : null), formato: (n: number) => formatMoney(n) }, orden: (q: any) => (q.fixedPrice ? Number(q.fixedPrice) : null),
          excel: { titulo: 'Precio fijo ($/kg)' },
          celda: (q: any) => (q.fixedPrice ? `${formatMoney(q.fixedPrice)} / kg` : <span className="cc-vacio">—</span>),
        },
        {
          key: 'rango', ancho: 190, anchoExacto: true, derecha: true, label: 'Precio normal (mín.–máx.)',
          ayuda: 'Solo para calidades con precio provisional. Si una recepción trae un precio fuera de este rango, el sistema pide confirmar antes de registrarla (puede ser un error al escribir).',
          orden: (q: any) => (q.minPrice != null ? Number(q.minPrice) : q.maxPrice != null ? Number(q.maxPrice) : null),
          excel: { titulo: 'Precio normal ($/kg)', valor: (q: any) => (q.minPrice != null || q.maxPrice != null ? textoRango(q) : '') },
          celda: (q: any) => (q.minPrice != null || q.maxPrice != null ? textoRango(q) : <span className="cc-vacio">—</span>),
        },
      ] : []),
    ],
    acciones: puedeEditar ? (q) => (
      <div className="tools-actions-cell">
        <button className="btn-secondary icon-btn" onClick={() => startEdit(q)} title="Editar calidad" aria-label={`Editar la calidad ${q.name}`}><Pencil size={14} /></button>
        <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => setConfirmandoEliminar(q.id)} title="Eliminar calidad" aria-label={`Eliminar la calidad ${q.name}`}><Trash2 size={14} /></button>
      </div>
    ) : undefined,
  });

  // Lo que impide guardar, igual que las validaciones de «Guardar» pero a la vista.
  const faltan: FaltaFormulario[] = [];
  if (!form.name.trim()) faltan.push({ id: 'cal-nombre', etiqueta: 'Nombre' });
  if (form.humidityDiscount.trim() === '') faltan.push({ id: 'cal-humedad', etiqueta: 'Descuento por humedad' });
  if (form.impurityDiscount.trim() === '') faltan.push({ id: 'cal-impurezas', etiqueta: 'Descuento por impurezas' });
  if (conDinero && form.isFixedPrice && form.fixedPrice.trim() === '') faltan.push({ id: 'cal-precio', etiqueta: 'Precio fijo' });

  return (
    <>
      <div className="config-intro">
        <p>
          Al liquidar se descuenta del peso lo que midió la báscula en cada entrega: con 8 % de humedad se restan 8 kg por cada 100 kg, porque la humedad es agua y no se paga como cacao.
          El porcentaje de cada calidad es solo un respaldo, para las entregas que llegan sin medición.
          Estos porcentajes son los de tu empresa: el sistema no trae ninguno de fábrica.
        </p>
        {puedeEditar && <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => { resetForm(); setShowForm(true); }}><Plus size={15} aria-hidden /> Nueva calidad</button>}
      </div>

      {!showForm && <ErrorBanner mensaje={error} />}

      {showForm && (
        <FormModal
          title={editingId ? 'Editar calidad' : 'Nueva calidad'}
          descripcion="Qué se descuenta del peso cuando una entrega de este tipo de cacao llega sin medición de humedad o impurezas. Si la báscula midió, se usa lo medido."
          submitLabel={editingId ? 'Guardar cambios' : 'Crear calidad'}
          saving={saving}
          error={error}
          onClose={resetForm}
          onSubmit={handleSubmit}
          tamano="md"
          className="cc-modal"
          faltan={faltan}
        >
          <Seccion titulo="Calidad">
            <Rejilla>
              <Campo etiqueta="Nombre" htmlFor="cal-nombre" obligatorio ancho={12}>
                <input id="cal-nombre" type="text" maxLength={80} autoComplete="off" placeholder="Ej: CCN-51, Nacional, Orgánico" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Campo>
            </Rejilla>
          </Seccion>

          <Seccion titulo="Descuentos al liquidar">
            <Rejilla>
              <Campo etiqueta="Descuento por humedad (%)" htmlFor="cal-humedad" obligatorio ancho={6} ayuda="Respaldo para entregas sin medición de humedad. Con 0 no se descuenta nada en ese caso.">
                <input id="cal-humedad" type="number" inputMode="decimal" step="0.1" min="0" max="100" value={form.humidityDiscount} onChange={(e) => setForm({ ...form, humidityDiscount: e.target.value })} />
              </Campo>
              <Campo etiqueta="Descuento por impurezas (%)" htmlFor="cal-impurezas" obligatorio ancho={6} ayuda="Respaldo para entregas sin medición de impurezas. Con 0 no se descuenta nada en ese caso.">
                <input id="cal-impurezas" type="number" inputMode="decimal" step="0.1" min="0" max="100" value={form.impurityDiscount} onChange={(e) => setForm({ ...form, impurityDiscount: e.target.value })} />
              </Campo>
            </Rejilla>
          </Seccion>

          {conDinero && (
            <Seccion titulo="Precio">
              <Rejilla>
                <Casilla checked={form.isFixedPrice} onChange={(v) => setForm({ ...form, isFixedPrice: v })} ayuda="Si no, el precio se fija después de recibir el cacao.">
                  Precio fijo (no requiere fijación)
                </Casilla>
                {form.isFixedPrice ? (
                  <Campo etiqueta="Precio fijo ($/kg)" htmlFor="cal-precio" obligatorio ancho={4}>
                    <input id="cal-precio" type="number" inputMode="decimal" step="0.01" min="0" value={form.fixedPrice} onChange={(e) => setForm({ ...form, fixedPrice: e.target.value })} />
                  </Campo>
                ) : (
                  <>
                    <Campo etiqueta="Precio mínimo ($/kg)" htmlFor="cal-min" ancho={4}>
                      <input id="cal-min" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Sin mínimo" value={form.minPrice} onChange={(e) => setForm({ ...form, minPrice: e.target.value })} />
                    </Campo>
                    <Campo etiqueta="Precio máximo ($/kg)" htmlFor="cal-max" ancho={4}>
                      <input id="cal-max" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Sin máximo" value={form.maxPrice} onChange={(e) => setForm({ ...form, maxPrice: e.target.value })} />
                    </Campo>
                    <p className="cc-ayuda cc-c12" style={{ margin: 0 }}>
                      Precio normal (mín.–máx.), opcional: si una recepción trae un precio fuera de este rango, el sistema pide confirmar antes de registrarla, por si fue un error al escribir. Vacío = sin límite.
                    </p>
                  </>
                )}
              </Rejilla>
            </Seccion>
          )}
        </FormModal>
      )}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando calidades...</div>
        ) : qualities.length === 0 ? (
          <div className="empty-state">{puedeEditar ? 'Aún no hay calidades. Crea la primera para poder registrar recepciones.' : 'Aún no hay calidades. Pide a un administrador de tu empresa que las cree para poder registrar recepciones.'}</div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>{t.selectorColumnas}</div>
            {t.tabla}
          </>
        )}
      </div>

      {confirmandoEliminar !== null && (
        <ConfirmDialog
          title="Eliminar calidad"
          message="¿Eliminar esta calidad? Si ya tiene lotes no se podrá eliminar."
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}
    </>
  );
}
