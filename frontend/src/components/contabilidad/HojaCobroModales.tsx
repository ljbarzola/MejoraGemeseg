import { useEffect, useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import CustodiaModal from '../ventas/cotizador/CustodiaModal';
import { cotizadorDeViaje } from './cotizadorViaje';
import { usePermissions } from '../../hooks/usePermissions';
import './hoja-cobro.css';
import DesglosePrecio from '../ventas/cotizador/DesglosePrecio';
import { calculoDeSugerencia, useCalculoGuardado } from './calculoPrecio';
import { borradorDe, motivoConBorrador, totalBorrador, partesDe, type PartesSugerencia } from './borradorPrecio';
import { AlertTriangle, CheckCircle2, Search, UserPlus } from 'lucide-react';
import FormModal from '../common/FormModal';
import FacturaDetalleModal from './FacturaDetalleModal';
import CampoEmpresa from './CampoEmpresa';
import { useToast } from '../../contexts/ToastContext';
import { tituloNovedad } from '../../services/custodiaCobro.service';
import { buscarClientesContab, type ClienteBusqueda } from '../../services/contabilidad.service';
import {
  facturarViajesCobrados, guardarPreciosCobro, vincularClienteViajes, type FilaCobro, type Sugerencia,
} from '../../services/contabilidad-cobro-viajes.service';
import { mensajeDe, plural } from '../../utils/facturacion';
import { fechaHoraEC } from '../../utils/formatoCampo';

const usd = (n: number | null) => (n === null ? '—' : `$ ${n.toFixed(2)}`);
const num = (t: string): number | null => (t.trim() === '' ? null : Number(t.replace(',', '.')));
const montoMal = (t: string) => t.trim() !== '' && !(Number.isFinite(num(t)) && num(t)! >= 0 && num(t)! <= 1_000_000);
const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
export const IVA = 0.15;

/** Novedades para cobrar de un viaje, destacadas (las mismas que registró Operaciones). */
export function NovedadesCobroLista({ f, compacta = false }: { f: FilaCobro; compacta?: boolean }) {
  if (f.novedades.length === 0) return <div style={{ fontSize: '0.84rem', color: '#718096' }}>Operaciones no registró novedades para cobrar.</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compacta ? 0 : 6 }}>
      {compacta ? f.novedades.map((n) => (
        <details key={n.id} className="pc-nov">
          <summary><b>{tituloNovedad(n)}</b>{n.detalle && <span> · {n.detalle}</span>}</summary>
          <div className="pc-nov-detalle">
            {n.detalle}
            {(n.registradoPor || n.registradoEn) && <small>{n.registradoPor ?? ''}{n.registradoEn ? ` · ${fechaHoraEC(n.registradoEn)}` : ''}</small>}
          </div>
        </details>
      )) : f.novedades.map((n) => (
        <div key={n.id} style={{ background: '#fffaf0', border: '1px solid #fbd38d', borderRadius: 8, padding: '8px 10px' }}>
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

/** Cómo se llama cada fuente en la frase de una sugerencia única. */
const FRASE_UNICA: Record<Sugerencia['origen'], string> = {
  COTIZACION: 'Sugerido por la cotización', CLIENTE: 'Último precio a este cliente', RUTA: 'Referencia de la ruta (otro cliente)', COTIZADOR: 'Calculado con el cotizador',
};

/**
 * De dónde sale el precio sugerido (2026-12-30, Leidy: «¿qué son esas 2 opciones “según la cotización”?»). Cada fuente lleva
 * su etiqueta de color; las líneas de una misma cotización van juntas bajo su número y fecha, con su descripción real y su
 * precio, y la mejor ya elegida. Con una sola sugerencia no hay nada que elegir: solo se dice cuánto y de dónde sale.
 */
function FuentesPrecio({ opciones, elegida, onElegir, onCotizador, onVerFactura, faltan = [], guardado = null }: {
  opciones: Sugerencia[]; elegida: Sugerencia | null; onElegir: (s: Sugerencia) => void; onCotizador: () => void; onVerFactura: (id: number) => void;
  /** Lo que le falta al viaje para que la app calcule sola el borrador con el cotizador. */
  faltan?: string[];
  /** El viaje ya tiene precio guardado: se dice cuál y si salió del cotizador. */
  guardado?: { monto: number; extras: number; conCotizador: boolean } | null;
}) {
  const items = opciones.map((s) => ({ s, p: partesDe(s) }));
  type Item = (typeof items)[number];
  const grupos: { cot?: PartesSugerencia['cotizacion']; items: Item[] }[] = [];
  for (const x of items) {
    const numero = x.p.cotizacion?.numero;
    const g = numero ? grupos.find((y) => y.cot?.numero === numero) : undefined;
    if (g) g.items.push(x);
    else grupos.push({ cot: x.p.cotizacion, items: [x] });
  }
  const etiqueta = (s: Sugerencia, p: PartesSugerencia) => (
    <span className={`pc-tag pc-tag--${s.origen.toLowerCase()}`}>{p.cotizacion ? `${p.fuente} ${p.cotizacion.numero}` : p.fuente}</span>
  );
  // De qué registro concreto sale (2026-12-30, Leidy: «ese $150 salió de otra custodia, pero no la veo»).
  const procedencia = (s: Sugerencia, p: PartesSugerencia, conTexto = true) => (conTexto && p.procedencia) || p.facturaId || s.entrada ? (
    <span className="pc-proc">
      {conTexto && p.procedencia && <span>De: {p.procedencia}</span>}
      {p.facturaId && (
        <button type="button" className="pc-enlace" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onVerFactura(p.facturaId!); }}>Ver factura</button>
      )}
      {s.entrada && !s.automatico && !s.calculo && <span className="pc-param">con los datos del cotizador</span>}
    </span>
  ) : null;
  // Desglose del cálculo automático: los mismos conceptos que muestra el cotizador.
  const fila = ({ s, p }: Item, conEtiqueta: boolean) => {
    const sel = elegida?.texto === s.texto;
    return (
      <label key={s.texto} className={`pc-op${sel ? ' pc-op--sel' : ''}`}>
        <input type="radio" className="radio-propio" name="hc-borrador" checked={sel} onChange={() => onElegir(s)} />
        <span className="pc-op-texto">
          {conEtiqueta && etiqueta(s, p)}
          {p.titulo && <span className="pc-op-titulo">{p.titulo}</span>}
          {p.detalle && !s.automatico && <small>{p.detalle}</small>}
          {procedencia(s, p, conEtiqueta && !s.automatico)}
        </span>
        <strong className="pc-op-monto">{usd(totalBorrador(s))}{s.adicionales && <small className="pc-partes">viaje {usd(s.monto)} + adicionales {usd(s.adicionales.monto)}</small>}</strong>
      </label>
    );
  };
  const unica = items.length === 1 ? items[0] : null;
  return (
    <div className="pc-fuentes">
      <div className="pc-fuentes-cab">
        <span className="pc-rotulo">{guardado ? 'Precio guardado' : 'Precio sugerido'}</span>
        <button type="button" className="btn-secondary pc-cotizador" onClick={onCotizador}><Calculator size={14} /> Calcular con el cotizador</button>
      </div>
      {guardado && (
        <div className="pc-unica">
          <div className="pc-unica-linea">
            <span className={`pc-tag pc-tag--${guardado.conCotizador ? 'cotizador' : 'ruta'}`}>{guardado.conCotizador ? 'Cotizador' : 'A mano'}</span>
            <span>{guardado.conCotizador ? 'Calculado con el cotizador' : 'Escrito a mano'}: <strong>{usd(guardado.monto + guardado.extras)}</strong>{guardado.extras > 0 && <> (viaje {usd(guardado.monto)} + adicionales {usd(guardado.extras)})</>}</span>
          </div>
          <small>{guardado.conCotizador ? 'Ábrelo para revisar o cambiar sus datos y extras.' : 'Puedes calcularlo con el cotizador y reemplazarlo.'}</small>
        </div>
      )}
      {!guardado && items.length === 0 && faltan.length === 0 && <div className="pc-vacio">Sin referencia: escribe el precio o calcúlalo con el cotizador.</div>}
      {faltan.length > 0 && (
        <div className="pc-falta">No se pudo calcular solo con el cotizador porque falta {faltan.join('; ')}{faltan.some((f) => f.includes('en el cotizador')) ? '.' : '. Complétalo en el cotizador.'}</div>
      )}
      {unica && (
        <div className="pc-unica">
          <div className="pc-unica-linea">
            {/* La frase ya dice «Calculado con el cotizador»: la etiqueta queda corta. */}
            {unica.s.origen === 'COTIZADOR' ? <span className="pc-tag pc-tag--cotizador">Cotizador</span> : etiqueta(unica.s, unica.p)}
            <span>{FRASE_UNICA[unica.s.origen]}{unica.p.cotizacion ? ` (${unica.p.cotizacion.fecha})` : ''}: <strong>{usd(totalBorrador(unica.s))}</strong>{unica.s.adicionales && <> (viaje {usd(unica.s.monto)} + adicionales {usd(unica.s.adicionales.monto)})</>}</span>
          </div>
          {!unica.s.automatico && (unica.p.titulo || unica.p.detalle) && <small>{[unica.p.titulo, unica.p.detalle].filter(Boolean).join(' · ')}</small>}
          {procedencia(unica.s, unica.p, !unica.s.automatico)}
        </div>
      )}
      {!unica && grupos.map((g) => (g.cot && g.items.length > 1 ? (
        <div key={g.cot.numero} className="pc-grupo" role="radiogroup" aria-label={`Líneas de la cotización ${g.cot.numero}`}>
          <div className="pc-grupo-cab">
            <span className="pc-tag pc-tag--cotizacion">Cotización</span>
            <span>Según la cotización <strong>{g.cot.numero}</strong> ({g.cot.fecha})</span>
          </div>
          {g.items[0].p.procedencia && <span className="pc-proc"><span>De: {g.items[0].p.procedencia}</span></span>}
          <div className="pc-ayuda">La cotización tiene {g.items.length} servicios parecidos: elige el que corresponde a este viaje.</div>
          {g.items.map((x) => fila(x, false))}
        </div>
      ) : g.items.map((x) => fila(x, true))))}
    </div>
  );
}

/** «Valores tomados de la cotización N» / «del cálculo de GEM-00xx»: de dónde salen los datos que se precargan en el cotizador. */
function origenDeValores(s: Sugerencia): string {
  if (s.cotizacion) return `Valores tomados de la cotización ${s.cotizacion.numero} (${s.cotizacion.fecha})`;
  if (s.viaje) return `Valores tomados del cálculo de ${s.viaje.numeroGuia}${s.factura ? ` (${s.factura.fecha})` : ''}`;
  if (s.automatico) return `Valores calculados con los datos del viaje (${s.automatico.fuenteKm}${s.automatico.origenFuente ? `; origen: ${s.automatico.origenFuente}` : ''})`;
  if (s.origen === 'COTIZADOR') return 'Valores de tu último cálculo';
  return '';
}

/** Texto sugerido para el detalle de los adicionales (sale en la factura): «Espera extra del cliente: 2 h; Km adicionales: 35 km». */
const detalleSugerido = (f: FilaCobro) => f.novedades.map((n) => tituloNovedad(n)).join('; ');

/**
 * Poner o ajustar el precio de uno o varios viajes (un lote), viendo sus novedades para cobrar. El motivo es obligatorio
 * y queda en la bitácora de cada viaje. Con un solo viaje se parte de su precio actual; con varios, lo escrito se aplica a todos.
 */
export function PrecioCobroModal({ viajes, onClose, onGuardado }: { viajes: FilaCobro[]; onClose: () => void; onGuardado: () => void }) {
  const { showToast } = useToast();
  const { canWrite } = usePermissions();
  const uno = viajes.length === 1 ? viajes[0] : null;
  // Borradores de precio (cotización, historial y lo calculado aquí): el primero llega ya escrito.
  const [opciones, setOpciones] = useState<Sugerencia[]>(uno && uno.precioBase === null ? uno.sugerencias ?? [] : []);
  const [ref, setRef] = useState<Sugerencia | null>(uno ? borradorDe(uno) : null);
  const [calculadora, setCalculadora] = useState(false);
  const [base, setBase] = useState(uno?.precioBase != null ? String(uno.precioBase) : ref ? String(ref.monto) : '');
  // Sin precio guardado y con borrador del cotizador, sus adicionales llegan ya escritos en la segunda línea.
  const adicInicial = uno && uno.precioBase === null && ref?.origen === 'COTIZADOR' ? ref.adicionales ?? { monto: 0, detalle: '' } : null;
  const [extras, setExtras] = useState(adicInicial ? (adicInicial.monto > 0 ? String(adicInicial.monto) : '') : uno && uno.precioExtras > 0 ? String(uno.precioExtras) : '');
  const [detalle, setDetalle] = useState(adicInicial ? adicInicial.detalle : uno ? uno.extrasDetalle || detalleSugerido(uno) : '');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const facturados = viajes.filter((v) => v.facturaId);
  const conNovedades = viajes.filter((v) => v.novedades.length > 0);
  const mal = montoMal(base) || montoMal(extras);
  const total = (num(base) ?? uno?.precioBase ?? 0) + (num(extras) ?? 0);
  const igualAlBorrador = !!ref && num(base) === ref.monto;
  // Lo que sale del cotizador trae el viaje y sus adicionales por separado: cada uno va a su línea de la factura.
  const usar = (s: Sugerencia) => {
    setRef(s); setBase(String(s.monto)); setError('');
    if (s.origen === 'COTIZADOR') { setExtras(s.adicionales ? String(s.adicionales.monto) : ''); setDetalle(s.adicionales?.detalle ?? ''); }
  };
  const [facturaVer, setFacturaVer] = useState<number | null>(null);
  // El cotizador parte de los datos con que se calculó la sugerencia elegida (o la primera que los tenga).
  // Con precio guardado (2026-12-30, Leidy: «guardé el precio y ya no pude entrar al cotizador»): se reabre con los datos con
  // que se calculó, tal cual, y se puede recalcular y volver a guardar mientras el viaje no esté en una factura.
  const guardado = uno?.cotizadorGuardado ?? null;
  const heredada = ref?.entrada ? ref : guardado ? null : opciones.find((o) => o.entrada) ?? null;
  const deDonde = heredada ? origenDeValores(heredada) : guardado ? 'Valores con que se calculó el precio guardado' : '';
  const entradaCotizador = heredada?.entrada ?? guardado?.entrada ?? null;
  const exactaCotizador = heredada ? !!heredada.automatico || !!heredada.extrasLibres : !!guardado;
  const libresCotizador = heredada ? heredada.extrasLibres ?? [] : guardado?.extrasLibres ?? [];
  // Sin tocar el precio guardado, sus datos del cotizador se conservan al volver a guardar (si no, quedarían borrados).
  const sigueGuardado = !ref && !!guardado && num(base) === uno?.precioBase;
  // Un solo lugar para los adicionales (2026-12-30): si el precio sale del cotizador, se cambian allí (aquí solo se ven).
  const delCotizador = !!uno && ((ref?.origen === 'COTIZADOR' && igualAlBorrador) || sigueGuardado);
  // Un solo camino (2026-12-31, Leidy: «ver detalle, ver el cálculo… se pierde»): si el precio sale del cotizador, la
  // ventana muestra su cálculo y «Editar cálculo»; si no, de dónde sale y «Calcular con el cotizador». Los campos quedan
  // detrás de «Ajustar a mano» para no competir con el cálculo, abiertos cuando no hay nada calculado.
  const calcRef = igualAlBorrador ? calculoDeSugerencia(ref) : null;
  const calcGuardado = useCalculoGuardado(!calcRef && sigueGuardado && guardado ? guardado.entrada : null);
  const delCotizadorVisible = !!uno && (!!calcRef || (sigueGuardado && !!guardado));
  const calculoVisto = calcRef ?? calcGuardado.datos;
  const totalGuardado = uno && uno.precioBase !== null ? Math.round((uno.precioBase + uno.precioExtras) * 100) / 100 : null;
  const difiereGuardado = !calcRef && calculoVisto && totalGuardado !== null && Math.abs(calculoVisto.total.precioSinIva - totalGuardado) >= 0.01;
  const [manual, setManual] = useState(() => !uno || (!borradorDe(uno) && !(uno.cotizadorGuardado && uno.precioBase !== null)));
  const otras = opciones.filter((o) => o.texto !== ref?.texto);
  const bloqueo = uno?.facturaId
    ? uno.facturaNumero
      ? `Ya está facturado (Factura ${uno.facturaNumero}): para cambiar el precio, primero anula la factura.`
      : 'Está en un borrador de factura: quita el viaje del borrador para cambiar el precio.'
    : '';

  async function guardar() {
    setError('');
    if (facturados.length) { setError(`Ya están facturados: ${facturados.map((v) => v.numeroGuia).join(', ')}. Quítalos de la selección.`); return; }
    if (base.trim() === '' && extras.trim() === '') { setError('Escribe el valor base o los adicionales.'); return; }
    if (base.trim() !== '' && !montoMal(base) && !(num(base)! > 0)) { setError('El precio debe ser mayor que $0.'); return; }
    if (mal) { setError('Los montos deben ser números entre 0 y 1.000.000.'); return; }
    if ((num(extras) ?? 0) > 0 && !detalle.trim()) { setError('Escribe qué se cobra en los adicionales (sale en la factura).'); return; }
    if (!igualAlBorrador && motivo.trim().length < 3) { setError(ref ? 'El precio no es el del borrador: escribe el motivo (mínimo 3 letras).' : 'Escribe el motivo del precio o del ajuste (mínimo 3 letras).'); return; }
    setGuardando(true);
    try {
      await guardarPreciosCobro({
        custodiaIds: viajes.map((v) => v.id),
        ...(base.trim() !== '' ? { precioBase: num(base) } : {}),
        ...(extras.trim() !== '' || uno ? { precioExtras: num(extras) ?? 0 } : {}),
        ...(detalle.trim() !== '' || uno ? { extrasDetalle: detalle.trim() } : {}),
        motivo: ref ? motivoConBorrador(motivo.trim(), ref, igualAlBorrador) : motivo.trim(),
        // Los datos del cotizador viajan con el precio (si se confirma tal cual) para que el siguiente viaje los herede.
        ...(igualAlBorrador && ref?.entrada ? { cotizador: { entrada: ref.entrada, precioSinIva: totalBorrador(ref), extrasLibres: ref.extrasLibres ?? [] } } : {}),
        ...(sigueGuardado && guardado ? { cotizador: { entrada: guardado.entrada, precioSinIva: guardado.precioSinIva ?? uno!.precioBase!, extrasLibres: guardado.extrasLibres } } : {}),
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
    <>
    <FormModal avisarAlDescartar
      title={uno ? `Precio del viaje ${uno.numeroGuia}` : `Precio de ${viajes.length} viajes`}
      descripcion={uno
        ? delCotizador
          ? 'Sin IVA. El viaje y sus adicionales van en dos líneas de la factura.'
          : 'Sin IVA. Suma en adicionales lo que corresponda por las novedades.'
        : 'Se aplica el mismo valor a cada viaje marcado, antes de IVA. Cada viaje guarda su propio registro del cambio con el motivo.'}
      onClose={onClose} onSubmit={guardar} submitLabel={igualAlBorrador ? 'Confirmar precio' : 'Guardar precio'} saving={guardando} error={error} tamano="md" soloLectura={!!bloqueo} sinCancelar={!!bloqueo}
    >
      {uno && (
        <>
          <div style={{ fontSize: '0.78rem', color: '#718096', marginBottom: 10 }}>
            {TIPO_LABEL[uno.tipo] ?? uno.tipo} · {uno.origen || 'origen sin dato'} → {uno.destino || 'destino sin dato'}<br />
            Salió {uno.salida ? fechaHoraEC(uno.salida) : '—'} · llegó {uno.llegada ? fechaHoraEC(uno.llegada) : '—'}
            {uno.datosViaje && <> · {uno.datosViaje.dias} {uno.datosViaje.dias === 1 ? 'día' : 'días'} · {uno.datosViaje.custodios} {uno.datosViaje.custodios === 1 ? 'custodio' : 'custodios'}{uno.datosViaje.chofer ? ' y chofer' : ''}{uno.datosViaje.placa ? ` · placa ${uno.datosViaje.placa}` : ''}</>}
            {uno.kmExtra ? ` · ${uno.kmExtra} km adicionales` : ''}
          </div>
          {bloqueo && <div className="pc-falta" style={{ marginBottom: 12 }}>{bloqueo}</div>}
          {delCotizadorVisible ? (
            <section className="pc-calc" aria-label="Cálculo del precio">
              <div className="pc-calc-cab">
                <span className="pc-tag pc-tag--cotizador">Cotizador</span>
                <span className="pc-calc-titulo">{sigueGuardado ? 'Precio guardado, calculado con el cotizador' : 'Calculado con el cotizador'}</span>
                {!bloqueo && (
                  <button type="button" className="btn-secondary pc-cotizador" onClick={() => setCalculadora(true)}><Calculator size={14} /> Editar cálculo</button>
                )}
              </div>
              {calculoVisto
                ? <DesglosePrecio calculo={calculoVisto.total} viaje={calculoVisto.viaje} notas={ref?.automatico?.notas} />
                : calcGuardado.error ? <div className="pc-falta">{calcGuardado.error}</div> : <div className="hc-chico">Calculando…</div>}
              {difiereGuardado && (
                <div className="pc-falta">Con las tarifas de hoy daría {usd(calculoVisto!.total.precioSinIva)}; el precio guardado es {usd(totalGuardado)}. Si quieres el nuevo, ábrelo con «Editar cálculo» y confírmalo.</div>
              )}
              {!bloqueo && otras.length > 0 && (
                <details className="pc-otras">
                  <summary>Otras referencias de precio ({otras.length})</summary>
                  <FuentesPrecio opciones={opciones} elegida={ref} onElegir={usar} onCotizador={() => setCalculadora(true)} onVerFactura={setFacturaVer} />
                </details>
              )}
            </section>
          ) : !bloqueo && (
            <FuentesPrecio opciones={opciones} elegida={ref} onElegir={usar} onCotizador={() => setCalculadora(true)} onVerFactura={setFacturaVer} faltan={uno.faltanCotizador ?? []}
              guardado={uno.precioBase !== null ? { monto: uno.precioBase, extras: uno.precioExtras, conCotizador: !!guardado } : null} />
          )}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#975a16', textTransform: 'uppercase', marginBottom: 4 }}>Novedades para cobrar de Operaciones</div>
          <NovedadesCobroLista f={uno} compacta />
          {!uno.firmada && <div style={{ fontSize: '0.8rem', color: '#b7791f', marginTop: 6 }}>Aviso: falta la guía firmada (no impide cobrar).</div>}
        </div>
        </>
      )}
      {!uno && (
        <p style={{ margin: '0 0 10px', fontSize: '0.82rem', color: '#4a5568' }}>
          Viajes: {viajes.map((v) => v.numeroGuia).join(', ')}.
          {conNovedades.length > 0 && <> <strong style={{ color: '#975a16' }}>{conNovedades.map((v) => v.numeroGuia).join(', ')} {conNovedades.length === 1 ? 'tiene' : 'tienen'} novedades para cobrar:</strong> ajústalos uno por uno para sumarlas.</>}
        </p>
      )}
      {!bloqueo && (
      <details className="pc-manual" open={manual} onToggle={(e) => setManual((e.currentTarget as HTMLDetailsElement).open)}>
        {uno && <summary>Ajustar a mano{!manual && <span className="pc-manual-resumen"> · Viaje {usd(num(base))} + adicionales {usd(num(extras) ?? 0)} = {usd(total)} sin IVA</span>}</summary>}
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="hc-base">Valor base por viaje (sin IVA){uno ? '' : ' *'}{igualAlBorrador && <span className="status-badge pc-badge-borrador" style={{ marginLeft: 8 }}>Borrador</span>}</label>
          <input id="hc-base" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} placeholder="Ej: 85.00" aria-invalid={montoMal(base)} />
          {uno && uno.precioBase !== null && <small style={{ color: '#718096' }}>Actual: {usd(uno.precioBase)}</small>}
        </div>
        <div className="form-group">
          <label htmlFor="hc-extras">Adicionales por novedades (sin IVA)</label>
          <input id="hc-extras" inputMode="decimal" value={extras} onChange={(e) => setExtras(e.target.value)} placeholder={delCotizador ? '0.00' : 'Ej: 20.00'} aria-invalid={montoMal(extras)}
            readOnly={delCotizador} className={delCotizador ? 'hc-solo-lectura' : undefined} />
          {uno && <small style={{ color: '#718096' }}>Total del viaje: {usd(total)} + IVA</small>}
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="hc-detalle">Qué se cobra en los adicionales (sale en la factura)</label>
        <input id="hc-detalle" value={detalle} maxLength={300} onChange={(e) => setDetalle(e.target.value)} placeholder={delCotizador ? 'Sin adicionales' : 'Ej: Espera extra del cliente: 2 h a $10 la hora'}
          readOnly={delCotizador} className={delCotizador ? 'hc-solo-lectura' : undefined} />
      </div>
      <div className="form-group">
        <label htmlFor="hc-motivo">{igualAlBorrador ? 'Motivo (opcional)' : 'Motivo *'}</label>
        <input id="hc-motivo" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: Tarifa acordada; 2 h de espera a $10 según contrato" />
        <small style={{ color: '#718096' }}>Queda en la bitácora: quién, cuándo, de cuánto a cuánto y por qué.</small>
      </div>
      </details>
      )}
    </FormModal>
    {calculadora && uno && (
      <CustodiaModal externo={{ ...cotizadorDeViaje(uno, entradaCotizador, deDonde, exactaCotizador, { extrasLibres: libresCotizador, guardado: !heredada && !!guardado }), puedeTarifas: canWrite('CONTABILIDAD') }} onClose={() => setCalculadora(false)}
        onConfirm={(linea, adicional) => {
          const datos = `${linea.entrada.kmIda} km, ${linea.entrada.agentes} custodios, ${linea.entrada.choferes} chofer, región ${linea.entrada.region}, ganancia ${linea.resultado.margenPct} % del costo`;
          const s: Sugerencia = {
            monto: adicional?.viaje ?? linea.resultado.precioSinIva, origen: 'COTIZADOR', detalle: datos, entrada: linea.entrada, extrasLibres: adicional?.extrasLibres ?? [],
            ...(adicional && adicional.adicionales > 0 ? { adicionales: { monto: adicional.adicionales, detalle: adicional.detalleAdicionales } } : {}),
            ...(adicional ? { calculo: { total: adicional.calculo, viaje: adicional.calculoViaje } } : {}), texto: `Calculado con el cotizador: $${linea.resultado.precioSinIva.toFixed(2)} (${datos})` };
          setOpciones((o) => [...o.filter((x) => x.origen !== 'COTIZADOR' || !!x.automatico), s]);
          usar(s);
          setCalculadora(false);
        }} />
    )}
    {facturaVer !== null && <FacturaDetalleModal facturaId={facturaVer} puedeEscribir={false} onClose={() => setFacturaVer(null)} onCambio={() => undefined} />}
    </>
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
  const sinPrecio = viajes.filter((v) => !((v.precioBase ?? 0) > 0));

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
      const extra = r.viajes > viajes.length ? ` (y ${r.viajes - viajes.length} ${plural(r.viajes - viajes.length, 'viaje')} más con ese nombre)` : '';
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
    <FormModal avisarAlDescartar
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
                  {!buscando && resultados.length === 0 && <small style={{ color: '#718096' }}>No hay clientes con ese nombre. Usa «Crear cliente».</small>}
                  {resultados.map((c) => (
                    <button key={c.id} type="button" className="btn-secondary" disabled={guardando} onClick={() => vincular(c.id)}
                      style={{ textAlign: 'left', padding: '6px 10px', fontSize: '0.84rem', justifyContent: 'flex-start' }}>
                      <strong>{c.razonSocial || c.name}</strong>{c.ruc ? ` · ${c.ruc}` : ' · sin RUC'}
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
