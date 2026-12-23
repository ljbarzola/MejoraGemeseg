import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Receipt, Trash2 } from 'lucide-react';
import FormModal from '../common/FormModal';
import ConfirmDialog from '../common/ConfirmDialog';
import { useToast } from '../../contexts/ToastContext';
import {
  AYUDA_NOVEDAD_COBRO, ETIQUETA_NOVEDAD_COBRO, UNIDAD_NOVEDAD_COBRO, getHechosCobro, guardarHechosCobro, quitarNovedadCobro,
  registrarNovedadCobro, tituloNovedad, type HechosCobro, type NovedadCobro, type TipoNovedadCobro,
} from '../../services/custodiaCobro.service';
import { fechaHoraEC } from '../../utils/formatoCampo';
import { mensajeDeError } from './ClienteSelect';
import Selector from '../common/Selector';
import HoraInput from '../common/HoraInput';
import DateInput from '../common/DateInput';
import '../../styles/custodiaMonitoreo.css';
import '../common/controlesPropios.css';

const TIPOS = Object.keys(ETIQUETA_NOVEDAD_COBRO) as TipoNovedadCobro[];
const rotulo: React.CSSProperties = { fontSize: '0.72rem', color: '#718096', fontWeight: 700, textTransform: 'uppercase' };
const horas = (h: number | null) => (h === null ? '—' : `${String(h).replace('.', ',')} h`);

/** ISO (UTC) → «YYYY-MM-DDTHH:mm» en hora de Ecuador (UTC-5), el formato de `datetime-local`. */
const aInputEcuador = (iso: string | null): string => (iso ? new Date(new Date(iso).getTime() - 5 * 3_600_000).toISOString().slice(0, 16) : '');
/** «YYYY-MM-DDTHH:mm» de Ecuador → ISO (UTC). */
const deInputEcuador = (v: string): string | null => (v ? new Date(`${v}:00-05:00`).toISOString() : null);

/**
 * «Novedades para cobrar» del viaje (Fase 2). Operaciones registra, EN CUALQUIER ESTADO (también cuando ya llegó), lo que
 * pasó y Contabilidad debe cobrar: espera extra, km adicionales, gasto adicional, custodio extra, pernocta… con cantidad y
 * detalle, nunca montos. Cada novedad avisa a Contabilidad, que la ve junto al viaje en Facturas → «Viajes por cobrar».
 * `abrirNueva` (un contador) abre el formulario desde el botón de la cabecera del detalle.
 */
export default function CobroHechosSeccion({ custodiaId, puedeEditar, abrirNueva = 0 }: { custodiaId: number; puedeEditar: boolean; abrirNueva?: number }) {
  const [h, setH] = useState<HechosCobro | null>(null);
  const [error, setError] = useState(false);
  const [nueva, setNueva] = useState(false);
  const [datos, setDatos] = useState(false);
  const [quitando, setQuitando] = useState<NovedadCobro | null>(null);
  const [errorQuitar, setErrorQuitar] = useState('');
  const { showToast } = useToast();
  const ref = useRef<HTMLDivElement>(null);

  const cargar = useCallback(() => {
    getHechosCobro(custodiaId).then((d) => { setH(d); setError(false); }).catch(() => setError(true));
  }, [custodiaId]);
  useEffect(() => { setH(null); cargar(); }, [cargar]);
  // Botón «Novedad para cobrar» de la cabecera: lleva a esta sección y abre el formulario.
  useEffect(() => {
    if (!abrirNueva) return;
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (puedeEditar) setNueva(true);
  }, [abrirNueva, puedeEditar]);

  async function quitar() {
    if (!quitando) return;
    setErrorQuitar('');
    try {
      setH(await quitarNovedadCobro(custodiaId, quitando.id));
      showToast('Novedad quitada', 'success');
    } catch (e) {
      setErrorQuitar(mensajeDeError(e, 'No se pudo quitar la novedad. Inténtalo de nuevo.'));
    } finally {
      setQuitando(null);
    }
  }

  return (
    <div ref={ref} id="novedades-cobro" style={{ padding: 14, background: '#fffaf0', borderRadius: 10, border: '1px solid #fbd38d', scrollMarginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
        <div>
          <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#1e3a5f', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Receipt size={16} aria-hidden="true" /> Novedades para cobrar {h ? `(${h.novedades.length})` : ''}
          </div>
          <div style={{ fontSize: '0.78rem', color: '#4a5568', marginTop: 2 }}>
            Lo que pasó en el viaje y se le debe cobrar al cliente. Contabilidad recibe un aviso y pone el precio. No escribas montos.
          </div>
        </div>
        {puedeEditar && h && (
          <button type="button" className="auth-btn" onClick={() => setNueva(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Plus size={16} /> Registrar novedad
          </button>
        )}
      </div>
      {error && <div style={{ fontSize: '0.82rem', color: '#c53030' }}>No se pudieron cargar las novedades. Cierra y vuelve a abrir el viaje.</div>}
      {errorQuitar && <div style={{ fontSize: '0.82rem', color: '#c53030', marginBottom: 6 }} role="alert">{errorQuitar}</div>}
      {!h && !error && <div style={{ fontSize: '0.82rem', color: '#718096' }}>Cargando…</div>}
      {h && (
        <>
          {h.facturado && (
            <div style={{ fontSize: '0.8rem', color: '#975a16', marginBottom: 8 }}>
              Este viaje ya está en la factura {h.facturaNumero ?? '(borrador)'}. Una novedad nueva igual avisa a Contabilidad para cobrarla aparte.
            </div>
          )}
          {h.novedades.length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: '#718096', padding: '6px 0' }}>
              Sin novedades. Si el cliente hizo esperar, hubo km de más, un gasto adicional, un custodio extra o una pernocta, regístralo con «Registrar novedad».
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {h.novedades.map((n) => (
                <div key={n.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', background: '#fff', borderRadius: 8, border: '1px solid #feebc8' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#1e3a5f' }}>{tituloNovedad(n)}</div>
                    <div style={{ fontSize: '0.85rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.detalle}</div>
                    {(n.registradoPor || n.registradoEn) && (
                      <div style={{ fontSize: '0.72rem', color: '#718096', marginTop: 2 }}>
                        {n.registradoPor ?? ''}{n.registradoEn ? ` · ${fechaHoraEC(n.registradoEn)}` : ''}
                      </div>
                    )}
                  </div>
                  {puedeEditar && !h.facturado && (
                    <button type="button" className="btn-icon" aria-label={`Quitar la novedad ${tituloNovedad(n)}`} title="Quitar (si se registró por error)" onClick={() => setQuitando(n)}>
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginTop: 12, paddingTop: 10, borderTop: '1px dashed #fbd38d' }}>
            <Dato etiqueta="Hora solicitada" valor={h.horaProgramada ? fechaHoraEC(h.horaProgramada) : 'No guardada'} />
            <Dato etiqueta="Salida real" valor={h.salidaReal ? fechaHoraEC(h.salidaReal) : '—'} />
            <Dato etiqueta="Retraso en la salida" valor={h.esperaCalculadaHoras !== null ? `${horas(h.esperaCalculadaHoras)} (calculado)` : '—'} />
            <Dato etiqueta="Guía firmada" valor={h.guiaFirmada.digital ? 'Sí (firma digital)' : h.guiaFirmada.manual ? 'Sí (confirmada)' : 'No'} />
          </div>
          {h.observacionesConta && (
            <div style={{ marginTop: 8 }}>
              <div style={rotulo}>Observaciones para Contabilidad</div>
              <div style={{ fontSize: '0.86rem', whiteSpace: 'pre-wrap' }}>{h.observacionesConta}</div>
            </div>
          )}
          {puedeEditar && (
            <button type="button" className="monitoreo-enlace-btn" onClick={() => setDatos(true)} style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Pencil size={12} aria-hidden="true" /> Corregir hora solicitada, guía firmada u observaciones
            </button>
          )}
        </>
      )}
      {nueva && h && <NovedadModal h={h} onClose={() => setNueva(false)} onGuardado={(d) => { setH(d); setNueva(false); }} />}
      {datos && h && <DatosCobroModal h={h} onClose={() => setDatos(false)} onGuardado={(d) => { setH(d); setDatos(false); }} />}
      {quitando && (
        <ConfirmDialog
          title="Quitar la novedad"
          message={`¿Quitar «${tituloNovedad(quitando)}»? Hazlo solo si se registró por error: Contabilidad ya no la verá para cobrar.`}
          confirmLabel="Quitar"
          onConfirm={quitar}
          onCancel={() => setQuitando(null)}
        />
      )}
    </div>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div>
      <div style={rotulo}>{etiqueta}</div>
      <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>{valor}</div>
    </div>
  );
}

/** Registrar una novedad para cobrar: qué pasó, cuánto (horas, km…) y el detalle. Sin montos. */
function NovedadModal({ h, onClose, onGuardado }: { h: HechosCobro; onClose: () => void; onGuardado: (d: HechosCobro) => void }) {
  const { showToast } = useToast();
  const [tipo, setTipo] = useState<TipoNovedadCobro>('ESPERA_CLIENTE');
  const [cantidad, setCantidad] = useState('');
  const [detalle, setDetalle] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const unidad = UNIDAD_NOVEDAD_COBRO[tipo];
  const n = cantidad.trim() === '' ? null : Number(cantidad.replace(',', '.'));
  const cantidadMal = !!unidad && cantidad.trim() !== '' && !(n !== null && Number.isFinite(n) && n > 0 && n <= unidad.max);

  async function guardar() {
    setError('');
    if (unidad && (n === null || cantidadMal)) { setError(`Escribe ${unidad.larga.toLowerCase()} (un número mayor que 0 y hasta ${unidad.max}).`); return; }
    if (detalle.trim().length < 3) { setError('Cuenta brevemente qué pasó.'); return; }
    setGuardando(true);
    try {
      const d = await registrarNovedadCobro(h.custodiaId, { tipo, cantidad: unidad ? n : null, detalle: detalle.trim() });
      showToast('Novedad registrada. Contabilidad recibió el aviso.', 'success');
      onGuardado(d);
    } catch (e) {
      setError(mensajeDeError(e, 'No se pudo registrar la novedad. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title={`Novedad para cobrar · ${h.numeroGuia}`}
      descripcion="Registra lo que pasó para que Contabilidad lo cobre al cliente. No pongas montos: el precio lo define Contabilidad."
      onClose={onClose} onSubmit={guardar} submitLabel="Registrar y avisar a Contabilidad" saving={guardando} error={error} tamano="sm"
    >
      <div className="form-group">
        <label htmlFor="nc-tipo">¿Qué pasó? *</label>
        <Selector id="nc-tipo" value={tipo} onChange={(e) => { setTipo(e.target.value as TipoNovedadCobro); setCantidad(''); }}>
          {TIPOS.map((t) => <option key={t} value={t}>{ETIQUETA_NOVEDAD_COBRO[t]}</option>)}
        </Selector>
        <small style={{ color: '#718096' }}>{AYUDA_NOVEDAD_COBRO[tipo]}</small>
      </div>
      {unidad && (
        <div className="form-group">
          <label htmlFor="nc-cantidad">{unidad.larga} *</label>
          <input id="nc-cantidad" inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder={tipo === 'ESPERA_CLIENTE' ? 'Ej: 2' : 'Ej: 1'} aria-invalid={cantidadMal} />
          {tipo === 'ESPERA_CLIENTE' && h.esperaCalculadaHoras !== null && (
            <small style={{ color: '#718096' }}>
              La salida se retrasó {horas(h.esperaCalculadaHoras)} respecto a la hora solicitada.{' '}
              <button type="button" className="monitoreo-enlace-btn" onClick={() => setCantidad(String(h.esperaCalculadaHoras))}>Usar ese dato</button>
            </small>
          )}
        </div>
      )}
      <div className="form-group">
        <label htmlFor="nc-detalle">Detalle *</label>
        <textarea id="nc-detalle" rows={3} maxLength={300} value={detalle} onChange={(e) => setDetalle(e.target.value)}
          placeholder={tipo === 'ESPERA_CLIENTE' ? 'Ej: En el puerto liberaron el contenedor 2 horas tarde; el custodio esperó en la garita.' : 'Ej: Qué pasó, dónde y por qué.'} />
      </div>
      {h.delCampo.length > 0 && (
        <details>
          <summary style={{ fontSize: '0.82rem', color: '#1e3a5f', cursor: 'pointer' }}>Lo que el custodio avisó desde el celular ({h.delCampo.length})</summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.82rem' }}>
            {h.delCampo.map((c, i) => <li key={i}><strong>{c.tipo}</strong> · {fechaHoraEC(c.ocurridoEn)}{c.texto ? `: ${c.texto}` : ''}</li>)}
          </ul>
        </details>
      )}
    </FormModal>
  );
}

/** Hora solicitada, guía firmada y observaciones para Contabilidad (lo demás del viaje para el cobro). */
function DatosCobroModal({ h, onClose, onGuardado }: { h: HechosCobro; onClose: () => void; onGuardado: (d: HechosCobro) => void }) {
  const { showToast } = useToast();
  const [hora, setHora] = useState(aInputEcuador(h.horaProgramada));
  const [firmada, setFirmada] = useState(h.guiaFirmada.manual === true);
  const [obs, setObs] = useState(h.observacionesConta);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      const d = await guardarHechosCobro(h.custodiaId, {
        horaProgramada: deInputEcuador(hora),
        guiaFirmadaManual: h.guiaFirmada.digital ? h.guiaFirmada.manual : firmada ? true : null,
        observacionesConta: obs.trim(),
      });
      showToast('Datos guardados', 'success');
      onGuardado(d);
    } catch (e) {
      setError(mensajeDeError(e, 'No se pudieron guardar los datos. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title={`Datos para el cobro · ${h.numeroGuia}`}
      descripcion="La hora que pidió el cliente, si la guía está firmada y una nota para Contabilidad."
      onClose={onClose} onSubmit={guardar} submitLabel="Guardar" saving={guardando} error={error} tamano="sm"
    >
      <div className="form-group">
        <label htmlFor="ch-hora">Hora solicitada por el cliente</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <DateInput id="ch-hora" value={hora.slice(0, 10)} onChange={(f) => setHora(f ? `${f}T${hora.slice(11, 16) || '00:00'}` : '')} />
          <HoraInput id="ch-hora-hm" value={hora.slice(11, 16)} onChange={(hm) => { const f = hora.slice(0, 10); if (f) setHora(`${f}T${hm || '00:00'}`); }} />
        </div>
        <small style={{ color: '#718096' }}>Es la hora que se pidió; no cambia al marcar «Salió».</small>
      </div>
      <div className="form-group">
        <label>Guía firmada</label>
        {h.guiaFirmada.digital
          ? <small style={{ color: '#276749' }}>El cliente ya firmó en el celular: queda como «Sí (firma digital)».</small>
          : (
            <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
              <input type="checkbox" className="chk-propio" checked={firmada} onChange={(e) => setFirmada(e.target.checked)} />
              Confirmo que la guía está firmada (en papel)
            </label>
          )}
      </div>
      <div className="form-group">
        <label htmlFor="ch-obs">Observaciones para Contabilidad</label>
        <textarea id="ch-obs" rows={3} value={obs} maxLength={1000} onChange={(e) => setObs(e.target.value)} placeholder="Ej: El cliente pidió factura aparte para este viaje." />
      </div>
    </FormModal>
  );
}
