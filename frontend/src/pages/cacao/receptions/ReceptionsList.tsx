import { useState, useEffect } from 'react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { getReceptions, getSuppliers, getQualities, assignReceptionSupplier, setReceptionPrice, closeReception, reopenReception, voidReception, importarTickets, descargarPlantillaTickets, correctReception, getReceptionCorrections, type CorreccionRecepcion } from '../../../services/cacao.service';
import { formatDateEc, apiErrorMessage, formatNum, formatKg } from '../utils';
import { etiquetaTipoId } from '../identificacion';
import { ReceptionFormModal } from './ReceptionForm';
import { Estado, Codigo, Campo, Rejilla, Seccion, Calculado, ResumenItem, Ayuda, useAvisoExito, type Tono } from '../ui';
import { AvisoGuiaRepetida, avisoDeGuiaRepetida } from './guiaRepetida';
import { AvisoValorInusual } from './valorInusual';
import { MSG_PESO_TOPE, avisoInusualDelServidor, avisoValorInusual, errorPesoTope } from '../limites';
import { useIrAlPrimerError } from '../irAlPrimerError';
import { AYUDA_PRECIO_PACTADO } from '../textos';
import { errorPeso, errorPorcentaje, errorPrecioKg, errorSumaDescuentos, errorTaraContraBruto, aNumero } from './validacionRecepcion';
import { PrecioConUnidad, SelectorUnidadPrecio, useUnidadPrecio, aKg, desdeKg, type UnidadPrecio } from '../precioUnidad';
import { useTablaCacao } from '../useTablaCacao';
import { useCacaoUnidades, ABREVIATURA_UNIDAD as UNIT_ABBR } from '../useCacaoUnidades';
import { getUser } from '../../../services/auth.service';
import MotivoDialog from '../MotivoDialog';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ErrorBanner from '../../../components/common/ErrorBanner';
import RowActionsMenu, { type RowAction } from '../../../components/common/RowActionsMenu';
import FormModal, { type FaltaFormulario } from '../../../components/common/FormModal';
import ImportarCacaoModal from '../ImportarCacaoModal';
import SelectorCacao from '../SelectorCacao';
import { Upload, ShieldCheck, Plus } from 'lucide-react';
import { usePerm } from '../../../contexts/PermissionsContext';

const PERFIL_PESAJE: Record<string, string> = { BULTOS: 'Por bultos', BASCULA: 'En báscula' };

/** Cómo entró el ticket. Lo que no es manual está protegido: su peso no se edita, solo tara y descuentos con motivo. */
const ORIGEN: Record<string, { label: string; ayuda: string }> = {
  MANUAL: { label: 'Manual', ayuda: 'Se digitó a mano en la pantalla' },
  IMPORTED: { label: 'Importado', ayuda: 'Llegó de un archivo o de un equipo. Su peso bruto está protegido: se corrigen la tara y lo demás, con motivo' },
  SCANNED: { label: 'Escaneado', ayuda: 'Se escaneó. Su peso bruto está protegido: se corrigen la tara y lo demás, con motivo' },
};
const redondear4 = (n: number) => Math.round(n * 10000) / 10000;
/**
 * Un peso guardado en kg (4 decimales), pasado a la unidad del ticket con los menos decimales que vuelvan
 * al mismo kg: 4,5359 kg sale como 10 lb y no como 9,9999 (el kg guardado ya viene redondeado).
 */
const enUnidadLegible = (kg: number, factor: number) => {
  for (let d = 0; d <= 4; d++) {
    const v = Math.round((kg / factor) * 10 ** d) / 10 ** d;
    if (Math.abs(redondear4(v * factor) - kg) < 0.0001) return v;
  }
  return redondear4(kg / factor);
};

interface EstadoCorreccion {
  rec: any; gross: string; tare: string; humidity: string; impurities: string; qualityId: string; supplierId: string;
  calidades: any[] | null; proveedores: any[] | null; fase: 'form' | 'motivo'; error: string;
  /** Con el proveedor nuevo la guía se repite (409): aviso dentro del formulario y motivo ya escrito, a la espera de confirmar. */
  avisoGuia?: string; motivo?: string;
  /** Peso nuevo muy por encima de lo habitual: aviso ámbar dentro del formulario hasta que la persona confirme (`confirmoInusual`). */
  avisoInusual?: string; confirmoInusual?: boolean;
}

/** Cuánto de la entrega ya se le liquidó al proveedor: lo liquidado (sin contar rechazos ni anulaciones) frente al peso neto recibido. */
function estadoLiquidacionEntrega(r: { netWeight: number; liquidadoKg?: number; porAprobarKg?: number; closedAt?: string | null; voidedAt?: string | null }): { orden: number; label: string; tono: Tono } {
  // Una recepción anulada (registrada por error) se muestra aparte de todo lo demás.
  if (r.voidedAt) return { orden: 4, label: 'Anulada', tono: 'alerta' };
  // Una entrega que se decidió no pagar («No liquidar» en el menú) se muestra aparte, sin importar cuánto se liquidó.
  if (r.closedAt) return { orden: 3, label: 'Excluida', tono: 'neutro' };
  const liquidado = r.liquidadoKg || 0;
  // Misma tolerancia de redondeo que usa el servidor al topar la liquidación.
  if (liquidado <= 0.001) return { orden: 0, label: 'Sin liquidar', tono: 'espera' };
  if (liquidado < r.netWeight - 0.001) return { orden: 1, label: 'Parcial', tono: 'info' };
  // Toda la entrega está en liquidaciones, pero si alguna sigue «Por aprobar» todavía no está liquidada de verdad.
  if ((r.porAprobarKg || 0) > 0.001) return { orden: 2, label: 'En aprobación', tono: 'naranja' };
  return { orden: 2, label: 'Liquidada', tono: 'ok' };
}

export default function ReceptionsList() {
  const { factor: factorUnidad } = useCacaoUnidades();
  const exito = useAvisoExito();
  // Al intentar guardar una ventana con algo por corregir, la vista va al primer campo con error.
  useIrAlPrimerError();
  const [params, setParams] = useSearchParams();
  // «Nueva recepción» es una ventana encima de la lista; ?nueva=1 la abre (desde el tablero o la ruta vieja /new).
  const [creando, setCreando] = useState(params.get('nueva') === '1');
  useEffect(() => {
    if (params.get('nueva') === '1') { setCreando(true); params.delete('nueva'); setParams(params, { replace: true }); }
  }, [params, setParams]);
  // Unidad con que se VE la columna «Precio pactado» (selector de la barra). La unidad en que se escribe un precio en la ventana
  // «Poner precio» es otra cosa y no la cambia.
  const { unidad: unidadPrecio } = useUnidadPrecio();
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  // Entrega que se registró sin precio (la calidad es de precio provisional y quien la registró no ve dinero).
  const [poniendoPrecio, setPoniendoPrecio] = useState<{ rec: any; precio: string; unidad: UnidadPrecio; error: string; guardando: boolean; calidad?: any | null; avisoInusual?: string } | null>(null);
  // Ticket que entró «Sin proveedor»: se le asigna el real antes de liquidar.
  const [asignando, setAsignando] = useState<{ rec: any; proveedores: any[] | null; supplierId: string; error: string; guardando: boolean; avisoGuia?: string } | null>(null);
  const [receptions, setReceptions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cerrando, setCerrando] = useState<any | null>(null);
  const [reabriendo, setReabriendo] = useState<any | null>(null);
  const [anulando, setAnulando] = useState<any | null>(null);
  const [importando, setImportando] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState<EstadoCorreccion | null>(null);
  const [guardandoCorreccion, setGuardandoCorreccion] = useState(false);
  const [verCorrecciones, setVerCorrecciones] = useState<{ rec: any; lista: CorreccionRecepcion[] | null; error: string } | null>(null);
  // Cada acción se muestra solo a quien el servidor se la permite (2026-12-21): la báscula no ve botones que se le negarían.
  //  · Asignar proveedor, «No liquidar» y Reabrir: administrador o gerente.
  //  · Poner precio y Liquidar: administrador con permiso de Pagos y cobros (es dinero).
  //  · Anular, corregir y importar: administrador.
  const rol = getUser()?.role;
  const esAdmin = rol === 'ADMIN';
  const puedeDecidir = esAdmin || rol === 'MANAGER';
  const conDinero = esAdmin && canWrite('CACAO_PAGOS');

  /** Abre «Nueva liquidación» con el proveedor, el lote y el periodo (el día de la entrega) ya puestos. */
  function liquidar(r: any) {
    const dia = new Date(r.date).toISOString().slice(0, 10);
    const q = new URLSearchParams({ nueva: '1', proveedor: String(r.supplier?.id ?? r.supplierId), lote: String(r.lot?.id ?? r.lotId), desde: dia, hasta: dia });
    navigate(`/cacao/settlements?${q.toString()}`);
  }

  // Si la lista no carga (p. ej. el super administrador, que no tiene empresa), se muestra el motivo
  // del servidor en lugar de la lista vacía.
  const [errorCarga, setErrorCarga] = useState('');
  const load = () => getReceptions()
    .then((data) => { setReceptions(data); setErrorCarga(''); })
    .catch((err) => setErrorCarga(apiErrorMessage(err, 'No se pudieron cargar las recepciones. Recarga la página o inténtalo más tarde.')))
    .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  async function ejecutar(fn: () => Promise<unknown>, fallback: string, exitoTexto?: string) {
    setError('');
    try {
      await fn();
      if (exitoTexto) exito.mostrar(exitoTexto);
      await load();
    } catch (err: any) {
      setError(apiErrorMessage(err, fallback));
    }
  }

  function getOrigWeight(kg: number, unit: string | null) {
    if (!unit || unit === 'KG') return null;
    // El peso del saco es el de la empresa; si aún no lo configuró no se inventa una conversión.
    const factor = factorUnidad(unit);
    if (!factor) return null;
    return { value: (kg / factor).toFixed(2), abbr: UNIT_ABBR[unit] || unit };
  }

  // Los pesos de la lista van SIEMPRE en kg (2026-12-22: no se mezclan kg y qq en la misma columna). La unidad en que se
  // digitó el ticket sigue visible al pasar el mouse sobre el peso y en la columna «Entrada» (oculta por defecto, se activa en «Columnas»).
  const pesoConUnidad = (kg: number, unit: string | null, negrita?: boolean) => {
    const orig = getOrigWeight(kg, unit);
    return (
      <span style={negrita ? { fontWeight: 700 } : undefined} title={orig ? `${orig.value} ${orig.abbr}` : undefined}>
        {formatKg(kg)}
      </span>
    );
  };

  /** La tara y los descuentos actuales de la entrega, en la unidad en que se recibió. */
  async function abrirCorreccion(r: any) {
    const f = factorUnidad(r.unitOfMeasure || 'KG');
    setCorrigiendo({
      rec: r,
      gross: f ? String(enUnidadLegible(r.grossWeight, f)) : '',
      tare: f ? String(enUnidadLegible(r.tare, f)) : '',
      humidity: String(r.humidity),
      impurities: String(r.impurities),
      qualityId: r.qualityId ? String(r.qualityId) : '',
      supplierId: r.supplier?.esGenerico ? '' : String(r.supplier?.id ?? r.supplierId ?? ''),
      calidades: null,
      proveedores: null,
      fase: 'form',
      error: '',
    });
    try {
      const [calidades, proveedores] = await Promise.all([getQualities(), getSuppliers()]);
      setCorrigiendo((c) => (c && c.rec.id === r.id ? { ...c, calidades, proveedores } : c));
    } catch (err) {
      console.error(err);
      setCorrigiendo((c) => (c && c.rec.id === r.id ? { ...c, calidades: [], proveedores: [], error: apiErrorMessage(err, 'No se pudieron cargar las calidades y los proveedores. Cierra la ventana e inténtalo de nuevo.') } : c));
    }
  }

  /** Abre «Poner precio»; trae la calidad de la entrega para decir qué tipo de precio resulta. */
  async function abrirPrecio(r: any) {
    setPoniendoPrecio({ rec: r, precio: '', unidad: unidadPrecio, error: '', guardando: false, calidad: undefined });
    try {
      const calidades = await getQualities();
      setPoniendoPrecio((p) => (p && p.rec.id === r.id ? { ...p, calidad: calidades.find((q: any) => q.id === r.qualityId) ?? null } : p));
    } catch (err) {
      console.error(err);
      setPoniendoPrecio((p) => (p && p.rec.id === r.id ? { ...p, calidad: null } : p));
    }
  }

  async function guardarPrecio(confirmado = false) {
    if (!poniendoPrecio) return;
    // Se escribe en $/qq o $/kg; se guarda siempre por kilo.
    const precio = aKg(Number(poniendoPrecio.precio), poniendoPrecio.unidad);
    const errLimite = errorPrecioKg(precio, poniendoPrecio.precio);
    if (errLimite) { setPoniendoPrecio({ ...poniendoPrecio, error: errLimite }); return; }
    if (!Number.isFinite(precio) || precio <= 0) {
      setPoniendoPrecio({ ...poniendoPrecio, error: poniendoPrecio.unidad === 'QQ' ? 'Escribe un precio por quintal mayor a cero' : 'Escribe un precio por kilo mayor a cero' });
      return;
    }
    // Un precio de menos de $50/qq no se bloquea: se pregunta «¿Seguro?» dentro de la ventana.
    const aviso = confirmado ? null : avisoValorInusual(null, precio);
    if (aviso) { setPoniendoPrecio({ ...poniendoPrecio, avisoInusual: aviso, error: '' }); return; }
    setPoniendoPrecio({ ...poniendoPrecio, guardando: true, error: '', avisoInusual: undefined });
    try {
      await setReceptionPrice(poniendoPrecio.rec.id, precio, confirmado);
      exito.mostrar('Precio guardado');
      setPoniendoPrecio(null);
      await load();
    } catch (err) {
      const inusual = avisoInusualDelServidor(err);
      if (inusual) { setPoniendoPrecio((p) => (p ? { ...p, guardando: false, avisoInusual: inusual, error: '' } : p)); return; }
      console.error(err);
      setPoniendoPrecio((p) => (p ? { ...p, guardando: false, error: apiErrorMessage(err, 'No se pudo guardar el precio. Inténtalo de nuevo.') } : p));
    }
  }

  async function abrirAsignar(r: any) {
    setAsignando({ rec: r, proveedores: null, supplierId: '', error: '', guardando: false });
    try {
      const lista = await getSuppliers();
      setAsignando((a) => (a ? { ...a, proveedores: lista } : a));
    } catch (err) {
      console.error(err);
      setAsignando((a) => (a ? { ...a, proveedores: [], error: apiErrorMessage(err, 'No se pudo cargar la lista de proveedores. Inténtalo de nuevo.') } : a));
    }
  }

  async function guardarAsignacion(confirmarGuia = false) {
    if (!asignando) return;
    if (!asignando.supplierId) {
      setAsignando({ ...asignando, error: 'Elige el proveedor de este ticket' });
      return;
    }
    setAsignando({ ...asignando, guardando: true, error: '' });
    try {
      await assignReceptionSupplier(asignando.rec.id, Number(asignando.supplierId), confirmarGuia);
      exito.mostrar('Proveedor asignado');
      setAsignando(null);
      await load();
    } catch (err) {
      // El proveedor elegido ya tiene esa guía en otra recepción: se avisa dentro de la ventana y se pide confirmar.
      const guia = avisoDeGuiaRepetida(err);
      if (guia) { setAsignando((a) => (a ? { ...a, guardando: false, avisoGuia: guia, error: '' } : a)); return; }
      console.error(err);
      setAsignando((a) => (a ? { ...a, guardando: false, error: apiErrorMessage(err, 'No se pudo asignar el proveedor. Inténtalo de nuevo.') } : a));
    }
  }

  function pedirMotivo() {
    if (!corrigiendo) return;
    const { rec, gross, tare, humidity, impurities, qualityId, supplierId } = corrigiendo;
    const f = factorUnidad(rec.unitOfMeasure || 'KG');
    const num = (t: string) => (t.trim() === '' ? NaN : Number(t));
    const falla = (error: string) => setCorrigiendo({ ...corrigiendo, error });
    if (!f) return falla('Falta configurar el peso del saco para corregir el peso de este ticket');
    if ([gross, tare, humidity, impurities].some((t) => Number.isNaN(num(t)))) return falla('Escribe el peso bruto, la tara, la humedad y las impurezas (usa 0 si no hay)');
    if (num(gross) <= 0) return falla('El peso bruto tiene que ser mayor a cero');
    if (num(tare) < 0) return falla('La tara no puede ser negativa');
    if (num(humidity) < 0 || num(humidity) > 100 || num(impurities) < 0 || num(impurities) > 100) return falla('La humedad y las impurezas van de 0 a 100');
    if (redondear4(num(tare) * f) >= redondear4(num(gross) * f)) return falla('Con ese peso el neto queda en cero o negativo: revisa el peso bruto y la tara');
    if (errorPesoTope(redondear4(num(gross) * f))) return falla(MSG_PESO_TOPE);
    const igual = Math.abs(redondear4(num(gross) * f) - rec.grossWeight) < 0.0001 && Math.abs(redondear4(num(tare) * f) - rec.tare) < 0.0001 && num(humidity) === rec.humidity && num(impurities) === rec.impurities
      && (!qualityId || Number(qualityId) === rec.qualityId) && (!supplierId || Number(supplierId) === (rec.supplier?.id ?? rec.supplierId));
    if (igual) return falla('No cambiaste ningún valor');
    // Un peso nuevo de más de 50.000 kg no se bloquea: se pregunta «¿Seguro?» dentro del formulario.
    const netoNuevo = redondear4(redondear4(num(gross) * f) - redondear4(num(tare) * f));
    const aviso = corrigiendo.confirmoInusual || Math.abs(netoNuevo - rec.netWeight) < 0.0001 ? null : avisoValorInusual(netoNuevo, null);
    if (aviso) { setCorrigiendo({ ...corrigiendo, error: '', avisoInusual: aviso }); return; }
    setCorrigiendo({ ...corrigiendo, error: '', avisoInusual: undefined, fase: 'motivo' });
  }

  async function guardarCorreccion(reason: string, confirmarGuia = false, confirmarInusual = false) {
    if (!corrigiendo) return;
    const { rec, gross, tare, humidity, impurities, qualityId, supplierId } = corrigiendo;
    const f = factorUnidad(rec.unitOfMeasure || 'KG') || 1;
    const datos: { grossWeight?: number; tare?: number; humidity?: number; impurities?: number; qualityId?: number; supplierId?: number; reason: string; confirmDuplicateGuide?: boolean; confirmUnusual?: boolean } = { reason };
    if (confirmarGuia) datos.confirmDuplicateGuide = true;
    if (confirmarInusual || corrigiendo.confirmoInusual) datos.confirmUnusual = true;
    if (!rec.protegida && Math.abs(redondear4(Number(gross) * f) - rec.grossWeight) >= 0.0001) datos.grossWeight = Number(gross);
    if (qualityId && Number(qualityId) !== rec.qualityId) datos.qualityId = Number(qualityId);
    if (supplierId && Number(supplierId) !== (rec.supplier?.id ?? rec.supplierId)) datos.supplierId = Number(supplierId);
    if (Math.abs(redondear4(Number(tare) * f) - rec.tare) >= 0.0001) datos.tare = Number(tare);
    if (Number(humidity) !== rec.humidity) datos.humidity = Number(humidity);
    if (Number(impurities) !== rec.impurities) datos.impurities = Number(impurities);
    setGuardandoCorreccion(true);
    try {
      await correctReception(rec.id, datos);
      exito.mostrar('Corrección guardada');
      setCorrigiendo(null);
      await load();
    } catch (err: any) {
      // Con el proveedor nuevo la guía se repite: se vuelve al formulario con el aviso y se guarda el motivo ya escrito.
      const guia = avisoDeGuiaRepetida(err);
      if (guia) { setCorrigiendo({ ...corrigiendo, fase: 'form', error: '', avisoGuia: guia, motivo: reason }); return; }
      // El servidor también vigila el peso fuera de lo habitual (por si la pantalla no lo vio).
      const inusual = avisoInusualDelServidor(err);
      if (inusual) { setCorrigiendo({ ...corrigiendo, fase: 'form', error: '', avisoInusual: inusual, motivo: reason }); return; }
      // Se vuelve al formulario con el motivo del servidor (p. ej. «el lote ya se usó»).
      setCorrigiendo({ ...corrigiendo, fase: 'form', avisoGuia: undefined, error: apiErrorMessage(err, 'No se pudo guardar la corrección. Revisa los datos e inténtalo de nuevo.') });
    } finally {
      setGuardandoCorreccion(false);
    }
  }

  async function abrirHistorial(r: any) {
    setVerCorrecciones({ rec: r, lista: null, error: '' });
    try {
      setVerCorrecciones({ rec: r, lista: await getReceptionCorrections(r.id), error: '' });
    } catch (err: any) {
      setVerCorrecciones({ rec: r, lista: [], error: apiErrorMessage(err, 'No se pudo cargar el historial.') });
    }
  }

  // «Poner precio»: el límite se dice bajo el campo apenas se escribe un precio que no sirve.
  const errPrecioModal = poniendoPrecio ? errorPrecioKg(aNumero(poniendoPrecio.precio) === null ? null : aKg(Number(poniendoPrecio.precio), poniendoPrecio.unidad), poniendoPrecio.precio) : '';

  const sinProveedor = receptions.filter((r) => r.supplier?.esGenerico && !r.voidedAt && !r.closedAt).length;

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'recepciones',
    filas: receptions,
    idFila: (r) => r.id,
    estiloFila: (r) => (r.voidedAt ? { opacity: 0.55 } : undefined),
    ordenInicial: 'fecha',
    direccionInicial: 'desc',
    principal: { key: 'fecha', filtro: { tipo: 'fecha', soloDia: true, getValue: (r) => r.date }, excel: { tipo: 'fecha' }, ancho: 122, label: 'Fecha', orden: (r) => new Date(r.date).getTime() + r.id / 1000, celda: (r) => formatDateEc(r.date) },
    columnas: [
      { key: 'proveedor', filtro: { tipo: 'valores', vacio: 'Sin proveedor', getValues: (r) => (r.supplier?.name ? { valor: String(r.supplier.id ?? r.supplier.name), etiqueta: r.supplier.name } : null) }, ancho: 235, label: 'Proveedor', orden: (r) => r.supplier?.name, celda: (r) => (r.supplier?.esGenerico ? <Estado tono="naranja" title="Falta asignarle el proveedor antes de liquidar">Sin proveedor</Estado> : (r.supplier?.name || '—')) },
      { key: 'guia', filtro: { tipo: 'texto', getValue: (r) => r.guideNumber }, ancho: 175, label: 'Guía', orden: (r) => r.guideNumber, celda: (r) => <Codigo title={r.guideNumber}>{r.guideNumber}</Codigo> },
      { key: 'neto', filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (r) => r.netWeight }, excel: { titulo: 'Peso Neto (kg)' }, ancho: 120, derecha: true, label: 'Peso neto', orden: (r) => r.netWeight, celda: (r) => pesoConUnidad(r.netWeight, r.unitOfMeasure, true) },
      { key: 'precio', dinero: true, ancho: 130, anchoExacto: true, filtro: { tipo: 'numero', formato: (n) => `$${n.toFixed(2)}`, getValue: (r) => r.provisionalPrice }, excel: { tipo: 'moneda', titulo: 'Precio pactado ($/kg)' }, derecha: true, label: 'Precio pactado', ayuda: AYUDA_PRECIO_PACTADO, orden: (r) => r.provisionalPrice, celda: (r) => (r.provisionalPrice > 0 ? <span title={`$${r.provisionalPrice.toFixed(4)}/kg`}>{`$${formatNum(desdeKg(r.provisionalPrice, unidadPrecio), 2, true)}`}<span className="cc-sub">/{unidadPrecio === 'QQ' ? 'qq' : 'kg'}</span></span> : <span className="cc-vacio">Sin precio</span>) },
      {
        key: 'liquidacion', filtro: { tipo: 'valores', getValues: (r) => estadoLiquidacionEntrega(r).label }, excel: { valor: (r) => estadoLiquidacionEntrega(r).label }, ancho: 200, anchoExacto: true,
        label: 'Liquidación',
        orden: (r) => estadoLiquidacionEntrega(r).orden,
        celda: (r) => {
          const e = estadoLiquidacionEntrega(r);
          const detalle = r.voidedAt
            ? `Anulada el ${formatDateEc(r.voidedAt)}: ${r.voidReason || 'sin motivo'}`
            : r.closedAt
            ? `Excluida de liquidación el ${formatDateEc(r.closedAt)}: ${r.closeReason || 'sin motivo'}`
            : `Liquidado ${formatNum(r.liquidadoKg || 0)} de ${formatKg(r.netWeight)}${(r.porAprobarKg || 0) > 0.001 ? ` (${formatNum(r.porAprobarKg)} en una liquidación por aprobar)` : ''}`;
          return (
            <Estado tono={e.tono} title={detalle}>{e.label}</Estado>
          );
        },
      },
      {
        key: 'lote', ocultaPorDefecto: true, filtro: { tipo: 'valores', vacio: 'Sin lote', getValues: (r) => r.lot?.code }, ancho: 150,
        label: 'Lote',
        orden: (r) => r.lot?.code,
        celda: (r) =>
          r.lot ? (
            <Codigo>{r.lot.code}</Codigo>
          ) : '—',
      },
      { key: 'ticket', ocultaPorDefecto: true, filtro: { tipo: 'texto', getValue: (r) => r.ticketNumber }, ancho: 160, label: 'Ticket', orden: (r) => r.ticketNumber, celda: (r) => <Codigo>{r.ticketNumber}</Codigo> },
      { key: 'humedad', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => `${n}%`, getValue: (r) => r.humidity }, excel: { tipo: 'porcentaje', titulo: 'Humedad (%)' }, derecha: true, label: 'Humedad %', orden: (r) => r.humidity, celda: (r) => `${r.humidity}%` },
      { key: 'impurezas', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => `${n}%`, getValue: (r) => r.impurities }, excel: { tipo: 'porcentaje', titulo: 'Impurezas (%)' }, derecha: true, label: 'Impurezas %', orden: (r) => r.impurities, celda: (r) => `${r.impurities}%` },
      { key: 'bruto', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (r) => r.grossWeight }, excel: { titulo: 'Peso Bruto (kg)' }, ancho: 150, derecha: true, label: 'Peso bruto', orden: (r) => r.grossWeight, celda: (r) => pesoConUnidad(r.grossWeight, r.unitOfMeasure) },
      { key: 'punto', ocultaPorDefecto: true, filtro: { tipo: 'valores', vacio: 'Sin punto', getValues: (r) => r.punto?.nombre }, ancho: 150, label: 'Punto de acopio', orden: (r) => r.punto?.nombre, celda: (r) => r.punto?.nombre || '—' },
      {
        key: 'origen', ocultaPorDefecto: true, filtro: { tipo: 'valores', orden: ['Manual', 'Importado', 'Escaneado'], getValues: (r) => ORIGEN[r.origin]?.label ?? 'Manual' },
        excel: { valor: (r) => ORIGEN[r.origin]?.label ?? 'Manual' }, ancho: 130, label: 'Origen',
        orden: (r) => ORIGEN[r.origin]?.label ?? 'Manual',
        celda: (r) => {
          const o = ORIGEN[r.origin] ?? ORIGEN.MANUAL;
          return (
            <span title={o.ayuda} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {o.label}
              {r.protegida && <ShieldCheck size={13} aria-label="Protegida" style={{ color: '#285e61' }} />}
              {r.correctionCount > 0 && <Estado tono="espera" title="Tiene correcciones registradas">Corregida</Estado>}
            </span>
          );
        },
      },
      {
        key: 'entrada', ocultaPorDefecto: true, filtro: { tipo: 'valores', orden: ['KG', 'TON', 'SACO', 'QQ', 'LB'], getValues: (r) => r.unitOfMeasure || 'KG' },
        label: 'Entrada',
        orden: (r) => r.unitOfMeasure || 'KG',
        ancho: 90,
        celda: (r) => UNIT_ABBR[r.unitOfMeasure || 'KG'] || r.unitOfMeasure || 'kg',
      },
      { key: 'tara', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (r) => r.tare }, excel: { titulo: 'Tara (kg)' }, ancho: 130, derecha: true, label: 'Tara', ayuda: 'Peso del envase o del vehículo, que se resta del peso bruto para sacar el neto.', orden: (r) => r.tare, celda: (r) => pesoConUnidad(r.tare, r.unitOfMeasure) },
      {
        key: 'consignacion', ocultaPorDefecto: true, filtro: { tipo: 'valores', orden: ['En consignación', 'Compra directa'], getValues: (r) => (r.consigned ? 'En consignación' : 'Compra directa') },
        excel: { valor: (r) => (r.consigned ? 'En consignación' : 'Compra directa') }, ancho: 140,
        label: 'Consignación',
        orden: (r) => (r.consigned ? 1 : 0),
        celda: (r) => (r.consigned
          ? <Estado tono="morado" title="Se le paga al proveedor después de venderla">En consignación</Estado>
          : '—'),
      },
      { key: 'perfil', filtro: { tipo: 'valores', vacio: 'Sin perfil', getValues: (r) => PERFIL_PESAJE[r.weighingProfile] }, excel: { valor: (r) => PERFIL_PESAJE[r.weighingProfile] || '' }, ancho: 130, label: 'Perfil de pesaje', ayuda: 'Cómo se pesó el cacao: por bultos (sacos contados) o en báscula.', ocultaPorDefecto: true, orden: (r) => r.weighingProfile, celda: (r) => PERFIL_PESAJE[r.weighingProfile] || '—' },
      { key: 'chofer', filtro: { tipo: 'texto', getValue: (r) => r.driverName }, ancho: 170, label: 'Chofer', ocultaPorDefecto: true, orden: (r) => r.driverName, celda: (r) => r.driverName || '—' },
      { key: 'placa', filtro: { tipo: 'texto', getValue: (r) => r.vehiclePlate }, ancho: 110, label: 'Placa', ocultaPorDefecto: true, orden: (r) => r.vehiclePlate, celda: (r) => r.vehiclePlate || '—' },
      { key: 'pesadas', filtro: { tipo: 'numero', formato: (n) => `${n} pesadas`, getValue: (r) => r.weighingCount || 1 }, excel: { valor: (r) => r.weighingCount || 1, titulo: 'Pesadas' }, ancho: 100, derecha: true, label: 'Pesadas', orden: (r) => r.weighingCount || 1, celda: (r) => (r.weighingCount > 1 ? <span title="El ticket se pesó por tandas: el detalle está en el lote">{r.weighingCount} pesadas</span> : '—'), ocultaPorDefecto: true },
      { key: 'calificacion', filtro: { tipo: 'numero', formato: (n) => `${n}%`, getValue: (r) => r.calificacionPct ?? 0 }, excel: { tipo: 'porcentaje', titulo: 'Calificación (%)', valor: (r) => r.calificacionPct ?? 0 }, ancho: 120, derecha: true, label: 'Calificación %', ayuda: 'Porcentaje del peso que no se paga por la calidad del grano.', ocultaPorDefecto: true, orden: (r) => r.calificacionPct ?? 0, celda: (r) => (r.calificacionPct ? `${r.calificacionPct}%` : '—') },
    ],
    // Una sola acción principal por fila, la que sigue en el camino de la entrega: Asignar (falta el proveedor) →
    // Poner precio (falta el precio) → Liquidar. Lo demás («No liquidar», corregir, anular) va detrás de «⋯».
    acciones: (r) => {
      if (r.voidedAt) return null;
      const orden = estadoLiquidacionEntrega(r).orden;
      const sinProveedorReal = !!r.supplier?.esGenerico;
      const sinPrecio = !r.closedAt && !(r.provisionalPrice > 0) && !(r.liquidadoKg > 0);
      const porLiquidar = !r.closedAt && (orden === 0 || orden === 1);
      let principal = null;
      if (r.closedAt) {
        if (puedeDecidir) principal = <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => setReabriendo(r)}>Reabrir</button>;
      } else if (sinProveedorReal) {
        if (puedeDecidir) principal = <button className="btn-sm-edit btn-sm-edit--texto" title="Este ticket no tiene proveedor y no se puede liquidar sin uno" aria-label="Asignar proveedor" onClick={() => abrirAsignar(r)}>Asignar</button>;
      } else if (sinPrecio) {
        if (conDinero) principal = <button className="btn-sm-edit btn-sm-edit--texto" title="La entrega se registró sin precio: con él se liquida" onClick={() => { void abrirPrecio(r); }}>Poner precio</button>;
      } else if (porLiquidar && conDinero) {
        principal = <button className="btn-sm-edit btn-sm-edit--texto" title="Abre la liquidación de esta entrega con el proveedor y el lote ya elegidos" onClick={() => liquidar(r)}>Liquidar</button>;
      }
      const extras: RowAction[] = [];
      // Si falta el proveedor, «Asignar» es lo primero; el precio queda aquí hasta que se asigne.
      if (conDinero && sinProveedorReal && sinPrecio) {
        extras.push({
          label: 'Poner precio',
          hint: 'La entrega se registró sin precio: con este precio se liquida y se valora el lote',
          onClick: () => { void abrirPrecio(r); },
        });
      }
      if (puedeDecidir && !r.closedAt && orden !== 2) {
        extras.push({
          label: 'No liquidar',
          hint: 'Esta entrega no se le pagará al proveedor y deja de ofrecerse al liquidar. Se revierte con Reabrir.',
          onClick: () => setCerrando(r),
        });
      }
      // Corregir peso, descuentos, calidad o proveedor, con motivo y mientras no esté liquidada (un ticket
      // importado o escaneado mantiene protegido el peso bruto). Ya liquidada: sale apagada y dice por qué.
      if (esAdmin) {
        const liquidada = (r.liquidadoKg || 0) > 0.001;
        extras.push({
          label: 'Corregir',
          hint: liquidada
            ? 'Ya está liquidada: primero reabre la liquidación (recházala o anúlala)'
            : r.protegida
            ? 'Peso, descuentos, calidad o proveedor, con motivo. El peso bruto del ticket está protegido'
            : 'Peso, descuentos, calidad o proveedor, con motivo. Queda registro en el historial',
          disabled: liquidada,
          onClick: () => { void abrirCorreccion(r); },
        });
      }
      if (r.correctionCount > 0) {
        extras.push({ label: `Ver correcciones (${r.correctionCount})`, onClick: () => abrirHistorial(r) });
      }
      if (esAdmin) {
        extras.push({
          label: 'Anular recepción',
          danger: true,
          // Igual que «Corregir» (ronda 9): una recepción liquidada no se anula; sale apagada y dice por qué.
          hint: (r.liquidadoKg || 0) > 0.001
            ? 'Ya está liquidada: primero reabre la liquidación (recházala o anúlala)'
            : 'Para un error de registro: el lote queda en cero',
          disabled: (r.liquidadoKg || 0) > 0.001,
          onClick: () => setAnulando(r),
        });
      }
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {principal}
          {extras.length > 0 && <RowActionsMenu actions={extras} />}
        </div>
      );
    },
  });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Recepciones"
        description="Cada entrega de cacao que recibes. Al guardarla se crea su lote y entra al inventario."
        actions={
          <>
            {esAdmin && (
              <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setImportando(true)} title="Crear recepciones desde una hoja de cálculo o CSV de tickets de pesaje">
                <Upload size={14} aria-hidden /> Importar tickets
              </button>
            )}
            <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setCreando(true)}><Plus size={16} aria-hidden /> Nueva recepción</button>
          </>
        }
      />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{buscador}<SelectorUnidadPrecio id="rec-ver-precios" /></div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      <ErrorBanner mensaje={error} />

      {sinProveedor > 0 && (
        <div className="cc-aviso" role="status">
          <strong>{sinProveedor === 1 ? '1 ticket sin proveedor' : `${sinProveedor} tickets sin proveedor`}</strong>
          <span>{puedeDecidir ? 'No se pueden liquidar hasta asignarles el proveedor real con «Asignar» en su fila.' : 'No se pueden liquidar hasta que un gerente o un administrador les asigne el proveedor real.'}</span>
        </div>
      )}

      {exito.aviso}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando recepciones...</div>
        ) : errorCarga ? (
          <ErrorBanner mensaje={errorCarga} />
        ) : receptions.length === 0 ? (
          <div className="empty-state">Todavía no hay recepciones. Cada vez que un proveedor te entregue cacao, regístralo con «Nueva recepción»: se crea su lote y entra al inventario.</div>
        ) : (
          tabla
        )}
      </div>
      {!esAdmin && !loading && receptions.length > 0 && (
        <p className="cc-ayuda" style={{ margin: '8px 2px 0' }}>Para corregir una entrega, pide al administrador.</p>
      )}

      {cerrando && (
        <MotivoDialog
          tipo="RECEPCION"
          title="No liquidar esta entrega"
          ejemplo="cacao devuelto al proveedor"
          message={`Esta entrega (guía ${cerrando.guideNumber}) no se le pagará al proveedor; deja de ofrecerse al liquidar. Puedes revertirlo con Reabrir.`}
          confirmLabel="No liquidar"
          onCancel={() => setCerrando(null)}
          onConfirm={(reason) => {
            const r = cerrando;
            setCerrando(null);
            ejecutar(() => closeReception(r.id, reason), 'No se pudo excluir la entrega de la liquidación.', 'Entrega excluida de liquidación');
          }}
        />
      )}
      {reabriendo && (
        <ConfirmDialog
          title="Reabrir entrega"
          message={`La entrega con guía ${reabriendo.guideNumber} volverá a ofrecerse al liquidar. ¿Reabrirla?`}
          confirmLabel="Sí, reabrir"
          onCancel={() => setReabriendo(null)}
          onConfirm={() => {
            const r = reabriendo;
            setReabriendo(null);
            ejecutar(() => reopenReception(r.id), 'No se pudo reabrir la entrega.', 'Entrega reabierta: vuelve a ofrecerse al liquidar');
          }}
        />
      )}
      {anulando && (
        <MotivoDialog
          tipo="ANULACION"
          title="Anular recepción"
          ejemplo="la recepción se registró dos veces"
          message={`Vas a anular la entrega con guía ${anulando.guideNumber}: su lote (${anulando.lot?.code || 'sin lote'}) quedará en cero y anulado. Solo se puede si no se ha liquidado ni embarcado.`}
          confirmLabel="Anular recepción"
          onCancel={() => setAnulando(null)}
          onConfirm={(reason) => {
            const r = anulando;
            setAnulando(null);
            ejecutar(() => voidReception(r.id, reason), 'No se pudo anular la recepción.', 'Recepción anulada');
          }}
        />
      )}
      {importando && (
        <ImportarCacaoModal
          titulo="Importar tickets de pesaje"
          descripcion="Descarga la plantilla, llena un ticket por fila (proveedor por su identificación, calidad, unidad, peso bruto y tara) y súbela. Cada ticket válido crea una recepción «Importado»: su peso queda protegido. Antes de guardar verás qué entra, qué tiene error y qué ticket ya estaba registrado."
          clave="importar-tickets"
          etiquetaReferencia="Ticket"
          etiquetaDetalle="Proveedor, fecha y neto"
          plural="tickets"
          nombrePlantilla="plantilla-tickets-pesaje.xlsx"
          descargarPlantilla={descargarPlantillaTickets}
          importar={importarTickets}
          onClose={() => setImportando(false)}
          onDone={() => { void load(); }}
        />
      )}
      {asignando && (
        <FormModal className="cc-modal" tamano="sm"
          title="Asignar proveedor al ticket"
          descripcion={`Ticket ${asignando.rec.ticketNumber || asignando.rec.guideNumber}: llegó sin proveedor. Elige el proveedor real; después se liquida como cualquier otro. Queda registrado quién lo asignó y cuándo.`}
          submitLabel="Asignar proveedor"
          saving={asignando.guardando}
          error={asignando.error}
          onClose={() => setAsignando(null)}
          onSubmit={() => { void guardarAsignacion(); }}
        >
          {asignando.avisoGuia && (
            <AvisoGuiaRepetida mensaje={asignando.avisoGuia} guardando={asignando.guardando} onConfirmar={() => void guardarAsignacion(true)} onRevisar={() => setAsignando((a) => (a ? { ...a, avisoGuia: undefined } : a))} />
          )}
          <div className="form-group">
            <label htmlFor="rec-asignar">Proveedor *</label>
            <SelectorCacao id="rec-asignar" value={asignando.supplierId} disabled={asignando.proveedores === null}
              options={(asignando.proveedores ?? []).map((p) => ({ value: String(p.id), label: p.name, detalle: p.idNumber ? `${etiquetaTipoId(p.idType)} ${p.idNumber}` : 'Sin identificación' }))}
              onChange={(v) => setAsignando({ ...asignando, supplierId: String(v), error: '', avisoGuia: undefined })}
              placeholder={asignando.proveedores === null ? 'Cargando proveedores…' : 'Busca por nombre o RUC / cédula'}
              sinOpciones="No hay proveedores: créalos en Proveedores" />
          </div>
        </FormModal>
      )}
      {poniendoPrecio && (
        <FormModal className="cc-modal" tamano="sm"
          title="Poner precio a la entrega"
          descripcion={`Guía ${poniendoPrecio.rec.guideNumber}: se registró sin precio. Con el precio que escribas se liquida al proveedor y se valora el lote. Solo se puede mientras el lote no tenga liquidaciones ni movimientos.`}
          submitLabel="Guardar precio"
          saving={poniendoPrecio.guardando}
          error={poniendoPrecio.error}
          onClose={() => setPoniendoPrecio(null)}
          onSubmit={() => { void guardarPrecio(); }}
          faltan={errPrecioModal ? [{ id: 'rec-precio', etiqueta: 'Precio', tipo: 'revisar' }] : []}
        >
          {poniendoPrecio.avisoInusual && (
            <AvisoValorInusual mensaje={poniendoPrecio.avisoInusual} guardando={poniendoPrecio.guardando} onConfirmar={() => void guardarPrecio(true)} onRevisar={() => setPoniendoPrecio((p) => (p ? { ...p, avisoInusual: undefined } : p))} />
          )}
          <Rejilla>
            <Campo etiqueta={<>Precio<Ayuda texto="Precio provisional: el precio con el que se compra hoy. El definitivo se acuerda después con el proveedor, en Fijaciones de precio." /></>} htmlFor="rec-precio" obligatorio ancho={12} error={errPrecioModal || false}>
              <PrecioConUnidad id="rec-precio" valor={poniendoPrecio.precio} unidad={poniendoPrecio.unidad} onUnidad={(u) => setPoniendoPrecio((p) => (p ? { ...p, unidad: u } : p))}
                onChange={(v) => setPoniendoPrecio((p) => (p ? { ...p, precio: v, error: '', avisoInusual: undefined } : p))} invalido={!!errPrecioModal} />
            </Campo>
            <p className="cc-ayuda cc-c12" style={{ margin: 0 }}>
              {poniendoPrecio.calidad?.isFixedPrice
                ? <>La calidad {poniendoPrecio.calidad.name} es de precio fijo, pero esta entrega entró sin precio: el que escribas queda como precio de esta entrega. </>
                : <>Se registrará como <strong>precio provisional</strong>{poniendoPrecio.calidad ? ` (calidad ${poniendoPrecio.calidad.name})` : ''}: se puede fijar después en Fijaciones de precio. </>}
              El tipo de precio se cambia en <button type="button" className="enlace-tabla" onClick={() => navigate('/cacao/configuracion?tab=calidades')}>Configuración → Calidades</button>.
            </p>
          </Rejilla>
        </FormModal>
      )}
      {corrigiendo?.fase === 'form' && (() => {
        const c = corrigiendo;
        const f = factorUnidad(c.rec.unitOfMeasure || 'KG') || 1;
        const ab = UNIT_ABBR[c.rec.unitOfMeasure || 'KG'] || 'kg';
        const porTandas = (c.rec.weighingCount || 0) > 1;
        // Peso bruto: protegido en un ticket importado o escaneado; la tara y el bruto no se tocan si se pesó por tandas.
        const brutoBloqueado = !!c.rec.protegida || porTandas;
        const pesoBloqueado = porTandas;
        const bruto = Number(c.gross);
        const tara = Number(c.tare);
        const neto = Number.isFinite(bruto) && Number.isFinite(tara) && c.gross.trim() !== '' && c.tare.trim() !== '' ? redondear4(redondear4(bruto * f) - redondear4(tara * f)) : null;
        const cambia = neto !== null && Math.abs(neto - c.rec.netWeight) > 0.00005;
        const cargando = c.calidades === null || c.proveedores === null;
        // Cada número se valida antes de pasar al motivo y dice bajo su campo qué está mal y cuál es el límite.
        const eBruto = brutoBloqueado ? '' : errorPeso(c.gross, 'peso bruto') || errorPesoTope(redondear4(bruto * f));
        const eTara = pesoBloqueado ? '' : errorPeso(c.tare, 'tara') || errorTaraContraBruto(c.gross, c.tare);
        const eHum = errorPorcentaje(c.humidity, 'humedad');
        const eImp = errorPorcentaje(c.impurities, 'impurezas');
        const eSuma = !eHum && !eImp ? errorSumaDescuentos(c.humidity, c.impurities, String(c.rec.calificacionPct ?? 0)) : '';
        const faltanCorr: FaltaFormulario[] = [];
        if (eBruto) faltanCorr.push({ id: 'corr-bruto', etiqueta: 'Peso bruto', tipo: 'revisar' });
        if (eTara) faltanCorr.push({ id: 'corr-tara', etiqueta: 'Tara', tipo: 'revisar' });
        if (eHum || eSuma) faltanCorr.push({ id: 'corr-hum', etiqueta: 'Humedad', tipo: 'revisar' });
        if (eImp) faltanCorr.push({ id: 'corr-imp', etiqueta: 'Impurezas', tipo: 'revisar' });
        return (
          <FormModal className="cc-modal" tamano="md"
            title="Corregir recepción"
            descripcion={`Guía ${c.rec.guideNumber}${c.rec.ticketNumber ? ` · ticket ${c.rec.ticketNumber}` : ''} (${ORIGEN[c.rec.origin]?.label ?? 'Manual'}). Cambia lo que esté mal; en el siguiente paso indicas el motivo y queda en el historial quién, cuándo y por qué. Solo se puede mientras la entrega no esté liquidada.`}
            submitLabel="Continuar"
            error={c.error}
            faltan={faltanCorr}
            onClose={() => setCorrigiendo(null)}
            onSubmit={pedirMotivo}
            resumen={<><ResumenItem etiqueta="Neto hoy" valor={formatKg(c.rec.netWeight)} />{cambia && neto !== null && <ResumenItem etiqueta="Quedaría en" valor={formatKg(neto)} />}</>}
          >
            {c.avisoInusual && (
              <AvisoValorInusual mensaje={c.avisoInusual} guardando={guardandoCorreccion} textoConfirmar={c.motivo ? 'Sí, está bien: guardar' : 'Sí, está bien: continuar'} onRevisar={() => setCorrigiendo({ ...c, avisoInusual: undefined })}
                onConfirmar={() => { if (c.motivo) void guardarCorreccion(c.motivo, false, true); else setCorrigiendo({ ...c, avisoInusual: undefined, confirmoInusual: true, fase: 'motivo' }); }} />
            )}
            {c.avisoGuia && (
              <AvisoGuiaRepetida mensaje={c.avisoGuia} guardando={guardandoCorreccion} onConfirmar={() => { if (c.motivo) void guardarCorreccion(c.motivo, true); }} onRevisar={() => setCorrigiendo({ ...c, avisoGuia: undefined })} />
            )}
            <Seccion titulo="Peso" nota={porTandas ? 'Este ticket se pesó por tandas: su peso no se corrige desde aquí' : c.rec.protegida ? 'El peso bruto de un ticket importado o escaneado está protegido' : 'Si cambias el peso, el lote y el inventario se ajustan solos'}>
              <Rejilla>
                <Campo etiqueta={`Peso bruto (${ab})`} htmlFor="corr-bruto" ancho={4} error={eBruto}>
                  <input id="corr-bruto" className={eBruto ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.0001" min="0" disabled={brutoBloqueado} value={c.gross} onChange={(e) => setCorrigiendo({ ...c, gross: e.target.value, error: '', avisoInusual: undefined, confirmoInusual: false })} />
                </Campo>
                <Campo etiqueta={`Tara (${ab})`} htmlFor="corr-tara" ancho={4} ayuda="Peso del envase o del vehículo." error={eTara}>
                  <input id="corr-tara" className={eTara ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.0001" min="0" disabled={pesoBloqueado} value={c.tare} onChange={(e) => setCorrigiendo({ ...c, tare: e.target.value, error: '', avisoInusual: undefined, confirmoInusual: false })} />
                </Campo>
                <Calculado etiqueta="Peso neto" valor={neto !== null ? formatKg(neto) : '—'} sub={cambia ? `antes ${formatKg(c.rec.netWeight)}` : undefined} ancho={4} />
              </Rejilla>
            </Seccion>
            <Seccion titulo="Descuentos" nota="Se restan del peso al liquidar">
              <Rejilla>
                <Campo etiqueta="Humedad (%)" htmlFor="corr-hum" ancho={4} ayuda="Se descuenta del peso el mismo porcentaje que midió la báscula. Ej.: 8 % quita 8 kg de cada 100 kg." error={eHum || eSuma}>
                  <input id="corr-hum" className={eHum || eSuma ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.01" min="0" max="100" value={c.humidity} onChange={(e) => setCorrigiendo({ ...c, humidity: e.target.value, error: '' })} />
                </Campo>
                <Campo etiqueta="Impurezas (%)" htmlFor="corr-imp" ancho={4} ayuda="Restos que no son cacao; también se descuentan del peso." error={eImp}>
                  <input id="corr-imp" className={eImp ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.01" min="0" max="100" value={c.impurities} onChange={(e) => setCorrigiendo({ ...c, impurities: e.target.value, error: '' })} />
                </Campo>
              </Rejilla>
            </Seccion>
            <Seccion titulo="Calidad y proveedor" nota="El precio de la entrega no cambia">
              <Rejilla>
                <Campo etiqueta="Calidad" htmlFor="corr-calidad" ancho={6}>
                  <SelectorCacao id="corr-calidad" value={c.qualityId} disabled={cargando}
                    options={(c.calidades ?? []).map((q) => ({ value: String(q.id), label: q.name }))}
                    onChange={(v) => setCorrigiendo({ ...c, qualityId: String(v), error: '' })}
                    placeholder={cargando ? 'Cargando…' : 'Elige la calidad'} sinOpciones="No hay calidades: créalas en Configuración" />
                </Campo>
                <Campo etiqueta="Proveedor" htmlFor="corr-proveedor" ancho={6} ayuda={c.rec.supplier?.esGenerico ? 'Hoy está «Sin proveedor»: aquí puedes asignarle el real.' : undefined}>
                  <SelectorCacao id="corr-proveedor" value={c.supplierId} disabled={cargando}
                    options={(c.proveedores ?? []).filter((p) => !p.esGenerico).map((p) => ({ value: String(p.id), label: p.name, detalle: p.idNumber ? `${etiquetaTipoId(p.idType)} ${p.idNumber}` : 'Sin identificación' }))}
                    onChange={(v) => setCorrigiendo({ ...c, supplierId: String(v), error: '', avisoGuia: undefined })}
                    placeholder={cargando ? 'Cargando…' : 'Busca por nombre o RUC / cédula'} sinOpciones="No hay proveedores: créalos en Proveedores" />
                </Campo>
              </Rejilla>
            </Seccion>
            <p className="cc-ayuda" style={{ margin: 0 }}>Cambiar el peso o la calidad solo se permite mientras el lote no haya salido en un embarque ni tenga una fijación de precio.</p>
          </FormModal>
        );
      })()}
      {corrigiendo?.fase === 'motivo' && (
        <MotivoDialog
          tipo="CORRECCION"
          title="Motivo de la corrección"
          ejemplo="el peso se digitó mal"
          message={`Indica por qué corriges la recepción ${corrigiendo.rec.guideNumber}. Quedará en el historial con tu nombre y la fecha.`}
          confirmLabel={guardandoCorreccion ? 'Guardando…' : 'Guardar corrección'}
          onCancel={() => setCorrigiendo({ ...corrigiendo, fase: 'form' })}
          onConfirm={(reason) => { if (!guardandoCorreccion) void guardarCorreccion(reason); }}
        />
      )}
      {verCorrecciones && (
        <div className="modal-overlay" onClick={() => setVerCorrecciones(null)}>
          <div className="modal" style={{ maxWidth: 620 }} role="dialog" aria-modal="true" aria-label="Correcciones" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Historial de correcciones · guía {verCorrecciones.rec.guideNumber}</h3>
              <button type="button" className="modal-close" onClick={() => setVerCorrecciones(null)} aria-label="Cerrar">✕</button>
            </div>
            <div className="modal-body">
              <ErrorBanner mensaje={verCorrecciones.error} />
              {verCorrecciones.lista === null ? (
                <div className="loading-state">Cargando…</div>
              ) : verCorrecciones.lista.length === 0 ? (
                <div className="empty-state">Esta recepción no tiene correcciones.</div>
              ) : (
                verCorrecciones.lista.map((c) => (
                  <div key={c.id} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', marginBottom: 10, fontSize: 13 }}>
                    <div style={{ fontWeight: 600, color: '#2d3748' }}>{c.createdByName} · {new Date(c.createdAt).toLocaleString('es-EC')}</div>
                    <div style={{ color: '#4a5568', marginTop: 4 }}>Motivo: {c.reason}</div>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#4a5568' }}>
                      {c.grossBefore !== undefined && c.grossAfter !== undefined && <li>Peso bruto: {formatKg(c.grossBefore)} → {formatKg(c.grossAfter)}</li>}
                      {c.tareBefore !== c.tareAfter && <li>Tara: {formatKg(c.tareBefore)} → {formatKg(c.tareAfter)}</li>}
                      {c.netBefore !== c.netAfter && <li>Peso neto: {formatKg(c.netBefore)} → {formatKg(c.netAfter)}</li>}
                      {c.humidityBefore !== c.humidityAfter && <li>Humedad: {c.humidityBefore}% → {c.humidityAfter}%</li>}
                      {c.impuritiesBefore !== c.impuritiesAfter && <li>Impurezas: {c.impuritiesBefore}% → {c.impuritiesAfter}%</li>}
                      {c.qualityAfter !== undefined && <li>Calidad: {c.qualityBefore ?? 'sin calidad'} → {c.qualityAfter}</li>}
                      {c.supplierAfter !== undefined && <li>Proveedor: {c.supplierBefore} → {c.supplierAfter}</li>}
                    </ul>
                  </div>
                ))
              )}
            </div>
            <div className="modal-actions"><button type="button" className="btn-secondary" onClick={() => setVerCorrecciones(null)}>Cerrar</button></div>
          </div>
        </div>
      )}
      {creando && <ReceptionFormModal onClose={() => setCreando(false)} onCreated={(codigoLote) => { setCreando(false); exito.mostrar(codigoLote ? `Recepción registrada · Lote ${codigoLote}` : 'Recepción registrada'); void load(); }} />}
    </div>
  );
}
