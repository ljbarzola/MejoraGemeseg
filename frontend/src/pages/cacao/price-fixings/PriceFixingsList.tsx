import { useState, useEffect } from 'react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getPriceFixings, createPriceFixing, fixPrice, voidPriceFixing, getLots, getCacaoConfig, updateCacaoConfig } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import FormModal from '../../../components/common/FormModal';
import { formatDateEc, formatNum, formatKg, apiErrorMessage } from '../utils';
import type { FaltaFormulario } from '../../../components/common/FormModal';
import DateInput from '../../../components/common/DateInput';
import { useTablaCacao } from '../useTablaCacao';
import MotivoDialog from '../MotivoDialog';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import ErrorBanner from '../../../components/common/ErrorBanner';
import SelectorCacao from '../SelectorCacao';
import { Plus, Pencil } from 'lucide-react';
import { Seccion, Rejilla, Campo, Calculado, Codigo, Estado, Tarjeta, Ficha, Par, Ayuda, type Tono } from '../ui';
import '../cacao-ux-flujos.css';

// Tope razonable de un precio por kilo: el servidor rechaza lo que lo supere (suele ser un cero de más).
const PRECIO_MAXIMO_KG = 30;

/** Valida el precio fijado ($/kg) antes de enviarlo; devuelve el aviso o null si está bien. */
function errorDePrecio(texto: string): string | null {
  const n = Number(texto);
  if (texto.trim() === '' || !Number.isFinite(n) || n <= 0) return 'El precio fijado debe ser mayor a cero.';
  if (n > PRECIO_MAXIMO_KG) return `El precio fijado no puede superar $${PRECIO_MAXIMO_KG}/kg: revisa que no sobre un cero.`;
  return null;
}

const etiquetaEstado = (status: string) => (status === 'OPEN' ? 'Abierta' : status === 'VOIDED' ? 'Borrada' : 'Fijada');
/** Dolares con signo: +$200, -$150. */
const usdConSigno = (n: number, conMas = false) => `${n < 0 ? '−' : conMas && n > 0 ? '+' : ''}$${formatNum(Math.abs(n), 0)}`;
const tonoEstado = (status: string): Tono => (status === 'OPEN' ? 'espera' : status === 'VOIDED' ? 'neutro' : 'ok');

export default function PriceFixingsList() {
  const [fixings, setFixings] = useState<any[]>([]);
  const [provisionalLots, setProvisionalLots] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ lotId: '', fixedPrice: '', deadline: '' });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({ fixedPrice: '', deadline: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [borrando, setBorrando] = useState<any | null>(null);
  const [errorLista, setErrorLista] = useState('');

  // Precio ICE de referencia ($/T): lo escribe y guarda cada empresa (Cacao → Configuración lo
  // devuelve junto a los plazos). Sin valor de fábrica: null hasta que lo configure.
  const [precioIce, setPrecioIce] = useState<number | null>(null);
  const iceConfigurado = precioIce !== null;
  // Los cálculos solo se muestran con el precio configurado; 0 evita tener `null` por todas partes.
  const ice = precioIce ?? 0;
  const [editingIce, setEditingIce] = useState(false);
  const [iceInput, setIceInput] = useState('');
  const [iceError, setIceError] = useState('');
  const [guardandoIce, setGuardandoIce] = useState(false);
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);
  // El servidor solo deja guardar al administrador; los demás ven el botón y se les explica a quién acudir.
  const puedeEditarIce = getUser()?.role === 'ADMIN';

  const load = () => {
    setLoading(true);
    Promise.all([getPriceFixings(), getLots()])
      .then(([f, l]) => {
        setFixings(f);
        // Un lote con una fijación vigente (abierta o fijada) no se ofrece otra vez: se edita la que ya tiene.
        const openFixingLotIds = f.filter((fix: any) => fix.status !== 'VOIDED').map((fix: any) => fix.lotId);
        const filtered = l.filter((lot: any) =>
          lot.status === 'OPEN' && !openFixingLotIds.includes(lot.id) && !lot.quality?.isFixedPrice
        );
        setProvisionalLots(filtered);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    getCacaoConfig()
      .then((c) => setPrecioIce(c.precioIce ?? null))
      .catch(() => setIceError('No se pudo cargar el precio ICE de referencia.'));
  }, []);

  function empezarEdicionIce() {
    if (!puedeEditarIce) { setSoloAdmin('cambie el precio ICE de referencia'); return; }
    setIceError('');
    setIceInput(precioIce !== null ? String(precioIce) : '');
    setEditingIce(true);
  }

  async function saveIcePrice() {
    const val = Number(iceInput);
    if (iceInput.trim() === '' || !Number.isFinite(val) || val <= 0) {
      setIceError('Escribe un precio mayor a cero, en dólares por tonelada.');
      return;
    }
    if (Math.round(val * 100) !== val * 100 && Math.abs(Math.round(val * 100) - val * 100) > 1e-6) {
      setIceError('El precio admite como máximo 2 decimales.');
      return;
    }
    setGuardandoIce(true);
    setIceError('');
    try {
      const c = await updateCacaoConfig({ precioIce: val });
      setPrecioIce(c.precioIce ?? val);
      setEditingIce(false);
    } catch (err: any) {
      setIceError(apiErrorMessage(err, 'No se pudo guardar el precio ICE. Inténtalo de nuevo.'));
    } finally { setGuardandoIce(false); }
  }

  async function handleCreate() {
    if (!form.lotId) { setError('Elige el lote'); return; }
    const errPrecio = errorDePrecio(form.fixedPrice);
    if (errPrecio) { setError(errPrecio); return; }
    setSaving(true);
    setError('');
    try {
      await createPriceFixing({
        lotId: Number(form.lotId),
        referencePrice: ice,
        differential: provisionalLots.find((l: any) => l.id === Number(form.lotId))?.differential
          || provisionalLots.find((l: any) => l.id === Number(form.lotId))?.receptions?.[0]?.differential
          || 0,
        fixedPrice: Number(form.fixedPrice),
        deadline: form.deadline || undefined,
      });
      setShowForm(false);
      setForm({ lotId: '', fixedPrice: '', deadline: '' });
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo crear la fijación. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  function startEdit(f: any) {
    setError('');
    setEditingId(f.id);
    setEditForm({
      fixedPrice: f.fixedPrice?.toString() || '',
      deadline: f.deadline ? new Date(f.deadline).toISOString().split('T')[0] : '',
    });
  }

  async function handleUpdate() {
    if (!editingId) return;
    const errPrecio = errorDePrecio(editForm.fixedPrice);
    if (errPrecio) { setError(errPrecio); return; }
    setSaving(true);
    setError('');
    try {
      await fixPrice(editingId, {
        referencePrice: ice,
        fixedPrice: Number(editForm.fixedPrice),
        deadline: editForm.deadline || undefined,
      });
      setEditingId(null);
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo fijar el precio. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  function getDaysUntilDeadline(deadline: string | null) {
    if (!deadline) return null;
    const now = new Date();
    const dl = new Date(deadline);
    const diff = Math.ceil((dl.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    return diff;
  }

  /** Color solo cuando importa: vencida (rojo) o por vencer en 3 días (naranja); lo demás va en gris. */
  function getDeadlineClase(days: number | null) {
    if (days !== null && days < 0) return 'cc-neg';
    if (days !== null && days <= 3) return 'cc-aviso-texto';
    return 'cc-gris';
  }

  const esAdmin = getUser()?.role === 'ADMIN';
  const requiereAdmin = (accion: string, fn: () => void) => (esAdmin ? fn() : setSoloAdmin(accion));

  async function borrarFijacion(f: any, motivo: string) {
    setBorrando(null);
    setErrorLista('');
    try {
      await voidPriceFixing(f.id, motivo);
      load();
    } catch (err: any) {
      setErrorLista(apiErrorMessage(err, 'No se pudo borrar la fijación. Inténtalo de nuevo.'));
    }
  }

  const pendienteDe = (f: any): number => (f.status === 'FIXED' || f.status === 'VOIDED' ? 0 : (f.pendingWeight || f.lot?.netWeight || 0));

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'fijaciones',
    filas: fixings,
    idFila: (f) => f.id,
    ordenInicial: 'limite',
    estiloFila: (f) => (f.status === 'VOIDED' ? { opacity: 0.55 } : undefined),
    principal: {
      key: 'lote', filtro: { tipo: 'texto', getValue: (f) => f.lot?.code }, ancho: 170,
      label: 'Lote',
      orden: (f) => f.lot?.code,
      celda: (f) => <Codigo>{f.lot?.code}</Codigo>,
    },
    columnas: [
      {
        key: 'calidad', filtro: { tipo: 'valores', vacio: 'Sin calidad', getValues: (f) => f.lot?.quality?.name }, ancho: 190,
        label: 'Calidad',
        orden: (f) => f.lot?.quality?.name,
        celda: (f) => f.lot?.quality?.name || '—',
      },
      {
        key: 'pendiente', filtro: { tipo: 'numero', formato: (n) => `${formatKg(n)}`, getValue: (f) => pendienteDe(f) }, excel: { titulo: 'Cantidad pendiente (kg)' }, ancho: 150,
        label: 'Pendiente',
        derecha: true,
        orden: (f) => pendienteDe(f),
        celda: (f) => (pendienteDe(f) > 0 ? `${formatKg(pendienteDe(f))}` : '—'),
      },
      {
        key: 'original', filtro: { tipo: 'numero', formato: (n) => `${formatKg(n)}`, getValue: (f) => f.lot?.receivedKg ?? f.lot?.netWeight ?? 0 }, excel: { titulo: 'Peso original (kg)' }, ancho: 150,
        label: 'Original',
        ocultaPorDefecto: true,
        derecha: true,
        orden: (f) => f.lot?.receivedKg ?? f.lot?.netWeight ?? 0,
        celda: (f) => `${formatKg(f.lot?.receivedKg ?? f.lot?.netWeight ?? 0)}`,
      },
      {
        // Es el mismo precio ICE de la tarjeta de arriba para todas las filas: arranca oculta.
        key: 'referencia', excel: { tipo: 'moneda', titulo: 'Precio ref. hoy ($/T)', valor: () => (iceConfigurado ? ice : null) }, ancho: 160,
        label: 'Referencia hoy',
        derecha: true,
        ocultaPorDefecto: true,
        celda: () => (iceConfigurado ? `$${formatNum(ice)}/T` : '—'),
      },
      {
        key: 'diferencial', filtro: { tipo: 'numero', formato: (n) => `$${n.toFixed(0)}/T`, getValue: (f) => f.differential || 0 }, excel: { titulo: 'Diferencial ($/T)' }, ancho: 150,
        label: 'Diferencial',
        ayuda: 'Lo acordado por encima (+) o por debajo (−) del precio de bolsa (ICE), en dólares por tonelada.',
        derecha: true,
        orden: (f) => f.differential || null,
        celda: (f) => (f.differential ? `${usdConSigno(f.differential, true)}/T` : '—'),
      },
      {
        key: 'fijado', filtro: { tipo: 'numero', formato: (n) => `$${n.toFixed(4)}/kg`, getValue: (f) => f.fixedPrice }, excel: { tipo: 'moneda', titulo: 'Precio fijado ($/kg)' }, ancho: 160,
        label: 'Precio fijado',
        ayuda: 'Fijación: el precio definitivo que acordaste con el proveedor, en dólares por kilo. Es un registro informativo: no cambia lo que se paga.',
        derecha: true,
        orden: (f) => f.fixedPrice || null,
        celda: (f) => (f.fixedPrice ? `$${f.fixedPrice.toFixed(4)}/kg` : '—'),
      },
      {
        key: 'limite', filtro: { tipo: 'fecha', soloDia: true, getValue: (f) => f.deadline }, excel: { tipo: 'fecha' }, ancho: 170,
        label: 'Fecha límite',
        orden: (f) => (f.deadline ? new Date(f.deadline).getTime() : null),
        celda: (f) => {
          if (!f.deadline) return '—';
          // La cuenta de días solo sirve mientras la fijación sigue abierta.
          const days = f.status === 'OPEN' ? getDaysUntilDeadline(f.deadline) : null;
          return (
            <span>
              {formatDateEc(f.deadline)}
              {days !== null && (
                <span className={`cc-sub ${getDeadlineClase(days)}`}>
                  {days < 0 ? `vencida hace ${Math.abs(days)} d` : days === 0 ? 'vence hoy' : `faltan ${days} d`}
                </span>
              )}
            </span>
          );
        },
      },
      {
        key: 'estado', filtro: { tipo: 'valores', orden: ['OPEN', 'FIXED', 'VOIDED'], getValues: (f) => ({ valor: f.status, etiqueta: etiquetaEstado(f.status) }) }, excel: { valor: (f) => etiquetaEstado(f.status) }, ancho: 120,
        label: 'Estado',
        orden: (f) => f.status,
        celda: (f) => <Estado tono={tonoEstado(f.status)} title={f.status === 'VOIDED' && f.voidReason ? `Motivo: ${f.voidReason}` : undefined}>{etiquetaEstado(f.status)}</Estado>,
      },
    ],
    acciones: (f) => f.status === 'VOIDED' ? null : (
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => requiereAdmin('cambie el precio fijado', () => startEdit(f))} disabled={!iceConfigurado} title={iceConfigurado ? undefined : 'Primero configura el precio ICE de referencia'}>{f.status === 'OPEN' ? 'Fijar' : 'Editar'}</button>
        <RowActionsMenu
          actions={[{
            label: 'Borrar fijación',
            danger: true,
            hint: 'Pide un motivo; no cambia el costo del lote ni lo que se paga',
            onClick: () => requiereAdmin('borre fijaciones', () => setBorrando(f)),
          }]}
        />
      </div>
    ),
  });

  // Datos del lote elegido en «Nueva fijación» y precio que sugiere el ICE más el diferencial.
  const loteElegido = provisionalLots.find((l: any) => l.id === Number(form.lotId));
  const difElegido = loteElegido ? (loteElegido.differential || loteElegido.receptions?.[0]?.differential || 0) : 0;
  const sugerido = loteElegido ? (ice + difElegido) / 1000 : null;
  const opcionesLote = provisionalLots.map((l: any) => {
    const dif = l.differential || l.receptions?.[0]?.differential || 0;
    return { value: String(l.id), label: l.code, detalle: `${formatKg(l.netWeight)} · ${l.quality?.name || 'Sin calidad'} · precio calculado $${((ice + dif) / 1000).toFixed(2)}/kg` };
  });
  const faltanCrear: FaltaFormulario[] = [];
  if (!form.lotId) faltanCrear.push({ id: 'fij-lote', etiqueta: 'Lote' });
  if (form.fixedPrice.trim() === '') faltanCrear.push({ id: 'fij-precio', etiqueta: 'Precio fijado' });
  else if (errorDePrecio(form.fixedPrice)) faltanCrear.push({ id: 'fij-precio', etiqueta: `Precio fijado (de 0 a $${PRECIO_MAXIMO_KG}/kg)`, tipo: 'revisar' });

  const fixingEditando = editingId ? fixings.find((f) => f.id === editingId) : null;
  const faltanEditar: FaltaFormulario[] = [];
  if (editForm.fixedPrice.trim() === '') faltanEditar.push({ id: 'fij-edit-precio', etiqueta: 'Precio fijado' });
  else if (errorDePrecio(editForm.fixedPrice)) faltanEditar.push({ id: 'fij-edit-precio', etiqueta: `Precio fijado (de 0 a $${PRECIO_MAXIMO_KG}/kg)`, tipo: 'revisar' });
  const faltanIce: FaltaFormulario[] = [];
  if (iceInput.trim() === '' || !(Number(iceInput) > 0)) faltanIce.push({ id: 'fij-ice', etiqueta: 'Precio ICE' });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Fijaciones de precio"
        description="Registro informativo del precio definitivo que acordaste con el proveedor para un lote comprado a precio provisional. No cambia lo que se paga."
        actions={
          <>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
              <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => requiereAdmin('cree la fijación', () => { setError(''); setShowForm(true); })} disabled={provisionalLots.length === 0 || !iceConfigurado} title={!iceConfigurado ? 'Primero configura el precio ICE de referencia' : provisionalLots.length === 0 ? 'No hay lotes con precio provisional por fijar' : undefined}>
                <Plus size={16} aria-hidden /> Nueva fijación
              </button>
              {(!iceConfigurado || provisionalLots.length === 0) && !loading && (
                <span className="cc-ayuda cc-ayuda--aviso" role="status">
                  {!iceConfigurado ? (
                    <>
                      Primero escribe el precio ICE de referencia.{' '}
                      <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }} onClick={empezarEdicionIce}>Escribir precio ICE</button>
                    </>
                  ) : 'No hay lotes comprados a precio provisional por fijar.'}
                </span>
              )}
            </div>
          </>
        }
      />

      <div role="note" className="auth-info-banner" style={{ marginBottom: 16 }}>
        <strong>Fijar el precio<Ayuda texto="Fijar: dejar el precio definitivo con la bolsa del día." /> es acordar con el proveedor cuánto se paga al final por un cacao comprado a precio provisional<Ayuda texto="Provisional: precio de referencia mientras no se fija." />.</strong> Aquí se guarda ese precio como registro informativo, y sirve para
        controlar cuánto cacao te queda por fijar, pero <strong>no cambia el costo del lote, ni lo que se paga, ni el kárdex (el registro de entradas y salidas del lote), ni la ganancia de los embarques</strong>.
        Las liquidaciones se pagan al precio del lote; si el precio fijado es distinto, la liquidación te lo avisa.
      </div>

      {/* Precio ICE de referencia: lo escribe cada empresa; es la base del diferencial. */}
      <div style={{ marginBottom: 16 }}>
        <Tarjeta
          titulo={<>Precio ICE de referencia<Ayuda texto="ICE: el precio del cacao en la bolsa de Nueva York (ICE), en dólares por tonelada. Es la base para calcular el diferencial." /></>}
          acciones={
            <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={empezarEdicionIce} aria-label={iceConfigurado ? 'Editar el precio ICE de referencia' : 'Configurar el precio ICE de referencia'}>
              <Pencil size={14} aria-hidden /> {iceConfigurado ? 'Editar' : 'Configurar precio'}
            </button>
          }
        >
          <div className={iceConfigurado ? 'cc-destacado' : 'cc-destacado cc-destacado--vacio'}>
            <strong>{iceConfigurado ? `$${formatNum(ice)}/T` : 'Sin configurar'}</strong>
            {iceConfigurado && <span>= ${(ice / 1000).toFixed(4)} por kg</span>}
          </div>
          <p className="cc-ayuda" style={{ marginTop: 6 }}>
            {iceConfigurado
              ? 'Es la base del diferencial: lo que se pacta por encima o por debajo de este precio. Se guarda para tu empresa.'
              : 'Tu empresa aún no lo tiene: escríbelo, en dólares por tonelada, para poder crear y fijar precios.'}
          </p>
        </Tarjeta>
        {!editingIce && iceError && <div className="auth-error-banner" style={{ marginTop: 8 }}>{iceError}</div>}
      </div>

      {showForm && (
        <FormModal
          title="Nueva fijación"
          descripcion="Fija el precio definitivo de un lote que compraste a precio provisional."
          submitLabel="Crear fijación"
          tamano="md"
          className="cc-modal"
          saving={saving}
          error={error}
          faltan={faltanCrear}
          onClose={() => { setShowForm(false); setError(''); }}
          onSubmit={handleCreate}
        >
          <Seccion titulo="Lote" nota={<>Solo lotes con precio provisional<Ayuda texto="Precio provisional: el precio con el que se compra hoy; el definitivo se acuerda después con el proveedor y se registra aquí como fijación." /></>}>
            <Rejilla>
              <Campo etiqueta="Lote" htmlFor="fij-lote" obligatorio ancho={12}>
                <SelectorCacao
                  id="fij-lote"
                  value={form.lotId}
                  options={opcionesLote}
                  onChange={(v) => setForm({ ...form, lotId: String(v) })}
                  placeholder="Busca por código de lote"
                  sinOpciones="No hay lotes con precio provisional por fijar"
                />
              </Campo>
            </Rejilla>
            {loteElegido && (
              <div style={{ marginTop: 10 }}>
                <Ficha>
                  <Par etiqueta="Calidad">{loteElegido.quality?.name}</Par>
                  <Par etiqueta="Peso">{formatKg(loteElegido.netWeight)}</Par>
                  <Par etiqueta="Costo promedio">{loteElegido.averageCost != null ? `$${loteElegido.averageCost.toFixed(2)}/kg` : null}</Par>
                  <Par etiqueta="Diferencial" ayuda="Lo acordado por encima (+) o por debajo (−) del precio de bolsa (ICE), en dólares por tonelada.">{usdConSigno(difElegido)}/T</Par>
                  <Par etiqueta="Proveedor">{loteElegido.receptions?.[0]?.supplier?.name}</Par>
                </Ficha>
              </div>
            )}
          </Seccion>
          <Seccion titulo="Precio">
            <Rejilla>
              <Campo etiqueta="Precio fijado ($/kg)" htmlFor="fij-precio" obligatorio ancho={4}>
                <input id="fij-precio" type="number" inputMode="decimal" step="0.0001" min="0" max={PRECIO_MAXIMO_KG} value={form.fixedPrice} onChange={(e) => setForm({ ...form, fixedPrice: e.target.value })} placeholder="Precio definitivo" />
              </Campo>
              <Campo etiqueta="Fecha límite para fijar" ancho={4}>
                <DateInput value={form.deadline} onChange={(v) => setForm({ ...form, deadline: v })} />
              </Campo>
              <Calculado etiqueta="Precio sugerido ($/kg)" ancho={4} valor={sugerido !== null ? `$${sugerido.toFixed(4)}` : '—'} />
              {sugerido !== null && <p className="cc-ayuda cc-c12" style={{ margin: 0 }}>Sugerido = (ICE ${formatNum(ice)} + diferencial {usdConSigno(difElegido)}) ÷ 1000. Es solo una referencia.</p>}
            </Rejilla>
          </Seccion>
        </FormModal>
      )}

      {provisionalLots.length === 0 && !showForm && (
        <div className="cc-nota" style={{ marginBottom: 16 }}>
          <span>No hay lotes con precio provisional por fijar. Los lotes con precio fijo no requieren fijación.</span>
        </div>
      )}

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{buscador}</div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      <ErrorBanner mensaje={errorLista} />

      {/* Exposición abierta: lo que todavía no tiene precio definitivo */}
      <div className="admin-section">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12 }}>
          <h2 style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0, color: 'var(--azul-oscuro)' }}>Exposición abierta<Ayuda texto="Exposición abierta: cacao comprado o vendido que todavía no tiene precio definitivo." /></h2>
          <span className="cc-gris" style={{ fontSize: '0.78rem' }}>Cacao comprado a precio provisional que todavía no tiene precio definitivo: su valor puede subir o bajar hasta que lo fijes</span>
        </div>
        {loading ? (
          <div className="loading-state">Cargando fijaciones…</div>
        ) : fixings.length === 0 ? (
          <div className="empty-state">Todavía no hay fijaciones. Cuando compres cacao a precio provisional, aquí fijas su precio definitivo.</div>
        ) : (
          tabla
        )}
      </div>

      {editingId && (
        <FormModal
          title={`Fijar precio — ${fixingEditando?.lot?.code ?? ''}`}
          descripcion="Escribe el precio definitivo por kilogramo que acordaste con el proveedor."
          submitLabel="Fijar precio"
          tamano="md"
          className="cc-modal"
          saving={saving}
          error={error}
          faltan={faltanEditar}
          onClose={() => { setEditingId(null); setError(''); }}
          onSubmit={handleUpdate}
        >
          {fixingEditando && (
            <Seccion titulo="Lote">
              <Ficha>
                <Par etiqueta="Código"><Codigo>{fixingEditando.lot?.code}</Codigo></Par>
                <Par etiqueta="Calidad">{fixingEditando.lot?.quality?.name}</Par>
                <Par etiqueta="Peso pendiente">{formatKg(fixingEditando.pendingWeight || fixingEditando.lot?.netWeight || 0)}</Par>
                <Par etiqueta="Diferencial" ayuda="Lo acordado por encima (+) o por debajo (−) del precio de bolsa (ICE), en dólares por tonelada.">{usdConSigno(fixingEditando.differential || 0)}/T</Par>
              </Ficha>
              <div className="cc-nota" style={{ marginTop: 10 }}>
                <span>ICE hoy <strong>${formatNum(ice)}/T</strong> = <strong>${(ice / 1000).toFixed(4)}/kg</strong></span>
              </div>
            </Seccion>
          )}
          <Seccion titulo="Precio">
            <Rejilla>
              <Campo etiqueta="Precio fijado ($/kg)" htmlFor="fij-edit-precio" obligatorio ancho={6}>
                <input id="fij-edit-precio" type="number" inputMode="decimal" step="0.0001" min="0" max={PRECIO_MAXIMO_KG} value={editForm.fixedPrice} onChange={(e) => setEditForm({ ...editForm, fixedPrice: e.target.value })} placeholder="Precio definitivo" />
              </Campo>
              <Campo etiqueta="Fecha límite" ancho={6}>
                <DateInput value={editForm.deadline} onChange={(v) => setEditForm({ ...editForm, deadline: v })} />
              </Campo>
            </Rejilla>
          </Seccion>
        </FormModal>
      )}
      {editingIce && (
        <FormModal
          title="Precio ICE de referencia"
          descripcion="ICE es la bolsa de Nueva York donde se negocia el cacao. Escribe su precio en dólares por tonelada: es la base para calcular el diferencial."
          submitLabel="Guardar"
          tamano="sm"
          className="cc-modal"
          saving={guardandoIce}
          error={iceError}
          faltan={faltanIce}
          onClose={() => { setEditingIce(false); setIceError(''); }}
          onSubmit={saveIcePrice}
        >
          <Seccion titulo="Precio">
            <Rejilla>
              <Campo etiqueta="Precio ICE ($/T)" htmlFor="fij-ice" obligatorio ancho={12} ayuda={Number(iceInput) > 0 ? `Equivale a $${(Number(iceInput) / 1000).toFixed(4)} por kilogramo.` : 'Ej: 8000. Se guarda para tu empresa.'}>
                <input id="fij-ice" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Ej: 8000" value={iceInput} onChange={(e) => setIceInput(e.target.value)} />
              </Campo>
            </Rejilla>
          </Seccion>
        </FormModal>
      )}
      {borrando && (
        <MotivoDialog
          tipo="ANULACION"
          title="Borrar fijación"
          message={`Vas a borrar la fijación de ${borrando.lot?.code ?? 'este lote'}. Queda registrada como borrada (con su motivo) y el lote vuelve a poder fijarse. No cambia el costo del lote ni lo que se paga.`}
          confirmLabel="Borrar fijación"
          onCancel={() => setBorrando(null)}
          onConfirm={(motivo) => borrarFijacion(borrando, motivo)}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
  );
}
