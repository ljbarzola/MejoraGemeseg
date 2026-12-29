import { useState, useEffect, useMemo } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useIrAlPrimerError } from '../irAlPrimerError';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getPriceFixings, createPriceFixing, fixPrice, voidPriceFixing, getCacaoConfig, updateCacaoConfig } from '../../../services/cacao.service';
import { getLotesPorFijar, getLotesNoFijables } from './fijacionesApi';
import { getUser } from '../../../services/auth.service';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import FormModal from '../../../components/common/FormModal';
import { formatDateEc, formatNum, formatKg, formatMoney, formatUnitario, apiErrorMessage } from '../utils';
import type { FaltaFormulario } from '../../../components/common/FormModal';
import { useTablaCacao } from '../useTablaCacao';
import MotivoDialog from '../MotivoDialog';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import ErrorBanner from '../../../components/common/ErrorBanner';
import SelectorCacao from '../SelectorCacao';
import { PrecioConUnidad, SelectorUnidadPrecio, useUnidadPrecio, useUnidadEscritura, aKg, desdeKg, type UnidadPrecio } from '../precioUnidad';
import { Plus, Pencil } from 'lucide-react';
import { Seccion, Rejilla, Campo, Calculado, Codigo, Estado, Ficha, Par, Ayuda, type Tono } from '../ui';
import '../cacao-ux-flujos.css';
import './price-fixings.css';

// Tope razonable de un precio por kilo: el servidor rechaza lo que lo supere (suele ser un cero de más).
const PRECIO_MAXIMO_KG = 30;

/** Valida el precio ($/kg) antes de enviarlo; devuelve el aviso o null si está bien. */
function errorDePrecio(porKg: number | null): string | null {
  if (porKg === null || !Number.isFinite(porKg) || porKg <= 0) return 'El precio fijado debe ser mayor a cero.';
  if (porKg > PRECIO_MAXIMO_KG) return `El precio fijado no puede superar $${PRECIO_MAXIMO_KG}/kg (unos $${formatNum(PRECIO_MAXIMO_KG * 45.359237, 0)}/qq): revisa que no sobre un cero.`;
  return null;
}

/** Lo escrito en el campo, convertido a $/kg (null si está vacío o no es un número). */
const aKgTexto = (texto: string, unidad: UnidadPrecio): number | null => {
  if (texto.trim() === '') return null;
  const n = Number(texto);
  return Number.isFinite(n) ? aKg(n, unidad) : null;
};

/** Un precio guardado ($/kg) para escribirlo en el campo, en la unidad elegida. */
const aTexto = (porKg: number, unidad: UnidadPrecio) =>
  String(Math.round(desdeKg(porKg, unidad) * (unidad === 'QQ' ? 100 : 10000)) / (unidad === 'QQ' ? 100 : 10000));

type Vista = 'POR_FIJAR' | 'FIJADA' | 'BORRADA' | 'TODAS';
type EstadoFila = 'POR_FIJAR' | 'FIJADA' | 'BORRADA';

/** Una fila de la tabla: un lote por fijar (todavía sin fijación) o una fijación ya hecha o borrada. */
interface Fila {
  id: string;
  estado: EstadoFila;
  lotId: number;
  codigo: string;
  calidad: string | null;
  proveedor: string | null;
  peso: number;
  original: number;
  merma: { kg: number; pct: number } | null;
  provisional: number; // $/kg
  diferencial: number; // $/T
  fijado: number | null; // $/kg
  fijadaEl: string | null;
  limite: string | null;
  motivo: string | null;
  /** Fijación que ya existe (fijada, borrada o abierta de antes); null si el lote todavía no tiene. */
  fijacion: any | null;
  /** Se puede poner o cambiar su precio (el lote sigue sin liquidar). */
  puedeFijarse: boolean;
  /** Lo que cambia por fijar después de liquidar (null si no aplica: sin fijar, borrada o lote sin liquidar). */
  diferencia: DiferenciaFijacion | null;
  valor: number | null; // solo lotes por fijar: el mismo valor que el panel
}

/** Lo que calcula el servidor (ver `calcularDiferenciaFijacion`): (precio fijado − precio liquidado) × kg pagables. */
interface DiferenciaFijacion {
  kgPagables: number;
  precioLiquidado: number;
  monto: number;
  aFavor: 'PROVEEDOR' | 'EMPRESA' | 'NADIE';
  liquidaciones: string[];
  enAprobacion: boolean;
  parcial: boolean;
}

const etiquetaEstado = (e: EstadoFila) => (e === 'POR_FIJAR' ? 'Por fijar' : e === 'BORRADA' ? 'Borrada' : 'Fijada');
const tonoEstado = (e: EstadoFila): Tono => (e === 'POR_FIJAR' ? 'espera' : e === 'BORRADA' ? 'neutro' : 'ok');
/** Dólares con signo: +$200, -$150. */
const usdConSigno = (n: number, conMas = false) => `${n < 0 ? '−' : conMas && n > 0 ? '+' : ''}$${formatNum(Math.abs(n), 0)}`;

const AYUDA_DIFERENCIAL = 'Cuánto se paga por encima (+) o por debajo (−) del precio de bolsa (ICE), en dólares por tonelada.';
const AYUDA_PROVISIONAL = 'El precio de referencia con que se registró la compra mientras no se fija el definitivo.';
const AYUDA_EXPOSICION = 'Cacao comprado que todavía no tiene precio definitivo: su valor puede subir o bajar.';
const AYUDA_MERMA = 'El peso que pierde el cacao al secarse.';
const AYUDA_DIFERENCIA = 'Solo cuando el precio se fijó después de liquidar: (precio fijado − precio con que se liquidó) × kg pagables de la liquidación. «A favor del proveedor» si se fijó más alto de lo que se pagó; «a favor de la empresa» si más bajo. Es informativa: no genera ningún pago ni cobro.';

/** Lo que se muestra en «Frente a lo liquidado»: la cifra (si hay) y una línea corta que explica el caso. */
function textoDiferencia(f: Fila): { cifra: string | null; nota: string; tono?: 'pos' | 'neg'; detalle?: string } {
  if (f.estado === 'BORRADA') return { cifra: null, nota: 'Fijación borrada: no cuenta' };
  if (f.estado === 'POR_FIJAR') return { cifra: null, nota: 'Aún sin precio fijado' };
  const d = f.diferencia;
  if (!d) return { cifra: null, nota: 'Lote sin liquidar: todavía no hay nada con qué comparar' };
  const detalle = `Fijado ${formatUnitario(f.fijado ?? 0)}/kg frente a ${formatUnitario(d.precioLiquidado)}/kg liquidado, por ${formatKg(d.kgPagables)} pagables (${d.liquidaciones.join(', ')})${d.enAprobacion ? '. Liquidación por aprobar' : ''}${d.parcial ? '. El lote se liquidó solo en parte' : ''}. Es informativa: no genera pago ni cobro.`;
  if (d.aFavor === 'NADIE') return { cifra: formatMoney(0), nota: 'Sin diferencia', detalle };
  return { cifra: formatMoney(Math.abs(d.monto)), nota: d.aFavor === 'PROVEEDOR' ? 'a favor del proveedor' : 'a favor de la empresa', tono: d.aFavor === 'PROVEEDOR' ? 'neg' : 'pos', detalle };
}

function mermaDe(dryWeight: number | null | undefined, recibido: number): { kg: number; pct: number } | null {
  if (dryWeight === null || dryWeight === undefined || !(recibido > 0)) return null;
  const kg = Math.round((recibido - dryWeight) * 10000) / 10000;
  return { kg, pct: Math.round((kg / recibido) * 10000) / 100 };
}

export default function PriceFixingsList() {
  useIrAlPrimerError(); // al intentar guardar con errores, la vista va al primer campo con error
  const [fixings, setFixings] = useState<any[]>([]);
  const [porFijar, setPorFijar] = useState<any[]>([]);
  // Lotes que no se pueden fijar, con el motivo: se explican al buscarlos en «Nueva fijación».
  const [noFijables, setNoFijables] = useState<{ id: number; code: string; motivo: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [vista, setVista] = useEstadoRecordado<Vista>('vista', 'POR_FIJAR');
  const { unidad: unidadLista } = useUnidadPrecio();
  const sufLista = unidadLista === 'QQ' ? '/qq' : '/kg';

  // Una sola ventana para fijar: «Nueva fijación» (con lote elegible) o «Fijar precio» / «Editar» sobre un lote o una fijación.
  const [formulario, setFormulario] = useState<null | { lotId: string; fijacion: any | null; bloqueado: boolean }>(null);
  const [precio, setPrecio] = useState('');
  const { unidad: unidadEscritura, setUnidad: setUnidadEscritura } = useUnidadEscritura();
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
  const esAdmin = getUser()?.role === 'ADMIN';
  const requiereAdmin = (accion: string, fn: () => void) => (esAdmin ? fn() : setSoloAdmin(accion));

  const load = () => {
    setLoading(true);
    Promise.all([getPriceFixings(), getLotesPorFijar()])
      .then(([f, l]) => { setFixings(f); setPorFijar(l); setErrorLista(''); })
      .catch((err) => setErrorLista(apiErrorMessage(err, 'No se pudieron cargar las fijaciones. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
    // Solo sirve para explicar; si falla, el selector sigue funcionando sin el motivo.
    getLotesNoFijables().then(setNoFijables).catch(() => setNoFijables([]));
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    getCacaoConfig()
      .then((c) => setPrecioIce(c.precioIce ?? null))
      .catch(() => setIceError('No se pudo cargar el precio ICE de referencia.'));
  }, []);

  function empezarEdicionIce() {
    if (!esAdmin) { setSoloAdmin('cambie el precio ICE de referencia'); return; }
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

  // ── Filas: lotes por fijar + fijaciones (las abiertas de antes cuentan como «por fijar») ──
  const filas = useMemo<Fila[]>(() => {
    const deLotes: Fila[] = porFijar.map((l) => ({
      id: `lote-${l.id}`,
      estado: 'POR_FIJAR',
      lotId: l.id,
      codigo: l.code,
      calidad: l.quality?.name ?? null,
      proveedor: l.supplierName ?? null,
      peso: l.netWeight,
      original: l.receivedKg ?? l.netWeight,
      merma: l.shrinkageKg != null && l.shrinkagePct != null ? { kg: l.shrinkageKg, pct: l.shrinkagePct } : null,
      provisional: l.averageCost,
      diferencial: l.differential || 0,
      fijado: null,
      fijadaEl: null,
      limite: null,
      motivo: null,
      fijacion: null,
      puedeFijarse: true,
      diferencia: null,
      valor: typeof l.valorInventario === 'number' ? l.valorInventario : null,
    }));
    const deFijaciones: Fila[] = fixings.map((f) => {
      const estado: EstadoFila = f.status === 'OPEN' ? 'POR_FIJAR' : f.status === 'VOIDED' ? 'BORRADA' : 'FIJADA';
      const recibido = f.lot?.receivedKg ?? f.lot?.netWeight ?? 0;
      return {
        id: `fijacion-${f.id}`,
        estado,
        lotId: f.lotId,
        codigo: f.lot?.code,
        calidad: f.lot?.quality?.name ?? null,
        proveedor: null,
        peso: estado === 'FIJADA' || estado === 'BORRADA' ? (f.pendingWeight || f.lot?.netWeight || 0) : (f.lot?.netWeight ?? 0),
        original: recibido,
        merma: mermaDe(f.lot?.dryWeight, recibido),
        provisional: f.lot?.averageCost ?? 0,
        diferencial: f.differential || 0,
        fijado: f.fixedPrice ?? null,
        fijadaEl: f.fixedDate ?? null,
        limite: f.deadline ?? null,
        motivo: f.voidReason ?? null,
        fijacion: f,
        puedeFijarse: estado !== 'BORRADA' && f.puedeFijarse !== false,
        diferencia: f.diferencia ?? null,
        valor: null,
      };
    });
    return [...deLotes, ...deFijaciones];
  }, [porFijar, fixings]);

  const cuenta = (e: EstadoFila) => filas.filter((f) => f.estado === e).length;
  const filasVista = useMemo(() => (vista === 'TODAS' ? filas : filas.filter((f) => f.estado === vista)), [filas, vista]);

  // ── Crear o fijar (un solo paso) ──
  function abrirNueva(lotId = '', fijacion: any | null = null) {
    setError('');
    const f = fijacion;
    setPrecio(f?.fixedPrice ? aTexto(f.fixedPrice, unidadEscritura) : '');
    setFormulario({ lotId: lotId || (f ? String(f.lotId) : ''), fijacion: f, bloqueado: !!lotId || !!f });
  }

  async function guardar() {
    if (!formulario) return;
    if (!formulario.fijacion && !formulario.lotId) { setError('Elige el lote'); return; }
    let porKg = aKgTexto(precio, unidadEscritura);
    const errPrecio = errorDePrecio(porKg);
    if (errPrecio) { setError(errPrecio); return; }
    // Si no se tocó el precio, se manda el guardado tal cual (en $/qq se mostró redondeado al centavo).
    const guardado: number | undefined = formulario.fijacion?.fixedPrice;
    if (guardado && porKg !== null && Math.abs(porKg - guardado) < 0.0001) porKg = guardado;
    setSaving(true);
    setError('');
    try {
      if (formulario.fijacion) {
        await fixPrice(formulario.fijacion.id, { referencePrice: ice, fixedPrice: porKg });
      } else {
        await createPriceFixing({ lotId: Number(formulario.lotId), referencePrice: ice, fixedPrice: porKg });
      }
      setFormulario(null);
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo fijar el precio. Revisa los datos e inténtalo de nuevo.'));
      // Si el lote cambió mientras tanto (se liquidó), la lista se pone al día.
      load();
    } finally { setSaving(false); }
  }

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

  const precioLista = (porKg: number | null) => (porKg ? <>{unidadLista === 'QQ' ? formatMoney(desdeKg(porKg, 'QQ')) : formatUnitario(porKg)}<span className="cc-sub"> {sufLista}</span></> : '—');

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<Fila>({
    clave: 'fijaciones-4', // «-4»: «Frente a lo liquidado» arranca oculta (a 1440 px no cabía junto a Estado y Acciones); quien tenía guardada su disposición vuelve a la nueva
    filas: filasVista,
    idFila: (f) => f.id,
    ordenInicial: 'lote',
    direccionInicial: 'desc',
    estiloFila: (f) => (f.estado === 'BORRADA' ? { opacity: 0.55 } : undefined),
    // El total es solo de lo por fijar: en «Fijadas» y «Borradas» no aplica (saldría $0.00) y se quita; en «Todas» suma solo las filas por fijar.
    pie: vista === 'FIJADA' || vista === 'BORRADA'
      ? undefined
      : { etiqueta: 'Total por fijar', celdas: { valor: (visibles) => formatMoney(Math.round(visibles.reduce((s, f) => s + (f.valor ?? 0), 0) * 100) / 100) } },
    principal: {
      key: 'lote', filtro: { tipo: 'texto', getValue: (f) => f.codigo }, ancho: 140,
      label: 'Lote',
      orden: (f) => f.codigo,
      celda: (f) => <Codigo>{f.codigo}</Codigo>,
    },
    columnas: [
      {
        key: 'calidad', filtro: { tipo: 'valores', vacio: 'Sin calidad', getValues: (f) => f.calidad }, ancho: 170,
        label: 'Calidad',
        orden: (f) => f.calidad,
        celda: (f) => f.calidad || '—',
      },
      {
        key: 'proveedor', filtro: { tipo: 'valores', vacio: 'Sin dato', getValues: (f) => f.proveedor }, ancho: 160,
        label: 'Proveedor',
        ocultaPorDefecto: true,
        orden: (f) => f.proveedor,
        celda: (f) => f.proveedor || '—',
      },
      {
        key: 'peso', filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (f) => f.peso }, excel: { titulo: 'Peso (kg)' }, ancho: 120,
        label: 'Peso',
        derecha: true,
        orden: (f) => f.peso,
        celda: (f) => (f.peso > 0 ? formatKg(f.peso) : '—'),
      },
      {
        key: 'valor', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (f) => f.valor ?? 0 }, excel: { tipo: 'moneda', titulo: 'Valor por fijar ($)', valor: (f) => f.valor }, ancho: 130,
        label: 'Valor', derecha: true,
        ayuda: 'Lo que vale el cacao por fijar a su precio provisional, sin contar la humedad ni las impurezas (no se pagan). Es la misma cifra que «Por fijar» en el panel.',
        orden: (f) => f.valor ?? 0,
        celda: (f) => (f.valor != null ? formatMoney(f.valor) : <span className="cc-vacio">No aplica</span>),
      },
      {
        key: 'original', filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (f) => f.original }, excel: { titulo: 'Peso original (kg)' }, ancho: 150,
        label: 'Original',
        ocultaPorDefecto: true,
        derecha: true,
        orden: (f) => f.original,
        celda: (f) => formatKg(f.original),
      },
      {
        key: 'merma', excel: { titulo: 'Merma (kg)', valor: (f) => f.merma?.kg ?? null }, ancho: 130,
        label: 'Merma',
        ayuda: AYUDA_MERMA,
        ocultaPorDefecto: true,
        derecha: true,
        orden: (f) => f.merma?.kg ?? null,
        celda: (f) => (f.merma ? <>{formatKg(f.merma.kg)}<span className="cc-sub">{formatNum(f.merma.pct)}%</span></> : '—'),
      },
      {
        key: 'provisional', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatUnitario(n), getValue: (f) => f.provisional }, excel: { tipo: 'moneda', titulo: 'Precio provisional ($/kg)', valor: (f) => f.provisional || null }, ancho: 130, anchoExacto: true,
        label: 'Precio provisional',
        ayuda: AYUDA_PROVISIONAL,
        derecha: true,
        orden: (f) => f.provisional || null,
        celda: (f) => precioLista(f.provisional),
      },
      {
        key: 'diferencial', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => `$${n.toFixed(0)}/T`, getValue: (f) => f.diferencial }, excel: { titulo: 'Diferencial ($/T)' }, ancho: 130,
        label: 'Diferencial',
        ayuda: AYUDA_DIFERENCIAL,
        derecha: true,
        orden: (f) => f.diferencial || null,
        celda: (f) => (f.diferencial ? `${usdConSigno(f.diferencial, true)}/T` : '—'),
      },
      {
        key: 'fijado', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatUnitario(n), getValue: (f) => f.fijado }, excel: { tipo: 'moneda', titulo: 'Precio fijado ($/kg)', valor: (f) => f.fijado }, ancho: 130, anchoExacto: true,
        label: 'Precio fijado',
        ayuda: 'El precio definitivo que acordaste con el proveedor. Es un registro: no cambia lo que se paga.',
        derecha: true,
        orden: (f) => f.fijado || null,
        celda: (f) => precioLista(f.fijado),
      },
      {
        key: 'diferenciaLiq', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (f) => f.diferencia?.monto ?? null }, excel: { tipo: 'moneda', titulo: 'Frente a lo liquidado ($; + a favor del proveedor, − a favor de la empresa)', valor: (f) => f.diferencia?.monto ?? null }, ancho: 210,
        label: 'Frente a lo liquidado',
        ayuda: AYUDA_DIFERENCIA,
        derecha: true,
        orden: (f) => f.diferencia?.monto ?? null,
        celda: (f) => {
          const t = textoDiferencia(f);
          return (
            <span title={t.detalle}>
              {t.cifra ? <><strong className={t.tono === 'neg' ? 'cc-neg' : t.tono === 'pos' ? 'cc-pos' : undefined}>Diferencia: {t.cifra}</strong><span className="cc-sub cc-sub--bloque">{t.nota}</span></> : <span className="cc-gris">{t.nota}</span>}
            </span>
          );
        },
      },
      {
        key: 'fijadaEl', filtro: { tipo: 'fecha', soloDia: true, getValue: (f) => f.fijadaEl }, excel: { tipo: 'fecha' }, ancho: 140,
        label: 'Fijada el',
        ocultaPorDefecto: true,
        orden: (f) => (f.fijadaEl ? new Date(f.fijadaEl).getTime() : null),
        celda: (f) => (f.fijadaEl ? formatDateEc(f.fijadaEl) : '—'),
      },
      {
        key: 'referencia', excel: { tipo: 'moneda', titulo: 'Precio ICE hoy ($/T)', valor: () => (iceConfigurado ? ice : null) }, ancho: 150,
        label: 'ICE hoy',
        ayuda: 'ICE: precio de referencia del cacao en la bolsa de Nueva York, en dólares por tonelada. Es el que escribiste arriba, el de hoy.',
        derecha: true,
        ocultaPorDefecto: true,
        celda: () => (iceConfigurado ? `$${formatNum(ice)}/T` : '—'),
      },
      {
        key: 'limite', filtro: { tipo: 'fecha', soloDia: true, getValue: (f) => f.limite }, excel: { tipo: 'fecha' }, ancho: 150,
        label: 'Fecha límite',
        ocultaPorDefecto: true,
        orden: (f) => (f.limite ? new Date(f.limite).getTime() : null),
        celda: (f) => (f.limite ? formatDateEc(f.limite) : '—'),
      },
      {
        key: 'estado', filtro: { tipo: 'valores', orden: ['POR_FIJAR', 'FIJADA', 'BORRADA'], getValues: (f) => ({ valor: f.estado, etiqueta: etiquetaEstado(f.estado) }) }, excel: { valor: (f) => etiquetaEstado(f.estado) }, ancho: 120,
        label: 'Estado',
        orden: (f) => f.estado,
        celda: (f) => <Estado tono={tonoEstado(f.estado)} title={f.estado === 'BORRADA' && f.motivo ? `Motivo: ${f.motivo}` : undefined}>{etiquetaEstado(f.estado)}</Estado>,
      },
    ],
    anchoAcciones: 170,
    acciones: (f) => {
      if (f.estado === 'BORRADA') return null;
      const lista = f.estado === 'POR_FIJAR';
      const sinIce = !iceConfigurado;
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {f.puedeFijarse && (
            <button
              type="button"
              className="btn-sm-edit btn-sm-edit--texto"
              disabled={sinIce}
              title={sinIce ? 'Primero escribe el precio ICE de referencia' : undefined}
              onClick={() => requiereAdmin(lista ? 'fije el precio' : 'cambie el precio fijado', () => (f.fijacion ? abrirNueva('', f.fijacion) : abrirNueva(String(f.lotId))))}
            >
              {lista ? 'Fijar precio' : 'Editar'}
            </button>
          )}
          {f.fijacion && (
            <RowActionsMenu
              actions={[{
                label: 'Borrar fijación',
                danger: true,
                hint: 'Pide un motivo; no cambia el costo del lote ni lo que se paga',
                onClick: () => requiereAdmin('borre fijaciones', () => setBorrando(f.fijacion)),
              }]}
            />
          )}
        </div>
      );
    },
  });

  // ── Datos de la ventana ──
  const fijacionEditando = formulario?.fijacion ?? null;
  const loteElegido = formulario && !fijacionEditando
    ? porFijar.find((l: any) => String(l.id) === formulario.lotId) ?? null
    : fijacionEditando
      ? { ...fijacionEditando.lot, differential: fijacionEditando.differential, quality: fijacionEditando.lot?.quality, netWeight: fijacionEditando.lot?.netWeight, supplierName: null }
      : null;
  const difElegido: number = loteElegido ? (loteElegido.differential || 0) : 0;
  const sugeridoKg = loteElegido ? (ice + difElegido) / 1000 : null;
  const sufEscritura = unidadEscritura === 'QQ' ? '/qq' : '/kg';
  const textoSugerido = (kg: number) => (unidadEscritura === 'QQ' ? formatMoney(desdeKg(kg, 'QQ')) : formatUnitario(kg));
  const opcionesLote = porFijar.map((l: any) => {
    const dif = l.differential || 0;
    return {
      value: String(l.id),
      label: l.code,
      detalle: `${formatKg(l.netWeight)} · ${l.quality?.name || 'Sin calidad'} · provisional ${textoSugerido(l.averageCost)}${sufEscritura}${dif ? ` · diferencial ${usdConSigno(dif, true)}/T` : ''}`,
    };
  });
  // Los lotes que no se pueden fijar salen en gris al buscarlos, con el motivo («ya está liquidado: no se puede fijar»).
  const opcionesNoFijables = noFijables.map((l) => ({ value: `no-${l.id}`, label: l.code, motivo: l.motivo.charAt(0).toUpperCase() + l.motivo.slice(1) }));
  const porKgEscrito = aKgTexto(precio, unidadEscritura);
  const faltanForm: FaltaFormulario[] = [];
  if (formulario && !formulario.fijacion && !formulario.lotId) faltanForm.push({ id: 'fij-lote', etiqueta: 'Lote' });
  if (precio.trim() === '') faltanForm.push({ id: 'fij-precio', etiqueta: 'Precio fijado' });
  else if (errorDePrecio(porKgEscrito)) faltanForm.push({ id: 'fij-precio', etiqueta: `Precio fijado (de 0 a $${PRECIO_MAXIMO_KG}/kg)`, tipo: 'revisar' });
  const faltanIce: FaltaFormulario[] = [];
  if (iceInput.trim() === '' || !(Number(iceInput) > 0)) faltanIce.push({ id: 'fij-ice', etiqueta: 'Precio ICE' });

  const tituloVista = vista === 'POR_FIJAR' ? 'Exposición abierta' : vista === 'FIJADA' ? 'Fijadas' : vista === 'BORRADA' ? 'Borradas' : 'Todas las fijaciones';
  const vacioVista = vista === 'POR_FIJAR'
    ? 'No hay cacao por fijar: todo lo comprado a precio provisional ya está fijado o liquidado.'
    : vista === 'FIJADA' ? 'Todavía no hay fijaciones hechas.' : vista === 'BORRADA' ? 'No hay fijaciones borradas.' : 'Todavía no hay nada que mostrar.';

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Fijaciones de precio"
        description={<>Aquí fijas el precio definitivo de un cacao que compraste a precio provisional. Es un registro: no cambia lo que se paga. ¿No ves un lote? Los liquidados o pagados no se fijan<Ayuda texto="Solo se fija el precio de un lote que sigue sin liquidar. Si buscas un lote que no sale, abre «Nueva fijación» y escribe su código: te dice por qué no se puede fijar (ya liquidado, pagado, ya fijado…)." />.</>}
        actions={
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => requiereAdmin('cree la fijación', () => abrirNueva())} disabled={porFijar.length === 0 || !iceConfigurado} title={!iceConfigurado ? 'Primero escribe el precio ICE de referencia' : porFijar.length === 0 ? 'No hay lotes por fijar' : undefined}>
              <Plus size={16} aria-hidden /> Nueva fijación
            </button>
            {!loading && (!iceConfigurado || porFijar.length === 0) && (
              <span className="cc-ayuda cc-ayuda--aviso" role="status">
                {!iceConfigurado ? 'Primero escribe el precio ICE de referencia, en el recuadro de abajo.' : 'No hay lotes por fijar.'}
              </span>
            )}
          </div>
        }
      />

      {/* Precio ICE de referencia: lo escribe cada empresa; es la base del diferencial. Un solo botón. */}
      <div className="cc-ice-barra">
        <span className="cc-ice-titulo">Precio ICE de referencia<Ayuda texto="ICE: el precio del cacao en la bolsa de Nueva York, en dólares por tonelada. Es la base para calcular el diferencial." /></span>
        <strong className={iceConfigurado ? 'cc-ice-valor' : 'cc-ice-valor cc-ice-valor--vacio'}>{iceConfigurado ? `$${formatNum(ice)}/T` : 'Sin configurar'}</strong>
        {iceConfigurado && <span className="cc-gris cc-ice-equiv">= ${(ice / 1000).toFixed(4)} por kg · {formatMoney((ice / 1000) * 45.359237)} por quintal</span>}
        <button type="button" className="btn-secondary cc-ice-boton" onClick={empezarEdicionIce}>
          <Pencil size={14} aria-hidden /> {iceConfigurado ? 'Cambiar precio ICE' : 'Escribir precio ICE'}
        </button>
      </div>
      {!editingIce && iceError && <div className="auth-error-banner" style={{ marginBottom: 12 }}>{iceError}</div>}

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{buscador}<SelectorUnidadPrecio id="fij-ver-precios" /></div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      <ErrorBanner mensaje={errorLista} />

      <div className="admin-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <h2 style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0, color: 'var(--azul-oscuro)' }}>
            {tituloVista}{vista === 'POR_FIJAR' && <Ayuda texto={AYUDA_EXPOSICION} />}
          </h2>
          <span className="cc-precio-unidad" role="group" aria-label="Qué fijaciones ver">
            <button type="button" aria-pressed={vista === 'POR_FIJAR'} onClick={() => setVista('POR_FIJAR')}>Por fijar ({cuenta('POR_FIJAR')})</button>
            <button type="button" aria-pressed={vista === 'FIJADA'} onClick={() => setVista('FIJADA')}>Fijadas ({cuenta('FIJADA')})</button>
            <button type="button" aria-pressed={vista === 'BORRADA'} onClick={() => setVista('BORRADA')}>Borradas ({cuenta('BORRADA')})</button>
            <button type="button" aria-pressed={vista === 'TODAS'} onClick={() => setVista('TODAS')}>Todas</button>
          </span>
        </div>
        {loading ? (
          <div className="loading-state">Cargando fijaciones…</div>
        ) : filasVista.length === 0 ? (
          <div className="empty-state">{vacioVista}</div>
        ) : (
          tabla
        )}
      </div>

      {formulario && (
        <FormModal
          title={fijacionEditando ? `${fijacionEditando.status === 'OPEN' ? 'Fijar precio' : 'Editar precio'} — ${fijacionEditando.lot?.code ?? ''}` : 'Nueva fijación'}
          descripcion="Escribe el precio definitivo que acordaste con el proveedor. Queda fijado al guardar."
          submitLabel="Fijar precio"
          tamano="md"
          className="cc-modal"
          saving={saving}
          error={error}
          faltan={faltanForm}
          onClose={() => { setFormulario(null); setError(''); }}
          onSubmit={guardar}
        >
          <Seccion titulo="Lote" nota={formulario.bloqueado ? undefined : <>Solo lotes por fijar<Ayuda texto={AYUDA_PROVISIONAL} /></>}>
            {!formulario.bloqueado && (
              <Rejilla>
                <Campo etiqueta="Lote" htmlFor="fij-lote" obligatorio ancho={12}>
                  <SelectorCacao
                    id="fij-lote"
                    value={formulario.lotId}
                    options={opcionesLote}
                    onChange={(v) => setFormulario({ ...formulario, lotId: String(v) })}
                    placeholder="Busca por código de lote"
                    sinOpciones="No hay lotes por fijar"
                    soloAlBuscar={opcionesNoFijables}
                  />
                </Campo>
              </Rejilla>
            )}
            {loteElegido && (
              <div style={formulario.bloqueado ? undefined : { marginTop: 10 }}>
                <Ficha>
                  <Par etiqueta="Lote"><Codigo>{loteElegido.code}</Codigo></Par>
                  <Par etiqueta="Calidad">{loteElegido.quality?.name}</Par>
                  <Par etiqueta="Peso">{formatKg(loteElegido.netWeight)}</Par>
                  <Par etiqueta="Precio provisional" ayuda={AYUDA_PROVISIONAL}>{loteElegido.averageCost > 0 ? `${textoSugerido(loteElegido.averageCost)}${sufEscritura}` : null}</Par>
                  <Par etiqueta="Diferencial" ayuda={AYUDA_DIFERENCIAL}>{usdConSigno(difElegido)}/T</Par>
                  <Par etiqueta="Proveedor">{loteElegido.supplierName}</Par>
                </Ficha>
              </div>
            )}
          </Seccion>
          <Seccion titulo="Precio">
            <Rejilla>
              <Campo etiqueta="Precio fijado" htmlFor="fij-precio" obligatorio ancho={7}>
                <PrecioConUnidad id="fij-precio" valor={precio} onChange={setPrecio} unidad={unidadEscritura} onUnidad={setUnidadEscritura} placeholder="Precio definitivo" invalido={precio.trim() !== '' && !!errorDePrecio(porKgEscrito)} />
              </Campo>
              <Calculado etiqueta={`Precio sugerido (${unidadEscritura === 'QQ' ? '$/qq' : '$/kg'})`} ancho={5} valor={sugeridoKg !== null ? textoSugerido(sugeridoKg) : '—'} />
              {sugeridoKg !== null && <p className="cc-ayuda cc-c12" style={{ margin: 0 }}>Sugerido = (ICE ${formatNum(ice)} + diferencial {usdConSigno(difElegido)}) ÷ 1000 por kg. Es solo una referencia.</p>}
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
          message={`Vas a borrar la fijación de ${borrando.lot?.code ?? 'este lote'}. Queda registrada como borrada (con su motivo) y, si el lote sigue sin liquidar, vuelve a poder fijarse. No cambia el costo del lote ni lo que se paga.`}
          confirmLabel="Borrar fijación"
          onCancel={() => setBorrando(null)}
          onConfirm={(motivo) => borrarFijacion(borrando, motivo)}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
  );
}
