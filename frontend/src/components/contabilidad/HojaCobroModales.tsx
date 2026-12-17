import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Search, UserPlus } from 'lucide-react';
import FormModal from '../common/FormModal';
import CampoEmpresa from './CampoEmpresa';
import { useToast } from '../../contexts/ToastContext';
import { tituloNovedad } from '../../services/custodiaCobro.service';
import { buscarClientesContab, type ClienteBusqueda } from '../../services/contabilidad.service';
import {
  facturarViajesCobrados, guardarPreciosCobro, vincularClienteViajes, type FilaCobro,
} from '../../services/contabilidad-cobro-viajes.service';
import { mensajeDe } from '../../utils/facturacion';
import { fechaHoraEC } from '../../utils/formatoCampo';

const usd = (n: number | null) => (n === null ? '—' : `$ ${n.toFixed(2)}`);
const num = (t: string): number | null => (t.trim() === '' ? null : Number(t.replace(',', '.')));
const montoMal = (t: string) => t.trim() !== '' && !(Number.isFinite(num(t)) && num(t)! >= 0 && num(t)! <= 1_000_000);
const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
const IVA = 0.15;

/** Novedades para cobrar de un viaje, destacadas (las mismas que registró Operaciones). */
export function NovedadesCobroLista({ f, compacta = false }: { f: FilaCobro; compacta?: boolean }) {
  if (f.novedades.length === 0) return <div style={{ fontSize: '0.84rem', color: '#718096' }}>Operaciones no registró novedades para cobrar.</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {f.novedades.map((n) => (
        <div key={n.id} style={{ background: '#fffaf0', border: '1px solid #fbd38d', borderRadius: 8, padding: compacta ? '6px 8px' : '8px 10px' }}>
          <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#1e3a5f' }}>{tituloNovedad(n)}</div>
          <div style={{ fontSize: '0.84rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.detalle}</div>
          {!compacta && (n.registradoPor || n.registradoEn) && (
            <div style={{ fontSize: '0.72rem', color: '#718096' }}>{n.registradoPor ?? ''}{n.registradoEn ? ` · ${fechaHoraEC(n.registradoEn)}` : ''}</div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Texto sugerido para el detalle de los adicionales (sale en la factura): «Espera extra del cliente: 2 h; Km adicionales: 35 km». */
const detalleSugerido = (f: FilaCobro) => f.novedades.map((n) => tituloNovedad(n)).join('; ');

/**
 * Poner o ajustar el precio de uno o varios viajes (un lote), viendo sus novedades para cobrar. El motivo es obligatorio
 * y queda en la bitácora de cada viaje. Con un solo viaje se parte de su precio actual; con varios, lo escrito se aplica a todos.
 */
export function PrecioCobroModal({ viajes, onClose, onGuardado }: { viajes: FilaCobro[]; onClose: () => void; onGuardado: () => void }) {
  const { showToast } = useToast();
  const uno = viajes.length === 1 ? viajes[0] : null;
  const [base, setBase] = useState(uno?.precioBase != null ? String(uno.precioBase) : '');
  const [extras, setExtras] = useState(uno && uno.precioExtras > 0 ? String(uno.precioExtras) : '');
  const [detalle, setDetalle] = useState(uno ? uno.extrasDetalle || detalleSugerido(uno) : '');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const facturados = viajes.filter((v) => v.facturaId);
  const conNovedades = viajes.filter((v) => v.novedades.length > 0);
  const mal = montoMal(base) || montoMal(extras);
  const total = (num(base) ?? uno?.precioBase ?? 0) + (num(extras) ?? 0);

  async function guardar() {
    setError('');
    if (facturados.length) { setError(`Ya están facturados: ${facturados.map((v) => v.numeroGuia).join(', ')}. Quítalos de la selección.`); return; }
    if (base.trim() === '' && extras.trim() === '') { setError('Escribe el valor base o los adicionales.'); return; }
    if (mal) { setError('Los montos deben ser números entre 0 y 1.000.000.'); return; }
    if ((num(extras) ?? 0) > 0 && !detalle.trim()) { setError('Escribe qué se cobra en los adicionales (sale en la factura).'); return; }
    if (motivo.trim().length < 3) { setError('Escribe el motivo del precio o del ajuste (mínimo 3 letras).'); return; }
    setGuardando(true);
    try {
      await guardarPreciosCobro({
        custodiaIds: viajes.map((v) => v.id),
        ...(base.trim() !== '' ? { precioBase: num(base) } : {}),
        ...(extras.trim() !== '' || uno ? { precioExtras: num(extras) ?? 0 } : {}),
        ...(detalle.trim() !== '' || uno ? { extrasDetalle: detalle.trim() } : {}),
        motivo: motivo.trim(),
      });
      showToast('Precio guardado', 'success');
      onGuardado();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar el precio. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title={uno ? `Precio del viaje ${uno.numeroGuia}` : `Precio de ${viajes.length} viajes`}
      descripcion={uno
        ? 'Lo que se cobra por este viaje, antes de IVA. Suma aquí lo que corresponda por sus novedades. Cada cambio queda en la bitácora con su motivo.'
        : 'Se aplica el mismo valor a cada viaje marcado, antes de IVA. Cada viaje guarda su propio registro del cambio con el motivo.'}
      onClose={onClose} onSubmit={guardar} submitLabel="Guardar precio" saving={guardando} error={error} tamano="md"
    >
      {uno && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#975a16', textTransform: 'uppercase', marginBottom: 4 }}>Novedades para cobrar de Operaciones</div>
          <NovedadesCobroLista f={uno} compacta />
          {!uno.firmada && <div style={{ fontSize: '0.8rem', color: '#b7791f', marginTop: 6 }}>Aviso: falta la guía firmada (no impide cobrar).</div>}
        </div>
      )}
      {!uno && (
        <p style={{ margin: '0 0 10px', fontSize: '0.82rem', color: '#4a5568' }}>
          Viajes: {viajes.map((v) => v.numeroGuia).join(', ')}.
          {conNovedades.length > 0 && <> <strong style={{ color: '#975a16' }}>{conNovedades.map((v) => v.numeroGuia).join(', ')} {conNovedades.length === 1 ? 'tiene' : 'tienen'} novedades para cobrar:</strong> ajústalos uno por uno para sumarlas.</>}
        </p>
      )}
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="hc-base">Valor base por viaje (sin IVA){uno ? '' : ' *'}</label>
          <input id="hc-base" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} placeholder="Ej: 85.00" aria-invalid={montoMal(base)} />
          {uno && uno.precioBase !== null && <small style={{ color: '#718096' }}>Actual: {usd(uno.precioBase)}</small>}
        </div>
        <div className="form-group">
          <label htmlFor="hc-extras">Adicionales por novedades (sin IVA)</label>
          <input id="hc-extras" inputMode="decimal" value={extras} onChange={(e) => setExtras(e.target.value)} placeholder="Ej: 20.00" aria-invalid={montoMal(extras)} />
          {uno && <small style={{ color: '#718096' }}>Total del viaje: {usd(total)} + IVA</small>}
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="hc-detalle">Qué se cobra en los adicionales (sale en la factura)</label>
        <input id="hc-detalle" value={detalle} maxLength={300} onChange={(e) => setDetalle(e.target.value)} placeholder="Ej: Espera extra del cliente: 2 h a $10 la hora" />
      </div>
      <div className="form-group">
        <label htmlFor="hc-motivo">Motivo *</label>
        <input id="hc-motivo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: Tarifa acordada; 2 h de espera a $10 según contrato" />
        <small style={{ color: '#718096' }}>Queda en la bitácora: quién, cuándo, de cuánto a cuánto y por qué.</small>
      </div>
    </FormModal>
  );
}

/**
 * Facturar los viajes marcados (de UN cliente). Si sus viajes no están ligados a un cliente del Directorio, aquí mismo se
 * elige uno que ya existe o se crea con su razón social y RUC: no hace falta ir a otro módulo. Muestra lo que saldrá en la
 * factura (una línea por tipo y valor, más los adicionales de cada viaje) y crea el borrador para revisarlo y emitirlo.
 */
export function FacturarViajesModal({ viajes, onClose, onCreada, onVinculado }: {
  viajes: FilaCobro[]; onClose: () => void; onCreada: (facturaId: number) => void; onVinculado: () => void;
}) {
  const { showToast } = useToast();
  const sugerida = viajes.every((v) => v.emisorSugeridoId === viajes[0].emisorSugeridoId) ? viajes[0].emisorSugeridoId : null;
  const [emisorId, setEmisorId] = useState<number | null>(sugerida);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [vinculado, setVinculado] = useState<{ id: number; nombre: string; identificacion: string } | null>(null);
  const cliente = vinculado ?? viajes[0]?.clienteFacturable ?? null;
  const sinCliente = !cliente;
  const sinPrecio = viajes.filter((v) => v.precioBase === null);

  // Vincular: buscar en el Directorio o crear.
  const [modo, setModo] = useState<'buscar' | 'crear'>('buscar');
  const [q, setQ] = useState(viajes[0]?.cliente ?? '');
  const [resultados, setResultados] = useState<ClienteBusqueda[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [nuevo, setNuevo] = useState({ razonSocial: viajes[0]?.cliente ?? '', identificacion: '', correo: '', direccion: '' });
  useEffect(() => {
    if (!sinCliente || modo !== 'buscar') return;
    let vigente = true;
    setBuscando(true);
    const t = window.setTimeout(() => {
      buscarClientesContab(q.trim())
        .then((r) => { if (vigente) setResultados(r.slice(0, 8)); })
        .catch(() => { if (vigente) setResultados([]); })
        .finally(() => { if (vigente) setBuscando(false); });
    }, 250);
    return () => { vigente = false; window.clearTimeout(t); };
  }, [q, modo, sinCliente]);

  const lineas = useMemo(() => {
    const grupos = new Map<string, { descripcion: string; cantidad: number; precio: number }>();
    for (const v of viajes) {
      if (v.precioBase === null) continue;
      const k = `${v.tipo}|${v.precioBase}`;
      const g = grupos.get(k) ?? { descripcion: `Custodia ${TIPO_LABEL[v.tipo] ?? v.tipo}`, cantidad: 0, precio: v.precioBase };
      g.cantidad += 1;
      grupos.set(k, g);
    }
    const l = [...grupos.values()].map((g) => ({ ...g, descripcion: `${g.descripcion} (${g.cantidad} viaje${g.cantidad === 1 ? '' : 's'})` }));
    for (const v of viajes) if (v.precioExtras > 0) l.push({ descripcion: `Adicionales guía ${v.numeroGuia}${v.extrasDetalle ? `: ${v.extrasDetalle}` : ''}`, cantidad: 1, precio: v.precioExtras });
    return l;
  }, [viajes]);
  const subtotal = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);

  async function vincular(salesClientId?: number) {
    setError('');
    if (!salesClientId) {
      if (nuevo.razonSocial.trim().length < 3) { setError('Escribe la razón social del cliente.'); return; }
      if (!nuevo.identificacion.trim()) { setError('Escribe el RUC o la cédula del cliente.'); return; }
    }
    setGuardando(true);
    try {
      const r = await vincularClienteViajes({
        custodiaIds: viajes.map((v) => v.id),
        ...(salesClientId ? { salesClientId } : { nuevo: { razonSocial: nuevo.razonSocial.trim(), identificacion: nuevo.identificacion.trim(), correo: nuevo.correo.trim() || undefined, direccion: nuevo.direccion.trim() || undefined } }),
      });
      const elegido = resultados.find((c) => c.id === r.salesClientId);
      setVinculado({ id: r.salesClientId, nombre: elegido?.razonSocial || r.nombre, identificacion: elegido?.ruc ?? nuevo.identificacion.trim() });
      const extra = r.viajes > viajes.length ? ` (y ${r.viajes - viajes.length} viaje(s) más con ese nombre)` : '';
      showToast(r.yaExistia ? `Ese RUC ya estaba en el Directorio como «${r.nombre}»: se usó ese cliente${extra}` : `Cliente vinculado${extra}`, 'success');
      onVinculado();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo vincular el cliente. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  async function crear() {
    setError('');
    if (sinCliente) { setError('Primero elige o crea el cliente al que se le factura.'); return; }
    if (sinPrecio.length) { setError(`Falta poner el precio de: ${sinPrecio.map((v) => v.numeroGuia).join(', ')}.`); return; }
    if (!emisorId) { setError('Elige la empresa que factura.'); return; }
    setGuardando(true);
    try {
      const f = await facturarViajesCobrados({ custodiaIds: viajes.map((v) => v.id), emisorId });
      showToast('Factura creada en borrador: revísala y emítela', 'success');
      onCreada(f.id);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo crear la factura. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title={`Facturar ${viajes.length} viaje${viajes.length === 1 ? '' : 's'}`}
      descripcion="Se crea la factura en borrador con el precio de cada viaje; luego la revisas y la emites."
      onClose={onClose} onSubmit={crear} submitLabel="Crear factura" saving={guardando} error={error} tamano="md"
      faltan={[
        ...(sinCliente ? [{ id: 'fv-cliente', etiqueta: 'Cliente al que se factura' }] : []),
        ...(sinPrecio.length ? [{ id: 'fv-lineas', etiqueta: 'Precio de cada viaje' }] : []),
        ...(!emisorId ? [{ id: 'fv-empresa', etiqueta: 'Empresa que factura' }] : []),
      ]}
    >
      <div id="fv-cliente" className="form-group">
        <label>Cliente al que se factura</label>
        {cliente ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: '#f0fff4', border: '1px solid #c6f6d5', borderRadius: 8, fontSize: '0.88rem' }}>
            <CheckCircle2 size={16} color="#2f855a" aria-hidden="true" />
            <span><strong>{cliente.nombre}</strong>{cliente.identificacion ? ` · ${cliente.identificacion}` : ' · sin RUC: complétalo en el borrador'}</span>
          </div>
        ) : (
          <div style={{ padding: 10, background: '#fffaf0', border: '1px solid #fbd38d', borderRadius: 8 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: '0.84rem', color: '#975a16', marginBottom: 8 }}>
              <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
              <span>El viaje dice «{viajes[0]?.cliente}», pero no está ligado a un cliente con datos de facturación. Elígelo o créalo aquí; los demás viajes con ese mismo nombre quedan ligados también.</span>
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <button type="button" className={modo === 'buscar' ? 'auth-btn' : 'btn-secondary'} onClick={() => setModo('buscar')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', fontSize: '0.82rem' }}>
                <Search size={14} /> Elegir uno existente
              </button>
              <button type="button" className={modo === 'crear' ? 'auth-btn' : 'btn-secondary'} onClick={() => setModo('crear')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', fontSize: '0.82rem' }}>
                <UserPlus size={14} /> Crear cliente
              </button>
            </div>
            {modo === 'buscar' ? (
              <>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Escribe el nombre o el RUC" aria-label="Buscar cliente" style={{ width: '100%', boxSizing: 'border-box' }} />
                <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {buscando && <small style={{ color: '#718096' }}>Buscando…</small>}
                  {!buscando && resultados.length === 0 && <small style={{ color: '#718096' }}>No está entre los clientes. Si es un posible cliente, márcalo como Aceptado en Ventas, o usa «Crear cliente».</small>}
                  {resultados.map((c) => (
                    <button key={c.id} type="button" className="btn-secondary" disabled={guardando} onClick={() => vincular(c.id)}
                      style={{ textAlign: 'left', padding: '6px 10px', fontSize: '0.84rem', justifyContent: 'flex-start' }}>
                      <strong>{c.razonSocial || c.name}</strong>{c.ruc ? <span style={{ color: '#718096' }}> · {c.ruc}</span> : <span style={{ color: '#b7791f', fontWeight: 600 }}> · Falta RUC</span>}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="fv-razon">Razón social *</label>
                    <input id="fv-razon" value={nuevo.razonSocial} maxLength={160} onChange={(e) => setNuevo((n) => ({ ...n, razonSocial: e.target.value }))} placeholder="Ej: Exportadora Sur S.A." />
                  </div>
                  <div className="form-group">
                    <label htmlFor="fv-ruc">RUC o cédula *</label>
                    <input id="fv-ruc" value={nuevo.identificacion} maxLength={20} inputMode="numeric" onChange={(e) => setNuevo((n) => ({ ...n, identificacion: e.target.value }))} placeholder="13 dígitos (RUC) o 10 (cédula)" />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="fv-correo">Correo de facturación</label>
                    <input id="fv-correo" type="email" value={nuevo.correo} maxLength={254} onChange={(e) => setNuevo((n) => ({ ...n, correo: e.target.value }))} placeholder="facturas@cliente.com" />
                  </div>
                  <div className="form-group">
                    <label htmlFor="fv-dir">Dirección</label>
                    <input id="fv-dir" value={nuevo.direccion} maxLength={300} onChange={(e) => setNuevo((n) => ({ ...n, direccion: e.target.value }))} placeholder="Ciudad, calle y número" />
                  </div>
                </div>
                <button type="button" className="auth-btn" disabled={guardando} onClick={() => vincular()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <UserPlus size={15} /> Crear y vincular
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div id="fv-empresa" />
      <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa que factura" ayuda="La factura sale con el RUC y la numeración de esta empresa." />

      <div id="fv-lineas" className="form-group">
        <label>Lo que saldrá en la factura</label>
        {sinPrecio.length > 0 && (
          <div style={{ fontSize: '0.84rem', color: '#c53030', marginBottom: 6 }}>
            Falta el precio de {sinPrecio.map((v) => v.numeroGuia).join(', ')}. Cierra y usa «Poner precio».
          </div>
        )}
        <table className="tasks-table tabla-compacta">
          <thead><tr><th>Descripción</th><th style={{ width: 60 }}>Cant.</th><th style={{ width: 90 }}>P. unitario</th><th style={{ width: 90 }}>Subtotal</th></tr></thead>
          <tbody>
            {lineas.map((l, i) => (
              <tr key={i}><td style={{ whiteSpace: 'normal' }}>{l.descripcion}</td><td>{l.cantidad}</td><td>{usd(l.precio)}</td><td>{usd(l.cantidad * l.precio)}</td></tr>
            ))}
            <tr><td colSpan={3} style={{ textAlign: 'right' }}>Subtotal · IVA 15 % · <strong>Total</strong></td><td><strong>{usd(subtotal * (1 + IVA))}</strong></td></tr>
          </tbody>
        </table>
        <small style={{ color: '#718096' }}>Subtotal {usd(subtotal)} + IVA {usd(subtotal * IVA)}. Las guías van en las observaciones de la factura.</small>
      </div>
    </FormModal>
  );
}
