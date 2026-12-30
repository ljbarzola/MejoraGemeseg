import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import ErrorBanner from '../../common/ErrorBanner';
import { calcularCustodia, getTarifasCustodia } from '../../../services/cotizador-custodia.service';
import {
  entradaInicial,
  lineaDesdeResultado,
  TIPOS_CUSTODIA,
  type TipoCustodia,
  type CotCustodiaLine,
  type EntradaCustodia,
  type ResultadoCustodia,
  type TarifasCustodia,
} from '../../../utils/cotizador/custodia';
import { money } from '../../../utils/cotizador/format';
import { lineasPorQue, numEc } from '../../../utils/cotizador/porQuePrecio';
import CustodiaMapa from './CustodiaMapa';
import DesglosePrecio from './DesglosePrecio';
import ExtrasViaje, { detalleAdicionales, notasDeExtras } from './ExtrasViaje';
import CustodiaTarifasSection from '../CustodiaTarifasSection';
import NumInput from './NumInput';
import '../../../styles/custodia.css';

const mensajeDe = (err: any, porDefecto: string) => {
  const m = err?.response?.data?.message;
  return (Array.isArray(m) ? m[0] : m) || porDefecto;
};

const pct = (n: number) => `${String(Math.round(n * 10) / 10).replace('.', ',')} %`;

function Campo({ etiqueta, ayuda, children }: { etiqueta: string; ayuda?: string; children: ReactNode }) {
  return (
    <div className="cus-campo">
      <label>
        <span>{etiqueta}</span>
        {children}
      </label>
      {ayuda && <small>{ayuda}</small>}
    </div>
  );
}

interface Props {
  /** Línea ya agregada que se quiere recalcular (se reemplaza, no se duplica). */
  inicial?: CotCustodiaLine | null;
  onClose: () => void;
  /** En Contabilidad también devuelve los extras con concepto libre (su suma va en «otros gastos»). */
  onConfirm: (linea: CotCustodiaLine, adicional?: AdicionalesViaje) => void;
  /** Fuera del Cotizador (precio de un viaje en Contabilidad): otra ruta de cálculo, datos del viaje y sin mapa. */
  externo?: {
    tarifas: typeof getTarifasCustodia;
    calcular: typeof calcularCustodia;
    entrada: (t: TarifasCustodia) => EntradaCustodia;
    titulo: string;
    textoConfirmar: string;
    /** Contabilidad con permiso de escritura: botón «Tarifas» que abre la configuración encima, sin salir del cotizador. */
    puedeTarifas?: boolean;
    /** Km reales del viaje (si los hay) y de dónde salen; se ponen en «Km de ida» si aún está vacío. */
    kmReales?: () => Promise<{ km: number; fuente: string } | null>;
    /** De dónde salen los valores precargados («Valores tomados de la cotización N…»); vacío = se parte de cero. */
    aviso?: string;
    /** Notas cortas para líneas del desglose («de las novedades del viaje»), por clave del concepto. */
    notas?: Record<string, string>;
    /** Lo que suman hoy las novedades para cobrar del viaje (para precargar y ofrecer las nuevas). */
    novedades?: { kmExtra: number | null; espera: number | null };
    /** Extras por viaje con concepto libre ya guardados con el precio. */
    extrasLibres?: ExtraLibreViaje[];
  };
}

/** Extra por viaje con concepto libre (solo en Contabilidad). */
export interface ExtraLibreViaje { concepto: string; valor: number }

/** Lo que el cotizador de Contabilidad devuelve aparte: viaje y adicionales por separado (dos líneas en la factura). */
export interface AdicionalesViaje {
  extrasLibres: ExtraLibreViaje[];
  /** Precio del viaje sin los extras (con imprevistos y ganancia). */
  viaje: number;
  /** Precio total − viaje: espera, km adicionales, otros extras y extras fijos, con ganancia y sin imprevistos. */
  adicionales: number;
  detalleAdicionales: string;
}

// Calculadora de «Custodia móvil» del Cotizador. El cálculo lo hace el servidor con las tarifas de la
// empresa (Ventas → Configuración → Tarifas de custodia); aquí solo se llenan los datos y se ve el resultado.
/** El aviso de dónde salen los valores, en una línea; lo que va entre paréntesis (km, origen) se ve al desplegar. */
function AvisoCorto({ texto }: { texto: string }) {
  const i = texto.indexOf(' (');
  if (i < 0) return <div className="cus-aviso">{texto}</div>;
  const resto = texto.slice(i + 2).replace(/\)\.?\s*$/, '');
  return (
    <details className="cus-aviso cus-aviso-corto">
      <summary>{texto.slice(0, i)}</summary>
      <div>{resto.split('; ').map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join('. ').replace(/\.?$/, '.')}</div>
    </details>
  );
}

export default function CustodiaModal({ inicial, onClose, onConfirm, externo }: Props) {
  const [tarifas, setTarifas] = useState<TarifasCustodia | null>(null);
  const [entrada, setEntrada] = useState<EntradaCustodia | null>(inicial?.entrada ?? null);
  const [resultado, setResultado] = useState<ResultadoCustodia | null>(null);
  // Contabilidad: el mismo cálculo sin los extras, para separar «Viaje» de «Adicionales».
  const [calcViaje, setCalcViaje] = useState<ResultadoCustodia | null>(null);
  const soloViaje = calcViaje ? calcViaje.precioSinIva : null;
  // Ventana de tarifas encima del cotizador: lo escrito no se toca; al cerrar se releen las tarifas y, si cambiaron, se recalcula.
  const [verTarifas, setVerTarifas] = useState(false);
  const [tarifasNuevas, setTarifasNuevas] = useState(0);
  const botonTarifas = useRef<HTMLButtonElement>(null);
  const cerrarTarifas = () => {
    setVerTarifas(false);
    botonTarifas.current?.focus();
    if (!externo) return;
    externo.tarifas().then((t) => {
      if (JSON.stringify(t) === JSON.stringify(tarifas)) return;
      setTarifas(t);
      // Si el recargo seguía siendo el configurado, toma el nuevo.
      setEntrada((e) => (e && e.margenPct === tarifas?.recargoPct ? { ...e, margenPct: t.recargoPct } : e));
      setTarifasNuevas((n) => n + 1);
    }).catch((err) => console.error(err));
  };
  useEffect(() => {
    if (!verTarifas) return;
    // Escape cierra solo la ventana de arriba (las tarifas), no el cotizador.
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); cerrarTarifas(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verTarifas, tarifas]);
  const [error, setError] = useState('');
  const [calculando, setCalculando] = useState(false);
  const [verDesglose, setVerDesglose] = useState(false);
  const secuencia = useRef(0);
  const [fuenteKm, setFuenteKm] = useState('');
  // Extras por viaje con concepto libre (Contabilidad): su suma es «otros gastos» del cálculo.
  const [libres, setLibres] = useState<ExtraLibreViaje[]>(externo?.extrasLibres ?? []);
  // «Por qué este precio»: resalta por un momento las líneas que cambiaron con el último dato.
  const previos = useRef<Map<string, number> | null>(null);
  const [cambio, setCambio] = useState<{ claves: Set<string>; v: number }>({ claves: new Set(), v: 0 });
  useEffect(() => {
    if (!externo || !resultado?.ok) return;
    const ahora = new Map(lineasPorQue(resultado).map((l) => [l.clave, l.total]));
    const antes = previos.current;
    previos.current = ahora;
    if (!antes) return;
    const claves = new Set([...ahora].filter(([k, t]) => antes.get(k) !== t).map(([k]) => k));
    if (!claves.size) return;
    setCambio((c) => ({ claves, v: c.v + 1 }));
    const t = setTimeout(() => setCambio((c) => ({ ...c, claves: new Set() })), 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultado]);
  // «Ver costos» en Contabilidad: los costos se abren al final del formulario y se traen a la vista.
  const costosRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (verDesglose) costosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [verDesglose]);

  useEffect(() => {
    (externo?.tarifas ?? getTarifasCustodia)()
      .then((t) => {
        setTarifas(t);
        const e0 = (externo?.entrada ?? entradaInicial)(t);
        setEntrada((e) => e ?? e0);
        // Lo que ya traía «otros gastos» sin concepto se muestra como un extra editable.
        if (externo && !externo.extrasLibres?.length && e0.otrosGastos > 0) setLibres([{ concepto: 'Otros gastos', valor: e0.otrosGastos }]);
        externo?.kmReales?.()
          .then((r) => {
            if (!r) return;
            setEntrada((e) => (e ? { ...e, kmIda: r.km } : e)); // lo que pasó de verdad manda sobre lo heredado
            setFuenteKm(r.fuente);
          })
          .catch(() => undefined); // sin km reales se escriben a mano
      })
      .catch((err) => setError(mensajeDe(err, 'No se pudieron cargar las tarifas de custodia. Cierra e intenta de nuevo.')));
  }, []);

  // Recalcula (en el servidor) poco después de que la persona deja de cambiar datos.
  const clave = useMemo(() => JSON.stringify(entrada) + '|' + tarifasNuevas, [entrada, tarifasNuevas]);
  useEffect(() => {
    if (!entrada) return;
    const mio = ++secuencia.current;
    setCalculando(true);
    const t = setTimeout(() => {
      const calc = externo?.calcular ?? calcularCustodia;
      const sinExtras = externo ? { ...entrada, horasEspera: 0, kmAdicionales: 0, otrosGastos: 0, extras: [] } : null;
      Promise.all([calc(entrada), sinExtras ? calc(sinExtras).catch(() => null) : Promise.resolve(null)])
        .then(([r, rv]) => {
          if (mio !== secuencia.current) return;
          setResultado(r.resultado);
          setCalcViaje(rv?.resultado.ok ? rv.resultado : null);
          setError('');
        })
        .catch((err) => {
          if (mio !== secuencia.current) return;
          setResultado(null);
          setError(mensajeDe(err, 'No se pudo calcular. Revisa los datos e intenta de nuevo.'));
        })
        .finally(() => mio === secuencia.current && setCalculando(false));
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  if (!entrada || !tarifas) {
    return createPortal(
      <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1300 }}>
        <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Custodia móvil</h3>
            <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
          <div className="modal-body">
            <ErrorBanner mensaje={error} />
            {!error && <p style={{ color: '#718096' }}>Cargando tarifas...</p>}
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  const set = (p: Partial<EntradaCustodia>) => setEntrada((e) => (e ? { ...e, ...p } : e));
  const entero = (n: number | null) => Math.max(0, Math.trunc(n ?? 0));
  const alquilado = entrada.vehiculoTipo === 'ALQUILADO';
  const extraElegido = (id: string) => entrada.extras.find((x) => x.id === id);
  const alternarExtra = (id: string, activo: boolean) =>
    set({ extras: activo ? [...entrada.extras, { id, cantidad: 1 }] : entrada.extras.filter((x) => x.id !== id) });
  const cantidadExtra = (id: string, cantidad: number) =>
    set({ extras: entrada.extras.map((x) => (x.id === id ? { ...x, cantidad } : x)) });
  const hayExtras = tarifas.extras.length > 0;
  const errores = resultado && !resultado.ok ? resultado.errores : [];

  const confirmar = () => {
    if (!resultado?.ok || !entrada.tipo) return;
    const total = resultado.precioSinIva;
    const viaje = soloViaje ?? total;
    onConfirm(lineaDesdeResultado(entrada, resultado, inicial?.id), externo ? {
      extrasLibres: libres.filter((x) => x.concepto.trim()),
      viaje,
      adicionales: Math.round((total - viaje) * 100) / 100,
      detalleAdicionales: detalleAdicionales(entrada, libres, tarifas),
    } : undefined);
  };

  // Fuera del Cotizador (Contabilidad, 2026-12-30): ventana compacta de una columna con campos en rejilla, lo poco usado
  // plegado, el precio fijo abajo y los costos internos en «Ver costos». La vista de Ventas sigue igual (más abajo).
  if (externo) {
    const num = (etiqueta: string, valor: number | null, alCambiar: (n: number | null) => void, extra: { min?: number; max?: number; placeholder?: string; aria?: string; disabled?: boolean } = {}) => (
      <Campo etiqueta={etiqueta}>
        <NumInput value={valor} min={extra.min ?? 0} max={extra.max} placeholder={extra.placeholder} ariaLabel={extra.aria ?? etiqueta} disabled={extra.disabled} onCommit={alCambiar} />
      </Campo>
    );
    return createPortal(
      <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1300 }}>
        <div className="modal modal-ventas-md cus-modal cus-compacto" role="dialog" aria-modal="true" aria-label={externo.titulo} onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3>{externo.titulo}</h3>
            {externo.puedeTarifas && (
              <button type="button" ref={botonTarifas} className="btn-secondary cus-btn-tarifas" onClick={() => setVerTarifas(true)} title="Cambiar las tarifas sin salir del cotizador">Tarifas</button>
            )}
            <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>

          <div className="modal-body cus-cuerpo">
            <ErrorBanner mensaje={error} />
            {tarifasNuevas > 0 && <div className="cus-aviso cus-aviso-ok" role="status">Tarifas actualizadas: el precio se recalculó con los valores nuevos.</div>}
            {externo.aviso && <AvisoCorto texto={externo.aviso} />}
            <div className="cus-tipo">
              <Campo etiqueta="Tipo de custodia (el del viaje)">
                <input value={entrada.tipo ? TIPOS_CUSTODIA[entrada.tipo] : ''} readOnly disabled aria-label="Tipo de custodia" />
              </Campo>
            </div>
            {/* Ida y regreso en dos columnas paralelas que se leen fila a fila (2026-12-30). El vehículo vuelve siempre:
                con el regreso apagado sus km se siguen cobrando al vehículo (vacío = igual que la ida), no a la custodia. */}
            <div className="cus-tramos">
              <section className="cus-tramo" aria-label="Ida">
                <div className="cus-tramo-cab"><h4>Ida</h4></div>
                <Campo etiqueta="Origen"><input value={entrada.origen} onChange={(e) => set({ origen: e.target.value })} /></Campo>
                <Campo etiqueta="Destino"><input value={entrada.destino} onChange={(e) => set({ destino: e.target.value })} /></Campo>
                {num('Km de ida', entrada.kmIda || null, (n) => { if ((n ?? 0) !== entrada.kmIda) setFuenteKm(''); set({ kmIda: n ?? 0 }); }, { aria: 'Kilómetros de ida', placeholder: 'escríbelos' })}
                {fuenteKm && <small className="cus-fuente-km">{fuenteKm}</small>}
              </section>
              <section className={`cus-tramo${entrada.incluyeRegreso ? '' : ' cus-tramo--apagado'}`} aria-label="Regreso">
                <div className="cus-tramo-cab">
                  <h4>Regreso</h4>
                  <label className="cus-interruptor">
                    <span className="cfg-switch">
                      <input type="checkbox" role="switch" checked={entrada.incluyeRegreso} onChange={(e) => set({ incluyeRegreso: e.target.checked })} aria-label="¿La custodia cubre el regreso?" />
                      <span aria-hidden />
                    </span>
                    {entrada.incluyeRegreso ? 'Con custodia' : 'Sin custodia'}
                  </label>
                </div>
                <Campo etiqueta="Desde"><input value={entrada.destino} readOnly tabIndex={-1} disabled={!entrada.incluyeRegreso} aria-label="Desde (el destino de la ida)" /></Campo>
                <Campo etiqueta="Hasta"><input value={entrada.origen} readOnly tabIndex={-1} disabled={!entrada.incluyeRegreso} aria-label="Hasta (el origen de la ida)" /></Campo>
                {num('Km del regreso', entrada.kmRegreso, (n) => set({ kmRegreso: n }), { aria: 'Kilómetros de regreso', placeholder: 'igual que la ida', disabled: !entrada.incluyeRegreso })}
                <small className="cus-tramo-nota">
                  {entrada.incluyeRegreso
                    ? 'La custodia acompaña también la vuelta: se cobra al personal y al vehículo.'
                    : 'El vehículo vuelve vacío: se cobran sus km (igual que la ida), no la custodia.'}
                </small>
              </section>
            </div>

            <section>
              <h4>Vehículo y personal</h4>
              <div className="cus-rejilla cus-rejilla-4">
                <Campo etiqueta="Vehículo">
                  <select value={entrada.vehiculoTipo} onChange={(e) => set({ vehiculoTipo: e.target.value as EntradaCustodia['vehiculoTipo'] })} aria-label="Tipo de vehículo">
                    <option value="ALQUILADO">Alquilado</option>
                    <option value="PROPIO">Propio</option>
                  </select>
                </Campo>
                {num(tarifas.minAgentes > 0 ? `Custodios (mín. ${tarifas.minAgentes})` : 'Custodios', entrada.agentes, (n) => set({ agentes: entero(n) }), { aria: 'Custodios' })}
                {num('Choferes', entrada.choferes, (n) => set({ choferes: entero(n) }))}
                <Campo etiqueta="Región">
                  <select value={entrada.region} onChange={(e) => set({ region: e.target.value })} aria-label="Región del servicio">
                    {tarifas.regiones.map((r) => <option key={r.nombre} value={r.nombre}>{r.nombre}</option>)}
                    {!tarifas.regiones.some((r) => r.nombre === entrada.region) && entrada.region && (
                      <option value={entrada.region}>{entrada.region} (ya no está en las tarifas)</option>
                    )}
                  </select>
                </Campo>
                {num('Vehículos', entrada.vehiculos, (n) => set({ vehiculos: entero(n) }), { min: 1 })}
                {alquilado && num('Días de alquiler', entrada.diasAlquiler, (n) => set({ diasAlquiler: entero(n) }), { min: 1 })}
                {num('Viajes', entrada.viajes, (n) => set({ viajes: entero(n) }), { min: 1 })}
              </div>
            </section>

            <ExtrasViaje entrada={entrada} tarifas={tarifas} set={set} novedades={externo.novedades} libres={libres} setLibres={setLibres}
              extraElegido={extraElegido} alternarExtra={alternarExtra} cantidadExtra={cantidadExtra} />

            <details className="cus-mas">
              <summary>Más datos <span>comidas, hospedaje, horas, gastos y ganancia</span></summary>
              <div className="cus-rejilla">
                {num('Comidas por custodio', entrada.comidasAgente || null, (n) => set({ comidasAgente: n ?? 0 }))}
                {num('Comidas por chofer', entrada.comidasChofer || null, (n) => set({ comidasChofer: n ?? 0 }))}
                {num('Noches de hospedaje', entrada.noches || null, (n) => set({ noches: n ?? 0 }))}
                {num('Horas de traslado', entrada.horasTraslado || null, (n) => set({ horasTraslado: n ?? 0 }))}
                {num('Otras horas', entrada.horasOtras || null, (n) => set({ horasOtras: n ?? 0 }))}
                {num('Peajes ($)', entrada.peajes || null, (n) => set({ peajes: n ?? 0 }), { aria: 'Peajes' })}
                {num('Parqueos ($)', entrada.parqueos || null, (n) => set({ parqueos: n ?? 0 }), { aria: 'Parqueos' })}
                {num('Traslados extra ($)', entrada.trasladosExtra || null, (n) => set({ trasladosExtra: n ?? 0 }), { aria: 'Traslados extra' })}
                {num('Imprevistos (%)', entrada.imprevistosPct, (n) => set({ imprevistosPct: n }), { max: 100, placeholder: String(tarifas.imprevistosPct), aria: 'Imprevistos' })}
                {num('Recargo de ganancia (%)', entrada.margenPct, (n) => set({ margenPct: n ?? tarifas.recargoPct }), { max: 300, placeholder: String(tarifas.recargoPct), aria: 'Recargo de ganancia' })}
              </div>
            </details>
            {verDesglose && resultado && errores.length === 0 && (
              <section className="cus-costos" ref={costosRef} aria-label="Costos internos">
                <dl className="cus-interno">
                  <dt className="cus-tag-interno">Solo para uso interno: no sale en la factura</dt>
                  <dd><span>Costo directo</span><b>{money(resultado.costoDirecto)}</b></dd>
                  <dd><span>Imprevistos ({pct(resultado.imprevistosPct)})</span><b>{money(resultado.imprevistos)}</b></dd>
                  <dd><span>Costo total operativo</span><b>{money(resultado.costoTotal)}</b></dd>
                  <dd><span>Utilidad bruta</span><b>{money(resultado.utilidad)}</b></dd>
                  <dd><span>Ganancia sobre el precio</span><b>{pct(resultado.margenEfectivoPct)}</b></dd>
                  <dd><span>Costo por km</span><b>{money(resultado.costoPorKm)}</b></dd>
                  <dd><span>Precio por km</span><b>{money(resultado.precioPorKm)}</b></dd>
                </dl>
              </section>
            )}
          </div>

          <div className="cus-resultado" aria-live="polite" aria-label="Resultado del cálculo">
            {errores.length > 0 ? (
              <div className="cus-falta" role="alert">
                <strong>Falta para calcular:</strong>
                {errores.map((e) => <span key={e} className="cus-chip">{e.replace(/ \(con el mapa o a mano\)/, '').replace(/\.$/, '')}</span>)}
              </div>
            ) : resultado ? (
              <>
                <div className="cus-resultado-fila">
                  <div className="cus-precio">
                    <span>Precio sin IVA</span>
                    <strong>{money(resultado.precioSinIva)}</strong>
                    {soloViaje !== null && resultado.precioSinIva - soloViaje >= 0.01 ? (
                      <small className="cus-partes">Viaje <b>{money(soloViaje)}</b> + Adicionales <b>{money(resultado.precioSinIva - soloViaje)}</b> · dos líneas en la factura</small>
                    ) : (
                      <small>{numEc(resultado.kmServicio, 1)} km con custodia · {numEc(resultado.kmVehiculo, 1)} km del vehículo (siempre vuelve) · sin IVA</small>
                    )}
                  </div>
                  <button type="button" className="cus-ver-costos" onClick={() => setVerDesglose(!verDesglose)} aria-expanded={verDesglose}>
                    {verDesglose ? 'Ocultar costos' : 'Ver costos'} <span aria-hidden="true">{verDesglose ? '▴' : '▾'}</span>
                  </button>
                </div>
                {resultado.avisos?.map((a) => <div key={a} className="cus-aviso" role="status">{a}</div>)}
                <DesglosePrecio calculo={resultado} viaje={calcViaje} cambiadas={cambio.claves} version={cambio.v} notas={{ ...externo.notas, ...notasDeExtras(entrada, externo.novedades, libres) }} />
              </>
            ) : (
              <span className="cus-calculando">{calculando ? 'Calculando…' : 'Llena los datos para ver el precio.'}</span>
            )}
          </div>

          <div className="modal-actions cus-pie">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="button" className="auth-btn" onClick={confirmar} disabled={!resultado?.ok || calculando}>{externo.textoConfirmar}</button>
          </div>
        </div>
        {verTarifas && (
          <div className="modal-overlay" style={{ zIndex: 1400 }} onClick={(e) => { e.stopPropagation(); cerrarTarifas(); }}>
            <div className="modal cus-tarifas-ventana" role="dialog" aria-modal="true" aria-label="Tarifas de custodia" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3>Tarifas de custodia</h3>
                <button type="button" className="btn-secondary cus-btn-tarifas" onClick={cerrarTarifas} autoFocus>← Volver al cotizador</button>
                <button className="modal-close" onClick={cerrarTarifas} aria-label="Cerrar las tarifas y volver al cotizador">✕</button>
              </div>
              <div className="modal-body">
                <CustodiaTarifasSection origen="contabilidad" puedeEditar />
              </div>
            </div>
          </div>
        )}
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1300 }}>
      <div className="modal modal-ventas-lg cus-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{inicial ? 'Recalcular custodia móvil' : 'Custodia móvil'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>

        <div className="modal-body cus-cuerpo">
          <ErrorBanner mensaje={error} />
          <div className="cus-grid">
            <div className="cus-form">
              <div className="cus-tipo">
                <Campo etiqueta="Tipo de custodia *" ayuda={entrada.tipo ? undefined : 'Elígelo para poder guardar.'}>
                  <select value={entrada.tipo ?? ''} onChange={(e) => set({ tipo: (e.target.value || undefined) as TipoCustodia | undefined })} aria-label="Tipo de custodia" aria-required="true">
                    <option value="">Elegir…</option>
                    {Object.entries(TIPOS_CUSTODIA).map(([k, nombre]) => <option key={k} value={k}>{nombre}</option>)}
                  </select>
                </Campo>
              </div>

              <section>
                <h4>1. Ruta</h4>
                <CustodiaMapa
                  origen={entrada.origen}
                  destino={entrada.destino}
                  onCambio={({ origen, destino, ruta }) =>
                    set({ origen, destino, ...(ruta ? { kmIda: ruta.km } : {}) })
                  }
                />
                <div className="cus-fila">
                  <Campo etiqueta="Km de ida" ayuda="Se llena con el mapa; puedes corregirlo.">
                    <NumInput value={entrada.kmIda || null} min={0} ariaLabel="Kilómetros de ida" onCommit={(n) => set({ kmIda: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="¿La custodia cubre el regreso?">
                    <select value={entrada.incluyeRegreso ? 'Sí' : 'No'} onChange={(e) => set({ incluyeRegreso: e.target.value === 'Sí' })}>
                      <option value="No">No, solo la ida</option>
                      <option value="Sí">Sí, ida y regreso</option>
                    </select>
                  </Campo>
                  <Campo etiqueta="Km del regreso" ayuda="Vacío = igual que la ida. El vehículo siempre vuelve.">
                    <NumInput value={entrada.kmRegreso} min={0} ariaLabel="Kilómetros de regreso" placeholder="igual que la ida" onCommit={(n) => set({ kmRegreso: n })} />
                  </Campo>
                  <Campo etiqueta="Km adicionales / desvíos">
                    <NumInput value={entrada.kmAdicionales || null} min={0} ariaLabel="Kilómetros adicionales" onCommit={(n) => set({ kmAdicionales: n ?? 0 })} />
                  </Campo>
                </div>
              </section>

              <section>
                <h4>2. Vehículo y región</h4>
                <div className="cus-fila">
                  <Campo etiqueta="Tipo de vehículo">
                    <select value={entrada.vehiculoTipo} onChange={(e) => set({ vehiculoTipo: e.target.value as EntradaCustodia['vehiculoTipo'] })}>
                      <option value="ALQUILADO">Alquilado</option>
                      <option value="PROPIO">Propio</option>
                    </select>
                  </Campo>
                  <Campo etiqueta="Vehículos">
                    <NumInput value={entrada.vehiculos} min={1} ariaLabel="Vehículos" onCommit={(n) => set({ vehiculos: entero(n) })} />
                  </Campo>
                  {alquilado && (
                    <Campo etiqueta="Días de alquiler por vehículo">
                      <NumInput value={entrada.diasAlquiler} min={1} ariaLabel="Días de alquiler" onCommit={(n) => set({ diasAlquiler: entero(n) })} />
                    </Campo>
                  )}
                  <Campo etiqueta="Región del servicio" ayuda="Solo se usa si el tipo de custodia no tiene tarifa de pago.">
                    <select value={entrada.region} onChange={(e) => set({ region: e.target.value })}>
                      {tarifas.regiones.map((r) => (
                        <option key={r.nombre} value={r.nombre}>{r.nombre}</option>
                      ))}
                      {!tarifas.regiones.some((r) => r.nombre === entrada.region) && entrada.region && (
                        <option value={entrada.region}>{entrada.region} (ya no está en las tarifas)</option>
                      )}
                    </select>
                  </Campo>
                  <Campo etiqueta="Cantidad de viajes">
                    <NumInput value={entrada.viajes} min={1} ariaLabel="Viajes" onCommit={(n) => set({ viajes: entero(n) })} />
                  </Campo>
                </div>
              </section>

              <section>
                <h4>3. Personal</h4>
                <div className="cus-fila">
                  <Campo
                    etiqueta="Custodios (sin contar choferes)"
                    ayuda={tarifas.minAgentes > 0 ? `Mínimo ${tarifas.minAgentes}.` : undefined}
                  >
                    <NumInput value={entrada.agentes} min={0} ariaLabel="Custodios" onCommit={(n) => set({ agentes: entero(n) })} />
                  </Campo>
                  <Campo etiqueta="Choferes">
                    <NumInput value={entrada.choferes} min={0} ariaLabel="Choferes" onCommit={(n) => set({ choferes: entero(n) })} />
                  </Campo>
                  <Campo etiqueta="Comidas por custodio">
                    <NumInput value={entrada.comidasAgente || null} min={0} ariaLabel="Comidas por custodio" onCommit={(n) => set({ comidasAgente: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="Comidas por chofer">
                    <NumInput value={entrada.comidasChofer || null} min={0} ariaLabel="Comidas por chofer" onCommit={(n) => set({ comidasChofer: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="Noches de hospedaje por persona">
                    <NumInput value={entrada.noches || null} min={0} ariaLabel="Noches de hospedaje" onCommit={(n) => set({ noches: n ?? 0 })} />
                  </Campo>
                </div>
              </section>

              <section>
                <h4>4. Tiempos <small>(solo la espera del vehículo cambia el costo)</small></h4>
                <div className="cus-fila">
                  <Campo etiqueta="Horas de traslado">
                    <NumInput value={entrada.horasTraslado || null} min={0} ariaLabel="Horas de traslado" onCommit={(n) => set({ horasTraslado: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="Horas de espera">
                    <NumInput value={entrada.horasEspera || null} min={0} ariaLabel="Horas de espera" onCommit={(n) => set({ horasEspera: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="Otras horas de servicio">
                    <NumInput value={entrada.horasOtras || null} min={0} ariaLabel="Otras horas" onCommit={(n) => set({ horasOtras: n ?? 0 })} />
                  </Campo>
                </div>
              </section>

              <section>
                <h4>5. Gastos directos (USD)</h4>
                <div className="cus-fila">
                  <Campo etiqueta="Peajes">
                    <NumInput value={entrada.peajes || null} min={0} ariaLabel="Peajes" onCommit={(n) => set({ peajes: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="Parqueos">
                    <NumInput value={entrada.parqueos || null} min={0} ariaLabel="Parqueos" onCommit={(n) => set({ parqueos: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="Traslados extra">
                    <NumInput value={entrada.trasladosExtra || null} min={0} ariaLabel="Traslados extra" onCommit={(n) => set({ trasladosExtra: n ?? 0 })} />
                  </Campo>
                  <Campo etiqueta="Otros gastos">
                    <NumInput value={entrada.otrosGastos || null} min={0} ariaLabel="Otros gastos" onCommit={(n) => set({ otrosGastos: n ?? 0 })} />
                  </Campo>
                </div>
              </section>

              {hayExtras && (
                <section>
                  <h4>6. Extras <small>(si aplican a esta custodia)</small></h4>
                  <div className="cus-extras">
                    {tarifas.extras.map((x) => {
                      const elegido = extraElegido(x.id);
                      return (
                        <div key={x.id} className="cus-extra">
                          <label>
                            <input type="checkbox" checked={!!elegido} onChange={(e) => alternarExtra(x.id, e.target.checked)} />
                            <span>{x.nombre}</span>
                          </label>
                          <small>
                            {x.modo === 'PORCENTAJE' ? `${pct(x.valor)} del costo` : `${money(x.valor)}${x.unidad ? ` por ${x.unidad}` : ''}`}
                            {x.valor === 0 && ' · sin valor: defínelo en las tarifas'}
                          </small>
                          {elegido && x.modo === 'FIJO' && (
                            <NumInput value={elegido.cantidad} min={0} ariaLabel={`Cantidad de ${x.nombre}`} className="cus-extra-cant" onCommit={(n) => cantidadExtra(x.id, n ?? 0)} />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <section>
                <h4>{hayExtras ? '7' : '6'}. Ganancia e imprevistos</h4>
                <div className="cus-fila">
                  <Campo etiqueta="Imprevistos (%)" ayuda={`Vacío = el de las tarifas (${pct(tarifas.imprevistosPct)})`}>
                    <NumInput value={entrada.imprevistosPct} min={0} max={100} ariaLabel="Imprevistos" placeholder={String(tarifas.imprevistosPct)} onCommit={(n) => set({ imprevistosPct: n })} />
                  </Campo>
                  <Campo etiqueta="Recargo de ganancia (%)" ayuda="Se suma sobre el costo total: 30 % = $30 por cada $100 de costo.">
                    <NumInput value={entrada.margenPct} min={0} max={300} ariaLabel="Recargo de ganancia" placeholder={String(tarifas.recargoPct)} onCommit={(n) => set({ margenPct: n ?? tarifas.recargoPct })} />
                  </Campo>
                </div>
                <small className="cus-nota">El descuento comercial se aplica en la cotización completa, antes del IVA.</small>
              </section>
            </div>

            <aside className="cus-resumen" aria-label="Resultado del cálculo">
              {errores.length > 0 ? (
                <div className="cus-errores" role="alert">
                  <strong>Falta para calcular</strong>
                  <ul>{errores.map((e) => <li key={e}>{e}</li>)}</ul>
                </div>
              ) : resultado ? (
                <>
                  <div className="cus-precio">
                    <span>Precio sin IVA</span>
                    <strong>{money(resultado.precioSinIva)}</strong>
                    <small>El IVA se suma al final, en el total de la cotización.</small>
                  </div>
                  {resultado.avisos?.map((a) => <div key={a} className="cus-aviso" role="status">{a}</div>)}
                  <dl className="cus-interno">
                    <dt className="cus-tag-interno">Interno · no se imprime</dt>
                    <dd><span>Costo directo</span><b>{money(resultado.costoDirecto)}</b></dd>
                    <dd><span>Imprevistos ({pct(resultado.imprevistosPct)})</span><b>{money(resultado.imprevistos)}</b></dd>
                    <dd><span>Costo total operativo</span><b>{money(resultado.costoTotal)}</b></dd>
                    <dd><span>Utilidad bruta</span><b>{money(resultado.utilidad)}</b></dd>
                    <dd><span>Ganancia sobre el precio</span><b>{pct(resultado.margenEfectivoPct)}</b></dd>
                    <dd><span>Km del servicio</span><b>{String(resultado.kmServicio).replace('.', ',')} km</b></dd>
                    <dd><span>Costo por km</span><b>{money(resultado.costoPorKm)}</b></dd>
                    <dd><span>Precio por km (sin IVA)</span><b>{money(resultado.precioPorKm)}</b></dd>
                  </dl>
                  <button type="button" className="cus-ver-desglose" onClick={() => setVerDesglose(!verDesglose)} aria-expanded={verDesglose}>
                    {verDesglose ? 'Ocultar el desglose' : 'Ver el desglose de costos'}
                  </button>
                  {verDesglose && (
                    <table className="cus-desglose">
                      <thead>
                        <tr><th>Concepto</th><th className="right">Total</th></tr>
                      </thead>
                      <tbody>
                        {/* La misma escritura «cantidad × valor» de Contabilidad; aquí solo las líneas de costo. */}
                        {lineasPorQue(resultado).filter((l) => !l.signo && !l.final).map((l) => (
                          <tr key={l.clave} title={resultado.conceptos.find((c) => c.clave === l.clave)?.formula}>
                            <td>{l.texto}</td>
                            <td className="right">{money(l.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </>
              ) : (
                <p style={{ color: '#718096', fontSize: 13 }}>{calculando ? 'Calculando...' : 'Llena los datos para ver el precio.'}</p>
              )}
            </aside>
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="auth-btn" onClick={confirmar} disabled={!resultado?.ok || calculando || !entrada.tipo} title={entrada.tipo ? undefined : 'Falta elegir el tipo de custodia'}>
            {inicial ? 'Actualizar en la cotización' : 'Agregar a la cotización'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
