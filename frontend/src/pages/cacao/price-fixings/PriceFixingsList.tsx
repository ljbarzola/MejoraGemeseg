import { useState, useEffect } from 'react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getPriceFixings, createPriceFixing, fixPrice, voidPriceFixing, getLots, getCacaoConfig, updateCacaoConfig } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import FormModal from '../../../components/common/FormModal';
import { formatDateEc, apiErrorMessage } from '../utils';
import DateInput from '../../../components/common/DateInput';
import { useTablaCacao } from '../useTablaCacao';
import MotivoDialog from '../MotivoDialog';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import ErrorBanner from '../../../components/common/ErrorBanner';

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

  function getDeadlineColor(days: number | null) {
    if (days === null) return '#718096';
    if (days < 0) return '#e53e3e';
    if (days <= 3) return '#dd6b20';
    if (days <= 7) return '#b7791f';
    return '#38a169';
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
    estiloFila: (f) => ({ backgroundColor: f.status === 'FIXED' ? '#f0fff4' : f.status === 'VOIDED' ? '#f7fafc' : 'white', opacity: f.status === 'VOIDED' ? 0.65 : 1 }),
    principal: {
      key: 'lote', filtro: { tipo: 'texto', getValue: (f) => f.lot?.code }, ancho: 140,
      label: 'Lote',
      orden: (f) => f.lot?.code,
      celda: (f) => <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{f.lot?.code || '—'}</span>,
    },
    columnas: [
      {
        key: 'calidad', filtro: { tipo: 'valores', vacio: 'Sin calidad', getValues: (f) => f.lot?.quality?.name }, ancho: 130,
        label: 'Calidad',
        orden: (f) => f.lot?.quality?.name,
        celda: (f) => <span style={{ fontSize: '12px', color: '#718096' }}>{f.lot?.quality?.name || '—'}</span>,
      },
      {
        key: 'pendiente', filtro: { tipo: 'numero', formato: (n) => `${n.toLocaleString()} kg`, getValue: (f) => pendienteDe(f) }, excel: { titulo: 'Cant. Pendiente (kg)' }, ancho: 140,
        label: 'Cant. Pendiente',
        derecha: true,
        orden: (f) => pendienteDe(f),
        celda: (f) => {
          const pendingWeight = pendienteDe(f);
          return (
            <span style={{ fontWeight: 700, color: pendingWeight > 0 ? '#b7791f' : '#38a169' }}>
              {pendingWeight > 0 ? `${pendingWeight.toLocaleString()} kg` : '—'}
            </span>
          );
        },
      },
      {
        key: 'original', filtro: { tipo: 'numero', formato: (n) => `${n.toLocaleString()} kg`, getValue: (f) => f.lot?.receivedKg ?? f.lot?.netWeight ?? 0 }, excel: { titulo: 'Peso Original (kg)' }, ancho: 130,
        label: 'Peso Original',
        derecha: true,
        orden: (f) => f.lot?.receivedKg ?? f.lot?.netWeight ?? 0,
        celda: (f) => <span style={{ color: '#718096' }}>{(f.lot?.receivedKg ?? f.lot?.netWeight ?? 0).toLocaleString()} kg</span>,
      },
      {
        key: 'referencia', excel: { tipo: 'moneda', titulo: 'Precio Ref. Hoy ($/T)', valor: () => (iceConfigurado ? ice : null) }, ancho: 130,
        label: 'Precio Ref. Hoy',
        derecha: true,
        celda: () => !iceConfigurado ? '—' : (
          <span style={{ fontWeight: 600 }}>
            ${ice.toLocaleString()}/T
            <div style={{ fontSize: '11px', color: '#718096' }}>${(ice / 1000).toFixed(4)}/kg</div>
          </span>
        ),
      },
      {
        key: 'diferencial', filtro: { tipo: 'numero', formato: (n) => `$${n.toFixed(0)}/T`, getValue: (f) => f.differential || 0 }, excel: { titulo: 'Diferencial ($/T)' }, ancho: 110,
        label: 'Diferencial',
        derecha: true,
        orden: (f) => f.differential || null,
        celda: (f) =>
          f.differential ? (
            <span style={{ color: f.differential >= 0 ? '#38a169' : '#e53e3e' }}>
              {f.differential >= 0 ? '+' : ''}${f.differential.toFixed(0)}/T
            </span>
          ) : '—',
      },
      {
        key: 'fijado', filtro: { tipo: 'numero', formato: (n) => `$${n.toFixed(4)}/kg`, getValue: (f) => f.fixedPrice }, excel: { tipo: 'moneda', titulo: 'Precio Fijado ($/kg)' }, ancho: 150,
        label: 'Precio Fijado',
        derecha: true,
        orden: (f) => f.fixedPrice || null,
        celda: (f) => (
          <span style={{ fontWeight: 700, color: f.fixedPrice ? '#276749' : '#a0aec0' }}>
            {f.fixedPrice ? `$${f.fixedPrice.toFixed(4)}/kg` : '—'}
          </span>
        ),
      },
      {
        key: 'limite', filtro: { tipo: 'fecha', soloDia: true, getValue: (f) => f.deadline }, excel: { tipo: 'fecha' }, ancho: 160,
        label: 'Fecha Límite',
        orden: (f) => (f.deadline ? new Date(f.deadline).getTime() : null),
        celda: (f) => {
          if (!f.deadline) return '—';
          const days = getDaysUntilDeadline(f.deadline);
          const deadlineColor = getDeadlineColor(days);
          return (
            <div>
              <div style={{ fontSize: '12px', color: deadlineColor, fontWeight: 600 }}>{formatDateEc(f.deadline)}</div>
              <div style={{ fontSize: '11px', color: deadlineColor, fontWeight: 700 }}>
                {days !== null && (
                  days < 0 ? `Vencido hace ${Math.abs(days)}d` :
                  days === 0 ? 'Vence hoy' :
                  `${days}d restantes`
                )}
              </div>
            </div>
          );
        },
      },
      {
        key: 'estado', filtro: { tipo: 'valores', orden: ['OPEN', 'FIXED', 'VOIDED'], getValues: (f) => ({ valor: f.status, etiqueta: etiquetaEstado(f.status) }) }, excel: { valor: (f) => etiquetaEstado(f.status) }, ancho: 110,
        label: 'Estado',
        orden: (f) => f.status,
        celda: (f) => (
          <span className="status-badge" style={{
            backgroundColor: f.status === 'OPEN' ? '#fefcbf' : f.status === 'VOIDED' ? '#e2e8f0' : '#c6f6d5',
            color: f.status === 'OPEN' ? '#975a16' : f.status === 'VOIDED' ? '#4a5568' : '#276749',
          }} title={f.status === 'VOIDED' && f.voidReason ? `Motivo: ${f.voidReason}` : undefined}>
            {etiquetaEstado(f.status)}
          </span>
        ),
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

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Fijaciones de Precio"
        description="Registro del precio que acordaste con el proveedor para un lote comprado a precio provisional."
        actions={
          <>
            <button className="auth-btn" onClick={() => requiereAdmin('cree la fijación', () => { setError(''); setShowForm(true); })} disabled={provisionalLots.length === 0 || !iceConfigurado} title={!iceConfigurado ? 'Primero configura el precio ICE de referencia' : provisionalLots.length === 0 ? 'No hay lotes con precio provisional por fijar' : undefined}>
              + Nueva fijación
            </button>
          </>
        }
      />

      <div role="note" className="auth-info-banner" style={{ marginBottom: 16 }}>
        <strong>La fijación es un registro informativo.</strong> Guarda el precio que acordaste con el proveedor y sirve para
        controlar cuánto cacao te queda por fijar, pero <strong>no cambia el costo del lote, ni lo que se paga, ni el kárdex, ni el margen</strong>.
        Las liquidaciones se pagan al precio del lote; si el precio fijado es distinto, la liquidación te lo avisa.
      </div>

      {/* Precio ICE Cocoa - Editable */}
      <div style={{ padding: '14px 20px', backgroundColor: '#fffbeb', border: '1px solid #fbd38d', borderRadius: '10px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '24px' }}>📊</span>
        <div style={{ flex: 1, minWidth: '200px' }}>
          <div style={{ fontSize: '12px', color: '#975a16', fontWeight: 600, textTransform: 'uppercase' }}>Precio ICE Cocoa (Referencia)</div>
          {editingIce ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
              <span style={{ fontSize: '20px', fontWeight: 800, color: '#975a16' }}>$</span>
              <input
                type="number"
                step="0.01"
                value={iceInput}
                onChange={(e) => setIceInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') saveIcePrice(); if (e.key === 'Escape') setEditingIce(false); }}
                placeholder="Ej: 8000"
                autoFocus
                style={{ fontSize: '20px', fontWeight: 800, color: '#975a16', width: '140px', padding: '4px 8px', border: '2px solid #fbd38d', borderRadius: '6px', backgroundColor: 'white' }}
              />
              <span style={{ fontSize: '14px', color: '#975a16' }}>/T</span>
              <button onClick={saveIcePrice} disabled={guardandoIce} style={{ padding: '4px 10px', backgroundColor: '#38a169', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>{guardandoIce ? '...' : '✓'}</button>
              <button onClick={() => setEditingIce(false)} style={{ padding: '4px 10px', backgroundColor: '#e2e8f0', color: '#4a5568', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>Cancelar</button>
            </div>
          ) : (
            <button type="button" onClick={empezarEdicionIce} aria-label={iceConfigurado ? 'Editar el precio ICE de referencia' : 'Configurar el precio ICE de referencia'}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px', cursor: 'pointer', background: 'none', border: 'none', padding: 0, font: 'inherit', textAlign: 'left' }}>
              <span style={{ fontSize: '24px', fontWeight: 800, color: '#975a16' }}>{iceConfigurado ? `$${ice.toLocaleString()}/T` : 'Sin configurar'}</span>
              <span style={{ fontSize: '11px', color: '#b7791f', padding: '2px 8px', backgroundColor: '#fefcbf', borderRadius: '4px', border: '1px solid #f6e05e' }}>{iceConfigurado ? '✏️ Editar' : 'Configurar precio'}</span>
            </button>
          )}
          {iceError && <div className="auth-error-banner" style={{ marginTop: '8px' }}>{iceError}</div>}
          <div style={{ fontSize: '11px', color: '#b7791f', marginTop: '4px' }}>
            {iceConfigurado
              ? 'Precio base para calcular el diferencial. Haz clic para editar; se guarda para tu empresa.'
              : 'Tu empresa aún no tiene precio de referencia. Escríbelo (dólares por tonelada) para poder crear y fijar precios.'}
          </div>
        </div>
      </div>

      {showForm && (
        <FormModal
          title="Nueva fijación"
          descripcion="Fija el precio definitivo de un lote que compraste a precio provisional."
          submitLabel="Crear fijación"
          ancho={640}
          saving={saving}
          error={error}
          onClose={() => { setShowForm(false); setError(''); }}
          onSubmit={handleCreate}
        >
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="fij-lote">Lote (solo precios provisionales) *</label>
              <select id="fij-lote" value={form.lotId} onChange={(e) => setForm({ ...form, lotId: e.target.value })}>
                <option value="">Seleccionar lote...</option>
                {provisionalLots.map((l) => {
                  const dif = l.differential || l.receptions?.[0]?.differential || 0;
                  const calcPrice = ((ice + dif) / 1000).toFixed(2);
                  return <option key={l.id} value={l.id}>{l.code} ({l.netWeight} kg) — Precio calc: ${calcPrice}/kg</option>;
                })}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="fij-precio">Precio fijado ($/kg) *</label>
              <input id="fij-precio" type="number" inputMode="decimal" step="0.0001" min="0" max={PRECIO_MAXIMO_KG} value={form.fixedPrice} onChange={(e) => setForm({ ...form, fixedPrice: e.target.value })} placeholder="Precio definitivo por kg" />
            </div>
          </div>
          {form.lotId && (() => {
            const selectedLot = provisionalLots.find((l: any) => l.id === Number(form.lotId));
            if (!selectedLot) return null;
            const dif = selectedLot.differential || selectedLot.receptions?.[0]?.differential || 0;
            return (
              <div style={{ padding: '14px 18px', backgroundColor: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '8px', fontSize: '13px' }}>
                <div style={{ fontWeight: 700, color: '#2b6cb0', marginBottom: '8px', textTransform: 'uppercase', fontSize: '11px' }}>Datos del lote seleccionado</div>
                <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
                  <div><strong>Código:</strong> {selectedLot.code}</div>
                  <div><strong>Calidad:</strong> {selectedLot.quality?.name || '—'}</div>
                  <div><strong>Peso:</strong> {selectedLot.netWeight.toLocaleString()} kg</div>
                  <div><strong>Costo promedio:</strong> ${selectedLot.averageCost?.toFixed(2)}/kg</div>
                  <div><strong>Diferencial:</strong> ${dif}/T</div>
                  <div><strong>Proveedor:</strong> {selectedLot.receptions?.[0]?.supplier?.name || '—'}</div>
                </div>
                <div style={{ marginTop: '8px', padding: '8px 12px', backgroundColor: '#fffbeb', border: '1px solid #f6e05e', borderRadius: '6px' }}>
                  <span style={{ fontWeight: 600, color: '#975a16' }}>Precio sugerido: </span>
                  <span style={{ fontWeight: 700, color: '#975a16', fontSize: '15px' }}>${(((ice + dif) / 1000)).toFixed(4)}/kg</span>
                  <span style={{ fontSize: '11px', color: '#b7791f', marginLeft: '8px' }}>(ICE ${ice.toLocaleString()} + Dif ${dif}) / 1000</span>
                </div>
              </div>
            );
          })()}
          <div className="form-group">
            <label>Fecha límite para fijar</label>
            <DateInput value={form.deadline} onChange={(v) => setForm({ ...form, deadline: v })} />
          </div>
        </FormModal>
      )}

      {provisionalLots.length === 0 && !showForm && (
        <div style={{ padding: '16px 20px', backgroundColor: '#f7fafc', borderRadius: '10px', marginBottom: '16px', fontSize: '14px', color: '#718096' }}>
          No hay lotes con precio provisional disponible para fijar. Los lotes con precio fijo no requieren fijación.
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

      {/* Tabla de Exposición Abierta */}
      <div className="admin-section">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, margin: 0 }}>Tabla de Exposición Abierta</h2>
          <span style={{ fontSize: '11px', color: '#718096', padding: '2px 8px', backgroundColor: '#edf2f7', borderRadius: '4px' }}>
            Control de riesgo de precio
          </span>
        </div>
        {loading ? (
          <div className="loading-state">Cargando fijaciones...</div>
        ) : fixings.length === 0 ? (
          <div className="empty-state">Todavía no hay fijaciones. Cuando compres cacao a precio provisional, aquí fijas su precio definitivo.</div>
        ) : (
          tabla
        )}
      </div>

      {editingId && (
        <FormModal
          title={`Fijar precio — ${fixings.find((f) => f.id === editingId)?.lot?.code ?? ''}`}
          descripcion="Escribe el precio definitivo por kilogramo que acordaste con el proveedor."
          submitLabel="Fijar precio"
          ancho={560}
          saving={saving}
          error={error}
          onClose={() => { setEditingId(null); setError(''); }}
          onSubmit={handleUpdate}
        >
          {(() => {
            const fixing = fixings.find((f) => f.id === editingId);
            if (!fixing) return null;
            return (
              <div style={{ padding: '14px 18px', backgroundColor: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '8px', fontSize: '13px' }}>
                <div style={{ fontWeight: 700, color: '#2b6cb0', marginBottom: '8px', textTransform: 'uppercase', fontSize: '11px' }}>Datos del lote</div>
                <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                  <div><strong>Código:</strong> {fixing.lot?.code}</div>
                  <div><strong>Calidad:</strong> {fixing.lot?.quality?.name || '—'}</div>
                  <div><strong>Peso:</strong> {(fixing.pendingWeight || fixing.lot?.netWeight || 0).toLocaleString()} kg</div>
                  <div><strong>Diferencial:</strong> ${fixing.differential?.toFixed(0) || '0'}/T</div>
                </div>
                <div style={{ marginTop: '8px', padding: '8px 12px', backgroundColor: '#fffbeb', border: '1px solid #f6e05e', borderRadius: '6px' }}>
                  <span style={{ fontWeight: 600, color: '#975a16' }}>ICE hoy: </span>
                  <span style={{ fontWeight: 700, color: '#975a16' }}>${ice.toLocaleString()}/T = ${(ice / 1000).toFixed(4)}/kg</span>
                </div>
              </div>
            );
          })()}
          <div className="form-group">
            <label htmlFor="fij-edit-precio">Precio fijado ($/kg) *</label>
            <input id="fij-edit-precio" type="number" inputMode="decimal" step="0.0001" min="0" max={PRECIO_MAXIMO_KG} value={editForm.fixedPrice} onChange={(e) => setEditForm({ ...editForm, fixedPrice: e.target.value })} placeholder="Precio definitivo por kilogramo" />
          </div>
          <div className="form-group">
            <label>Fecha límite</label>
            <DateInput value={editForm.deadline} onChange={(v) => setEditForm({ ...editForm, deadline: v })} />
          </div>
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
