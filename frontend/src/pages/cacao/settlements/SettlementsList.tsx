import { useState, useEffect, useRef } from 'react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ErrorBanner from '../../../components/common/ErrorBanner';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { getSettlements, approveSettlements } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import { formatDateEc, formatMoney, formatKg, estadoLiquidacion, apiErrorMessage } from '../utils';
import { useTablaCacao } from '../useTablaCacao';
import { Estado, Codigo, useAvisoExito } from '../ui';
import { SettlementFormModal, type InicialLiquidacion } from './SettlementForm';
import { useUnidadPrecio, desdeKg } from '../precioUnidad';
import '../cacao-pagos.css';

const codigoLiq = (id: number) => `LIQ-${String(id).padStart(4, '0')}`;
const liquidaciones = (n: number) => `${n} ${n === 1 ? 'liquidación' : 'liquidaciones'}`;

interface Resultado { aprobadas: number[]; omitidas: { id: number; motivo: string }[] }

export default function SettlementsList() {
  const navigate = useNavigate();
  const exito = useAvisoExito();
  const { unidad, setUnidad } = useUnidadPrecio();
  const abrev = unidad === 'QQ' ? 'qq' : 'kg';
  const dec = 2; // en las listas, 2 decimales en las dos unidades; los 4 del $/kg se ven en el detalle
  const precioTxt = (porKg: number) => `$${desdeKg(porKg, unidad).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
  const [params, setParams] = useSearchParams();
  // «Nueva liquidación» es una ventana encima de la lista; ?nueva=1 la abre (la ruta vieja /new redirige aquí).
  // Desde «Liquidar» en Recepciones llegan además proveedor, lote y periodo: la ventana abre con eso ya elegido.
  const leerInicial = (q: URLSearchParams): InicialLiquidacion | null => {
    const proveedor = q.get('proveedor');
    if (!proveedor) return null;
    return { supplierId: proveedor, lotId: q.get('lote') || '', desde: q.get('desde') || '', hasta: q.get('hasta') || '' };
  };
  const [creando, setCreando] = useState(params.get('nueva') === '1');
  const [inicial, setInicial] = useState<InicialLiquidacion | null>(() => (params.get('nueva') === '1' ? leerInicial(params) : null));
  useEffect(() => {
    if (params.get('nueva') === '1') {
      setInicial(leerInicial(params));
      setCreando(true);
      ['nueva', 'proveedor', 'lote', 'desde', 'hasta'].forEach((k) => params.delete(k));
      setParams(params, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, setParams]);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Aprobación en bloque
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());
  const [confirmando, setConfirmando] = useState(false);
  const [aprobando, setAprobando] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const resultadoRef = useRef<HTMLDivElement>(null);
  // Quien no puede aprobar ve los botones igual y, al usarlos, se le explica a quién acudir (no se esconden).
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);

  const me = getUser();
  const puedeDecidir = me?.role === 'ADMIN' || me?.role === 'MANAGER';
  // Solo se puede aprobar una liquidación pendiente que creó otra persona (misma regla del detalle).
  const seleccionable = (s: any) => s.status === 'PENDING' && s.createdBy !== me?.id;

  const load = () => getSettlements().then(setSettlements).finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  // El resultado se pinta arriba de la tabla: si la persona ya bajó hasta un botón, no lo vería.
  useEffect(() => {
    if (resultado) resultadoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [resultado]);

  // El estado se filtra desde la cabecera de su columna, como en las demás tablas.
  const filtradas = settlements;
  const aprobables = filtradas.filter(seleccionable);
  const elegidas = settlements.filter((s) => seleccion.has(s.id) && seleccionable(s));
  // «Valor del cacao» = lo que vale lo entregado; «a pagar» = ese valor menos el anticipo que se descuenta.
  const totalElegidas = elegidas.reduce((suma, s) => suma + (s.totalAmount || 0), 0);
  const anticiposElegidos = elegidas.reduce((suma, s) => suma + (s.advanceApplied || 0), 0);
  const aPagarDe = (s: any) => Math.round(((s.totalAmount || 0) - (s.advanceApplied || 0)) * 100) / 100;
  // Si no hay nada que aprobar, se dice por qué: no hay pendientes, o las pendientes las creó la misma persona (quien crea no aprueba).
  const pendientes = filtradas.filter((s) => s.status === 'PENDING');
  const pendientesMias = pendientes.filter((s) => s.createdBy === me?.id);
  const motivoSinSeleccion = pendientes.length === 0
      ? 'No hay liquidaciones pendientes por aprobar'
      : pendientesMias.length === pendientes.length
        ? (pendientes.length === 1
          ? 'La única liquidación pendiente la creaste tú, y quien crea una liquidación no la aprueba: debe aprobarla otra persona'
          : `Las ${pendientes.length} liquidaciones pendientes las creaste tú, y quien crea una liquidación no la aprueba: debe aprobarlas otra persona`)
        : 'Ninguna de las liquidaciones pendientes la puedes aprobar tú';

  const alternar = (id: number) =>
    setSeleccion((prev) => {
      const sig = new Set(prev);
      if (sig.has(id)) sig.delete(id); else sig.add(id);
      return sig;
    });

  const alternarTodas = () =>
    setSeleccion(aprobables.every((s) => seleccion.has(s.id)) ? new Set() : new Set(aprobables.map((s) => s.id)));

  async function aprobarElegidas() {
    setConfirmando(false);
    setAprobando(true);
    setError('');
    try {
      const r = await approveSettlements(elegidas.map((s) => s.id));
      if (r.omitidas.length === 0 && r.aprobadas.length > 0) {
        exito.mostrar(`Se aprobaron ${liquidaciones(r.aprobadas.length)}: ${r.aprobadas.map(codigoLiq).join(', ')}`);
      } else {
        setResultado(r);
      }
      setSeleccion(new Set());
      await load();
    } catch (err: any) {
      console.error(err);
      setError(apiErrorMessage(err, 'No se pudieron aprobar las liquidaciones. Inténtalo de nuevo.'));
    } finally { setAprobando(false); }
  }

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'liquidaciones',
    filas: filtradas,
    idFila: (s) => s.id,
    ordenInicial: 'id',
    direccionInicial: 'desc',
    principal: {
      key: 'id', filtro: { tipo: 'texto', getValue: (s) => codigoLiq(s.id) }, excel: { valor: (s) => codigoLiq(s.id) }, ancho: 130,
      label: 'ID',
      orden: (s) => s.id,
      celda: (s) => (
        <button type="button" className="cc-id" title="Abrir la liquidación"
          onClick={() => navigate(`/cacao/settlements/${s.id}`, { state: { from: '/cacao/settlements' } })}>{codigoLiq(s.id)}</button>
      ),
    },
    columnas: [
      { key: 'proveedor', filtro: { tipo: 'valores', vacio: 'Sin proveedor', getValues: (s) => (s.supplier?.name ? { valor: String(s.supplier.id ?? s.supplier.name), etiqueta: s.supplier.name } : null) }, ancho: 230, label: 'Proveedor', orden: (s) => s.supplier?.name, celda: (s) => s.supplier?.name || '—' },
      { key: 'fecha', filtro: { tipo: 'fecha', soloDia: true, getValue: (s) => s.date }, excel: { tipo: 'fecha' }, ancho: 138, label: 'Fecha', orden: (s) => new Date(s.date).getTime(), celda: (s) => formatDateEc(s.date) },
      {
        key: 'estado', filtro: { tipo: 'valores', getValues: (s) => ({ valor: s.status, etiqueta: estadoLiquidacion(s.status).label }) }, ancho: 140,
        label: 'Estado',
        orden: (s) => estadoLiquidacion(s.status).label,
        celda: (s) => {
          const e = estadoLiquidacion(s.status);
          return <Estado tono={e.tono}>{e.label}</Estado>;
        },
      },
      { key: 'monto', filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (s) => s.totalAmount }, excel: { tipo: 'moneda', titulo: 'Valor del cacao ($)' }, derecha: true, ancho: 130, label: 'Valor del cacao', orden: (s) => s.totalAmount, celda: (s) => <span title="Lo que vale el cacao liquidado, antes de descontar el anticipo">{formatMoney(s.totalAmount)}</span> },
      { key: 'apagar', filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (s) => aPagarDe(s) }, excel: { tipo: 'moneda', titulo: 'A pagar, descontado el anticipo ($)', valor: (s) => aPagarDe(s) }, derecha: true, ancho: 140, label: 'A pagar', orden: (s) => aPagarDe(s), celda: (s) => <strong title={s.advanceApplied > 0 ? `Valor del cacao menos ${formatMoney(s.advanceApplied)} de anticipo` : 'Sin anticipo descontado'}>{formatMoney(aPagarDe(s))}</strong> },
      { key: 'peso', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (s) => s.totalNetWeight }, excel: { titulo: 'Peso a pagar (kg)' }, derecha: true, ancho: 130, label: 'Peso a pagar', ayuda: 'Peso neto de la báscula menos humedad, impurezas y calificación: es el peso por el que se paga.', orden: (s) => s.totalNetWeight, celda: (s) => formatKg(s.totalNetWeight) },
      { key: 'precio', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => `${precioTxt(n)}/${abrev}`, getValue: (s) => s.finalPrice }, excel: { tipo: 'moneda', titulo: 'Precio Final ($/kg)' }, derecha: true, ancho: 130, label: 'Precio final', orden: (s) => s.finalPrice, celda: (s) => <>{precioTxt(s.finalPrice)}<span className="cc-sub">/{abrev}</span></> },
      {
        key: 'periodo', filtro: { tipo: 'fecha', soloDia: true, getValue: (s) => s.periodStart, getFin: (s) => s.periodEnd }, excel: { valor: (s) => `${formatDateEc(s.periodStart)} - ${formatDateEc(s.periodEnd)}` }, ancho: 190, ocultaPorDefecto: true,
        label: 'Periodo',
        orden: (s) => new Date(s.periodStart).getTime(),
        celda: (s) => `${formatDateEc(s.periodStart)} – ${formatDateEc(s.periodEnd)}`,
      },
      { key: 'descuentos', filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (s) => s.totalDeductions }, excel: { titulo: 'Descuentos (kg)' }, derecha: true, ancho: 130, ocultaPorDefecto: true, label: 'Descuentos', ayuda: 'Peso neto de la báscula menos el peso a pagar: lo que se quita por humedad, impurezas y calificación.', orden: (s) => s.totalDeductions, celda: (s) => formatKg(s.totalDeductions) },
    ],
    // La casilla de «aprobar» vive junto a «Ver» (no antes del código): así los códigos quedan alineados a la izquierda.
    acciones: (s) => (
      <div className="cp-acciones-fila">
        {puedeDecidir && (
          seleccionable(s)
            ? <input type="checkbox" className="cc-casilla" checked={seleccion.has(s.id)} onChange={() => alternar(s.id)} aria-label={`Marcar ${codigoLiq(s.id)} para aprobar`} title="Marcar para aprobar" />
            : <span className="cp-acciones-hueco" aria-hidden />
        )}
        <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => navigate(`/cacao/settlements/${s.id}`, { state: { from: '/cacao/settlements' } })}>Ver</button>
      </div>
    ),
  });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Liquidaciones"
        description="Lo que se le paga a cada proveedor por su cacao. Un gerente debe aprobar la liquidación antes de que nazca la deuda."
        actions={
          <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setCreando(true)}>
            <Plus size={16} aria-hidden /> Nueva liquidación
          </button>
        }
      />

      <div className="filter-bar filter-bar--cacao filter-bar--liq">
        <div className="filter-bar-fields">
          {buscador}
          <span className="cc-unidad-barra">
            <span id="liq-ver-precios">Ver precios en</span>
            <span className="cc-precio-unidad cp-unidad-barra" role="group" aria-labelledby="liq-ver-precios" title="Unidad en que se muestra el precio final">
              <button type="button" aria-pressed={unidad === 'QQ'} onClick={() => setUnidad('QQ')}>$/qq</button>
              <button type="button" aria-pressed={unidad === 'KG'} onClick={() => setUnidad('KG')}>$/kg</button>
            </span>
          </span>
        </div>
        <div className="filter-bar-actions">
          {/* Siempre visibles (no aparecen ni desaparecen): se desactivan cuando no aplican. */}
          <div className="cp-seleccion">
          <button className="btn-secondary cp-btn-barra" disabled={puedeDecidir && aprobables.length === 0}
            title={puedeDecidir && aprobables.length === 0 ? motivoSinSeleccion : 'Marca o desmarca todas las pendientes que puedes aprobar'}
            onClick={() => (puedeDecidir ? alternarTodas() : setSoloAdmin('apruebe liquidaciones'))}>
            Seleccionar por aprobar
          </button>
          {/* Solo aparece cuando hay algo marcado: con «(0)» no había nada que aprobar. */}
          {(aprobando || elegidas.length > 0) && (
            <button className="auth-btn cp-btn-barra cp-btn-barra--aprobar" disabled={aprobando}
              onClick={() => (puedeDecidir ? setConfirmando(true) : setSoloAdmin('apruebe liquidaciones'))}>
              {aprobando ? 'Aprobando…' : `Aprobar seleccionadas (${elegidas.length})`}
            </button>
          )}
          </div>
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      {/* Solo explica por qué NO hay nada que aprobar. Con pendientes aprobables no se pide «elegir»: «Seleccionar por aprobar» las marca. */}
      {puedeDecidir && aprobables.length === 0 && elegidas.length === 0 && !aprobando && settlements.some((s) => s.status === 'PENDING') && (
        <p className="cc-nota" style={{ margin: '-4px 0 12px' }}>{motivoSinSeleccion}.</p>
      )}

      <ErrorBanner mensaje={error} />

      {exito.aviso}

      {resultado && (
        <div ref={resultadoRef} className={resultado.omitidas.length > 0 ? 'auth-error-banner' : 'auth-info-banner'} style={{ marginBottom: 16 }}>
          <div>
            {resultado.aprobadas.length > 0
              ? `Se aprobaron ${liquidaciones(resultado.aprobadas.length)}: ${resultado.aprobadas.map(codigoLiq).join(', ')}.`
              : 'No se aprobó ninguna liquidación.'}
          </div>
          {resultado.omitidas.length > 0 && (
            <div style={{ marginTop: 6 }}>
              No se pudieron aprobar:
              <ul style={{ margin: '4px 0 0 18px' }}>
                {resultado.omitidas.map((o) => <li key={o.id}>{codigoLiq(o.id)}: {o.motivo}</li>)}
              </ul>
            </div>
          )}
          <button className="btn-secondary" style={{ marginTop: 8 }} onClick={() => setResultado(null)}>Entendido</button>
        </div>
      )}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando liquidaciones...</div>
        ) : settlements.length === 0 ? (
          <div className="empty-state">Todavía no hay liquidaciones. Liquida lo que le debes a un proveedor con «Nueva liquidación»; un gerente la aprueba y recién ahí nace la cuenta por pagar.</div>
        ) : (
          tabla
        )}
      </div>

      {confirmando && (
        <ConfirmDialog
          title="Aprobar liquidaciones"
          message={`Vas a aprobar ${liquidaciones(elegidas.length)}. Valor del cacao: ${formatMoney(totalElegidas)}${anticiposElegidos > 0 ? `; se descuentan ${formatMoney(anticiposElegidos)} de anticipos, así que se pagará ${formatMoney(totalElegidas - anticiposElegidos)}` : '; no se descuenta ningún anticipo'}. Se generará la cuenta por pagar de cada una y ya se podrán pagar.`}
          confirmLabel="Aprobar"
          onCancel={() => setConfirmando(false)}
          onConfirm={aprobarElegidas}
        />
      )}
      {creando && (
        <SettlementFormModal
          inicial={inicial}
          onClose={() => { setCreando(false); setInicial(null); }}
          onCreated={(id) => {
            setCreando(false);
            setInicial(null);
            exito.mostrar(
              <>Liquidación <Codigo>{codigoLiq(id)}</Codigo> creada. Queda por aprobar: la cuenta por pagar nace cuando un gerente la apruebe.</>,
              <Link className="enlace-tabla" to={`/cacao/settlements/${id}`} state={{ from: '/cacao/settlements' }}>Ver detalle</Link>,
            );
            void load();
          }}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
  );
}
