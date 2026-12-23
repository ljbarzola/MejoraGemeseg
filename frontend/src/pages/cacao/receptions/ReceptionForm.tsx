import { useState, useEffect, useRef } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { getSuppliers, getQualities, createReception, getNextLotCode, getUnitConfig, getCacaoPuntos } from '../../../services/cacao.service';
import DateInput from '../../../components/common/DateInput';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal, { type FaltaFormulario } from '../../../components/common/FormModal';
import SelectorCacao from '../SelectorCacao';
import { apiErrorMessage, formatNum, formatKg } from '../utils';
import { etiquetaTipoId } from '../identificacion';
import { usePerm } from '../../../contexts/PermissionsContext';
import '../../../components/common/select-flecha.css';
import { ABREVIATURA_UNIDAD as UNIT_ABBR, KG_POR_QUINTAL, KG_POR_LIBRA } from '../useCacaoUnidades';
import { Seccion, Rejilla, Campo, Calculado, Casilla, ResumenItem, Codigo, Ayuda } from '../ui';
import '../cacao-pagos.css';
import { PrecioConUnidad, useUnidadEscritura, aKg, desdeKg, precioEnAmbas } from '../precioUnidad';
import { AvisoGuiaRepetida, avisoDeGuiaRepetida, notaGuiaRepetida, useGuiaRepetida } from './guiaRepetida';
import { AvisoValorInusual } from './valorInusual';
import { avisoInusualDelServidor, avisoValorInusual, errorPesoTope } from '../limites';
import { useIrAlPrimerError } from '../irAlPrimerError';
import { aNumero, avisoHumedad, errorDiferencial, errorFecha, errorPeso, errorPorcentaje, errorPrecioKg, errorSumaDescuentos, errorTaraContraBruto } from './validacionRecepcion';

// Toneladas, quintales y kilos son universales; el peso del saco es de cada empresa (Cacao → Configuración).
const UNIT_FACTORS: Record<string, number> = { TON: 1000, QQ: KG_POR_QUINTAL, LB: KG_POR_LIBRA, KG: 1 };
const EJEMPLO_BRUTO: Record<string, string> = { TON: '1.5', QQ: '30', LB: '3000', SACO: '20', KG: '1500' };
const EJEMPLO_TARA: Record<string, string> = { TON: '0.05', QQ: '0.5', LB: '50', SACO: '1', KG: '50' };
const PERFILES_PESAJE = [{ value: 'BULTOS', label: 'Por bultos (por sacos)' }, { value: 'BASCULA', label: 'En báscula (carga entera)' }];
function round4(n: number) { return Math.round(n * 10000) / 10000; }
function getTodayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * La ruta vieja /cacao/receptions/new ya no es una pantalla: abre la ventana «Nueva recepción» encima de la lista
 * (2026-12-21, rediseño). Así siguen funcionando los enlaces guardados y los accesos del tablero.
 */
export default function NuevaRecepcionRuta() {
  return <Navigate to="/cacao/receptions?nueva=1" replace />;
}

/**
 * Ventana «Nueva recepción»: una entrega de cacao. Al guardarla se crea su lote y entra al inventario.
 * Secciones: Proveedor y guía · Transporte · Peso · Calidad · Precio (solo con permiso de pagos).
 */
export function ReceptionFormModal({ onClose, onCreated }: { onClose: () => void; onCreated: (codigoLote?: string) => void }) {
  // Quien opera la báscula no ve dinero (2026-12-18): sin el permiso «Cacao · Pagos y cobros» no hay precio ni diferencial.
  // El servidor toma el precio de la calidad si es de precio fijo; si es provisional la entrega queda sin precio y
  // quien lleva los pagos se lo pone después (Recepciones → «Poner precio»).
  const conDinero = usePerm().canWrite('CACAO_PAGOS');
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [qualities, setQualities] = useState<any[]>([]);
  const [unitConfigs, setUnitConfigs] = useState<any[]>([]);
  // Puntos de acopio activos: si la empresa tiene alguno, la recepción debe decir en cuál se recibió.
  const [puntos, setPuntos] = useState<any[]>([]);
  const [nextCode, setNextCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    date: getTodayLocal(),
    supplierId: '',
    // El ticket llegó sin proveedor identificado: queda «Sin proveedor» hasta asignarle el real.
    sinProveedor: false,
    puntoId: '',
    guideNumber: '',
    unitOfMeasure: 'KG',
    ticketNumber: '',
    weighingProfile: '',
    driverName: '',
    vehiclePlate: '',
    grossWeight: '',
    tare: '',
    humidity: '',
    impurities: '',
    // Calificación %: un solo porcentaje que descuenta peso al liquidar (opcional).
    calificacionPct: '',
    provisionalPrice: '',
    differential: '',
    qualityId: '',
    isFixedPrice: false,
    // Entrega en consignación: se le paga al proveedor después de venderla.
    consigned: false,
  });
  // Pesar por tandas: un mismo ticket pesado en varias pesadas (mismo producto). El bruto y la tara de la
  // recepción son la suma de todas; el servidor las suma otra vez y guarda el detalle de cada una.
  const [porTandas, setPorTandas] = useState(false);
  const [tandas, setTandas] = useState<{ gross: string; tare: string }[]>([]);
  const isDirty = useRef(false);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  const [precioSinConfigurar, setPrecioSinConfigurar] = useState(false);
  // El precio se escribe en $/qq o $/kg (form.provisionalPrice es lo escrito en esa unidad); se guarda en $/kg.
  const { unidad: unidadPrecio, setUnidad: setUnidadPrecio } = useUnidadEscritura();
  const precioKg = () => aKg(Number(form.provisionalPrice) || 0, unidadPrecio);
  // Texto del aviso «precio fuera de rango» mientras se espera la confirmación de la persona.
  const [avisoPrecio, setAvisoPrecio] = useState<string | null>(null);
  // Aviso de «esta guía ya se registró para este proveedor» (409 del servidor) mientras se espera la confirmación.
  const [avisoGuia, setAvisoGuia] = useState<string | null>(null);
  // Lo que la persona ya confirmó, para no volver a preguntarlo si el servidor pide otra confirmación después.
  const confirmado = useRef({ precio: false, guia: false });
  // Aviso «peso o precio fuera de lo habitual» (ámbar, dentro del formulario) y lo que la persona ya confirmó: peso y precio exactos.
  const [avisoInusual, setAvisoInusual] = useState<string | null>(null);
  const inusualConfirmado = useRef<string | null>(null);
  // Al intentar guardar con algo por corregir, la vista va al primer campo con error.
  useIrAlPrimerError();
  const guiaYaRegistrada = useGuiaRepetida(form.sinProveedor ? '' : form.supplierId, form.guideNumber);

  useEffect(() => {
    Promise.all([getSuppliers(), getQualities(), getNextLotCode(), getUnitConfig(), getCacaoPuntos()])
      .then(([s, q, lc, uc, p]) => {
        setSuppliers(s);
        setQualities(q);
        setNextCode(lc?.code ?? '');
        setUnitConfigs(uc);
        setPuntos(p);
        // Con un solo punto no hay nada que elegir: queda marcado.
        if (p.length === 1) setForm((prev) => ({ ...prev, puntoId: String(p[0].id) }));
      })
      .catch((err) => { console.error(err); setErrorCarga(apiErrorMessage(err, 'No se pudieron cargar los proveedores y las calidades. Cierra la ventana e inténtalo de nuevo.')); })
      .finally(() => setLoading(false));
  }, []);

  function setField(field: string, value: string) {
    isDirty.current = true;
    // Otro proveedor u otra guía: lo confirmado sobre la guía anterior ya no vale.
    if (field === 'guideNumber' || field === 'supplierId') { confirmado.current.guia = false; setAvisoGuia(null); }
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  const cerrar = () => { if (isDirty.current) setConfirmarSalir(true); else onClose(); };

  const selectedQuality = qualities.find((q) => q.id === Number(form.qualityId));
  const kgPorSaco: number | null = unitConfigs.find((c: any) => c.isDefault)?.kgPerUnit ?? null;
  const unitFactor = form.unitOfMeasure === 'SACO' ? (kgPorSaco ?? 1) : (UNIT_FACTORS[form.unitOfMeasure] || 1);
  // Con tandas, el bruto y la tara son la suma de las pesadas; sin ellas, lo escrito en los dos campos.
  const grossWeightNum = porTandas ? round4(tandas.reduce((s, t) => s + (parseFloat(t.gross) || 0), 0)) : parseFloat(form.grossWeight) || 0;
  const tareNum = porTandas ? round4(tandas.reduce((s, t) => s + (parseFloat(t.tare) || 0), 0)) : parseFloat(form.tare) || 0;
  const netWeightInUnit = round4(grossWeightNum - tareNum);
  const netWeightKg = round4(netWeightInUnit * unitFactor);
  const unitAbbr = UNIT_ABBR[form.unitOfMeasure] || 'kg';
  const isNotKg = form.unitOfMeasure !== 'KG';

  function activarTandas(activar: boolean) {
    isDirty.current = true;
    // La primera pesada arranca con lo que ya estaba escrito, para no perderlo.
    if (activar) setTandas([{ gross: form.grossWeight, tare: form.tare }]);
    setPorTandas(activar);
  }
  function cambiarTanda(i: number, campo: 'gross' | 'tare', valor: string) {
    isDirty.current = true;
    setTandas((prev) => prev.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));
  }

  // Cada número se valida antes de enviar y dice bajo su campo qué está mal y cuál es el límite (ronda 10).
  const precioEscrito = form.provisionalPrice;
  const precioPorKg = aNumero(precioEscrito) === null ? null : aKg(Number(precioEscrito), unidadPrecio);
  const errHumedad = errorPorcentaje(form.humidity, 'humedad');
  const errImpurezas = errorPorcentaje(form.impurities, 'impurezas');
  const errCalificacion = errorPorcentaje(form.calificacionPct, 'calificación');
  const errores = {
    fecha: errorFecha(form.date),
    bruto: porTandas ? '' : errorPeso(form.grossWeight, 'peso bruto') || errorPesoTope(grossWeightNum * unitFactor),
    tara: porTandas ? '' : errorPeso(form.tare, 'tara') || errorTaraContraBruto(form.grossWeight, form.tare),
    humedad: errHumedad || (!errImpurezas && !errCalificacion ? errorSumaDescuentos(form.humidity, form.impurities, form.calificacionPct) : ''),
    impurezas: errImpurezas,
    calificacion: errCalificacion,
    precio: conDinero ? errorPrecioKg(precioPorKg, precioEscrito) : '',
    diferencial: conDinero ? errorDiferencial(form.differential) : '',
  };
  // Pesadas por tandas: cada una con su bruto y su tara, y el mensaje dice cuál.
  const erroresTandas: string[] = [];
  if (porTandas) {
    const topeTandas = errorPesoTope(grossWeightNum * unitFactor);
    if (topeTandas) erroresTandas.push(topeTandas);
    tandas.forEach((t, i) => {
      const bruto = aNumero(t.gross);
      const eb = errorPeso(t.gross, 'peso bruto');
      const et = errorPeso(t.tare, 'tara') || errorTaraContraBruto(t.gross, t.tare);
      if (eb) erroresTandas.push(`Pesada ${i + 1}: ${eb.charAt(0).toLowerCase()}${eb.slice(1)}`);
      else if (bruto === null) erroresTandas.push(`Pesada ${i + 1}: escribe el peso bruto (o quítala)`);
      if (et) erroresTandas.push(`Pesada ${i + 1}: ${et.charAt(0).toLowerCase()}${et.slice(1)}`);
    });
  }

  // Lo que impide guardar: se lista junto al botón («Falta: Proveedor, Guía») y cada nombre lleva al campo.
  const faltan: FaltaFormulario[] = [];
  if (!form.sinProveedor && !form.supplierId) faltan.push({ id: 'rec-proveedor', etiqueta: 'Proveedor' });
  if (puntos.length > 0 && !form.puntoId) faltan.push({ id: 'rec-punto', etiqueta: 'Punto de acopio' });
  if (!form.guideNumber.trim()) faltan.push({ id: 'rec-guia', etiqueta: 'Guía de remisión' });
  if (!porTandas && !(grossWeightNum > 0) && !errores.bruto) faltan.push({ id: 'rec-bruto', etiqueta: 'Peso bruto' });
  if (!form.qualityId) faltan.push({ id: 'rec-calidad', etiqueta: 'Calidad' });
  if (porTandas && grossWeightNum > 0 && netWeightInUnit <= 0) faltan.push({ id: 'rec-tanda-0-tara', etiqueta: 'Tara mayor que el bruto', tipo: 'revisar' });
  if (errores.fecha) faltan.push({ id: 'rec-fecha', etiqueta: 'Fecha', tipo: 'revisar' });
  if (errores.bruto) faltan.push({ id: 'rec-bruto', etiqueta: 'Peso bruto', tipo: 'revisar' });
  if (errores.tara) faltan.push({ id: 'rec-tara', etiqueta: 'Tara', tipo: 'revisar' });
  if (erroresTandas.length > 0) faltan.push({ id: 'rec-tandas', etiqueta: 'Pesadas', tipo: 'revisar' });
  if (errores.humedad) faltan.push({ id: 'rec-humedad', etiqueta: 'Humedad', tipo: 'revisar' });
  if (errores.impurezas) faltan.push({ id: 'rec-impurezas', etiqueta: 'Impurezas', tipo: 'revisar' });
  if (errores.calificacion) faltan.push({ id: 'rec-calificacion', etiqueta: 'Calificación', tipo: 'revisar' });
  if (errores.precio) faltan.push({ id: 'rec-precio', etiqueta: 'Precio', tipo: 'revisar' });
  if (errores.diferencial) faltan.push({ id: 'rec-diferencial', etiqueta: 'Diferencial', tipo: 'revisar' });

  async function handleSubmit() {
    if (faltan.length > 0) return;
    // Cada pesada necesita su peso bruto, y su tara no puede ser tan grande que deje el neto en cero.
    if (porTandas) {
      for (let i = 0; i < tandas.length; i++) {
        const bruto = parseFloat(tandas[i].gross) || 0;
        const tara = parseFloat(tandas[i].tare) || 0;
        if (bruto <= 0) { setError(`La pesada ${i + 1} necesita su peso bruto (o quítala)`); return; }
        if (tara < 0 || tara >= bruto) { setError(`La tara de la pesada ${i + 1} debe ser menor que su peso bruto`); return; }
      }
    }
    const precio = precioKg();
    // Peso de más de 50.000 kg o precio de menos de $50/qq: no se bloquea, se pregunta «¿Seguro?» (una calidad de precio fijo trae el suyo).
    const precioEscritoKg = conDinero && !selectedQuality?.isFixedPrice ? precio : null;
    const claveInusual = `${netWeightKg}|${precioEscritoKg ?? ''}`;
    if (inusualConfirmado.current !== claveInusual) {
      const aviso = avisoValorInusual(netWeightKg, precioEscritoKg);
      if (aviso) { setAvisoInusual(aviso); return; }
    }
    // Calidad de precio fijo: sin precio escrito se usa el de la calidad; si tampoco tiene, no se registra
    // (el lote nacería a costo $0). El servidor valida lo mismo.
    if (conDinero && selectedQuality?.isFixedPrice && !(precio > 0) && !(Number(selectedQuality.fixedPrice) > 0)) {
      setPrecioSinConfigurar(true);
      setError(`Falta el precio: la calidad ${selectedQuality.name} es de precio fijo pero no tiene precio configurado. Escríbelo o configúralo en Cacao → Configuración → Calidades.`);
      return;
    }
    // Precio provisional fuera del precio normal (mín.–máx.) de la calidad: se avisa y se pide confirmar.
    if (conDinero && precio > 0 && selectedQuality && !selectedQuality.isFixedPrice) {
      const bajo = selectedQuality.minPrice != null && precio < selectedQuality.minPrice;
      const alto = selectedQuality.maxPrice != null && precio > selectedQuality.maxPrice;
      if (bajo || alto) {
        setAvisoPrecio(
          `El precio ${precioEnAmbas(precio, unidadPrecio)} queda ${bajo ? 'por debajo del mínimo' : 'por encima del máximo'} de la calidad ${selectedQuality.name} (${precioEnAmbas(Number(bajo ? selectedQuality.minPrice : selectedQuality.maxPrice), unidadPrecio)}). Puede ser un error de digitación. ¿Registrar la recepción con este precio?`,
        );
        return;
      }
    }
    await registrar({});
  }

  /** Guarda la recepción. `confirma` suma lo que la persona acaba de confirmar (precio fuera de rango, guía repetida). */
  async function registrar(confirma: { precio?: boolean; guia?: boolean }) {
    confirmado.current = { precio: confirmado.current.precio || !!confirma.precio, guia: confirmado.current.guia || !!confirma.guia };
    setSaving(true);
    setError('');
    setAvisoGuia(null);
    setAvisoInusual(null);
    try {
      const creada = await createReception({
        confirmPriceOutOfRange: confirmado.current.precio || undefined,
        confirmDuplicateGuide: confirmado.current.guia || undefined,
        confirmUnusual: inusualConfirmado.current === `${netWeightKg}|${conDinero && !selectedQuality?.isFixedPrice ? precioKg() : ''}` || undefined,
        consigned: form.consigned || undefined,
        date: form.date,
        ...(form.sinProveedor ? { sinProveedor: true } : { supplierId: Number(form.supplierId) }),
        calificacionPct: Number(form.calificacionPct) > 0 ? Number(form.calificacionPct) : undefined,
        puntoId: form.puntoId ? Number(form.puntoId) : undefined,
        guideNumber: form.guideNumber.trim(),
        unitOfMeasure: form.unitOfMeasure,
        ticketNumber: form.ticketNumber.trim() || undefined,
        weighingProfile: form.weighingProfile || undefined,
        driverName: form.driverName.trim() || undefined,
        vehiclePlate: form.vehiclePlate.trim() || undefined,
        // Con tandas se manda el detalle de cada pesada y el servidor suma; sin ellas, el bruto y la tara.
        ...(porTandas
          ? { weighings: tandas.map((t) => ({ grossWeight: parseFloat(t.gross) || 0, tare: parseFloat(t.tare) || 0 })) }
          : { grossWeight: grossWeightNum, tare: tareNum }),
        humidity: Number(form.humidity) || 0,
        impurities: Number(form.impurities) || 0,
        provisionalPrice: precioKg(),
        differential: Number(form.differential) || null,
        qualityId: Number(form.qualityId),
      });
      isDirty.current = false;
      onCreated(creada?.lot?.code);
    } catch (err: any) {
      // Misma guía del mismo proveedor: no se bloquea (puede ser otra pesada); se avisa dentro del formulario.
      const guia = avisoDeGuiaRepetida(err);
      if (guia) { setAvisoGuia(guia); return; }
      // El servidor también vigila los valores fuera de lo habitual (por si la pantalla no los vio).
      const inusual = avisoInusualDelServidor(err);
      if (inusual) { setAvisoInusual(inusual); return; }
      console.error(err);
      setError(apiErrorMessage(err, 'No se pudo registrar la recepción. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  const opcionesProveedor = suppliers.map((s) => ({ value: String(s.id), label: s.name, detalle: s.idNumber ? `${etiquetaTipoId(s.idType)} ${s.idNumber}` : 'Sin identificación' }));

  // El peso neto ya se ve en su campo «Peso neto» (no se repite aquí). Junto a los botones queda fijo lo que NO está en
  // un campo: con otra unidad de entrada, los kg con los que entra el lote al inventario.
  const resumen = netWeightInUnit > 0 && isNotKg ? (
    <ResumenItem etiqueta="Entra al inventario" valor={`${formatKg(netWeightKg)}`} fuerte />
  ) : undefined;

  return (
    <>
      <FormModal
        title="Nueva recepción"
        descripcion={nextCode ? undefined : 'Cada entrega de cacao que recibes. Al guardarla se crea su lote y entra al inventario.'}
        tamano="md"
        className="cc-modal"
        onClose={cerrar}
        onSubmit={handleSubmit}
        submitLabel="Registrar"
        saving={saving}
        error={error || errorCarga}
        faltan={loading ? [] : faltan}
        resumen={resumen}
      >
        {avisoInusual && (
          <AvisoValorInusual mensaje={avisoInusual} guardando={saving} onRevisar={() => setAvisoInusual(null)}
            onConfirmar={() => { inusualConfirmado.current = `${netWeightKg}|${conDinero && !selectedQuality?.isFixedPrice ? precioKg() : ''}`; setAvisoInusual(null); void handleSubmit(); }} />
        )}
        {avisoGuia && (
          <AvisoGuiaRepetida mensaje={avisoGuia} guardando={saving} onConfirmar={() => void registrar({ guia: true })} onRevisar={() => setAvisoGuia(null)} />
        )}
        {nextCode && (
          <p className="cc-ayuda" style={{ fontSize: '0.82rem' }}>
            Al guardar se crea el lote <Codigo>{nextCode}</Codigo> y entra al inventario.
          </p>
        )}
        {loading ? (
          <div className="loading-state">Cargando proveedores y calidades…</div>
        ) : (
          <>
            <Seccion titulo="Proveedor y guía">
              <Rejilla>
                <Campo etiqueta="Proveedor" htmlFor="rec-proveedor" obligatorio={!form.sinProveedor} ancho={8}>
                  {form.sinProveedor ? (
                    <input id="rec-proveedor" type="text" value="Sin proveedor todavía" disabled />
                  ) : (
                    <SelectorCacao
                      id="rec-proveedor"
                      value={form.supplierId}
                      options={opcionesProveedor}
                      onChange={(v) => setField('supplierId', String(v))}
                      placeholder="Busca por nombre o RUC / cédula"
                      sinOpciones="No hay proveedores: créalos en Proveedores"
                    />
                  )}
                </Campo>
                <Campo etiqueta="Fecha" obligatorio ancho={4} error={errores.fecha}>
                  <div id="rec-fecha"><DateInput value={form.date} onChange={(v) => setField('date', v)} /></div>
                </Campo>
                <Casilla
                  checked={form.sinProveedor}
                  onChange={(v) => { isDirty.current = true; confirmado.current.guia = false; setAvisoGuia(null); setForm((prev) => ({ ...prev, sinProveedor: v, supplierId: v ? '' : prev.supplierId })); }}
                  ayuda="Se le asigna el proveedor real en Recepciones antes de liquidar."
                >
                  El ticket llegó sin proveedor identificado
                </Casilla>
                <Campo etiqueta="Guía de remisión" htmlFor="rec-guia" obligatorio ancho={puntos.length > 0 ? 4 : 6} ayuda="El documento que trae el transportista o el proveedor." aviso={guiaYaRegistrada ? notaGuiaRepetida(guiaYaRegistrada) : false}>
                  <input id="rec-guia" type="text" autoComplete="off" placeholder="TR-2026-0045" value={form.guideNumber} onChange={(e) => setField('guideNumber', e.target.value)} />
                </Campo>
                <Campo etiqueta="Nro. de ticket" htmlFor="rec-ticket" ancho={puntos.length > 0 ? 4 : 6} ayuda="El papel que imprime la báscula. No se repite.">
                  <input id="rec-ticket" type="text" autoComplete="off" maxLength={40} placeholder="Opcional" value={form.ticketNumber} onChange={(e) => setField('ticketNumber', e.target.value)} />
                </Campo>
                {puntos.length > 0 && (
                  <Campo etiqueta="Punto de acopio" htmlFor="rec-punto" obligatorio ancho={4}>
                    <SelectorCacao id="rec-punto" value={form.puntoId} options={puntos.map((p) => ({ value: String(p.id), label: p.nombre }))} onChange={(v) => setField('puntoId', String(v))} placeholder="Elegir…" sinOpciones="No hay puntos de acopio" />
                  </Campo>
                )}
              </Rejilla>
            </Seccion>

            <Seccion titulo="Transporte" nota="Opcional">
              <Rejilla>
                <Campo etiqueta="Chofer" htmlFor="rec-chofer" ancho={5}>
                  <input id="rec-chofer" type="text" autoComplete="off" maxLength={80} placeholder="Quien transporta" value={form.driverName} onChange={(e) => setField('driverName', e.target.value)} />
                </Campo>
                <Campo etiqueta="Placa" htmlFor="rec-placa" ancho={3}>
                  <input id="rec-placa" type="text" autoComplete="off" maxLength={15} placeholder="Ej.: ABC-1234" value={form.vehiclePlate} onChange={(e) => setField('vehiclePlate', e.target.value.toUpperCase())} />
                </Campo>
                <Campo etiqueta={<>Perfil de pesaje<Ayuda texto="Cómo se pesó la entrega. Por bultos: la entrega se contó por sacos. En báscula: la carga se pesó entera en la báscula. Es un dato de referencia: no cambia los cálculos." /></>} htmlFor="rec-perfil" ancho={4}>
                  <SelectorCacao id="rec-perfil" value={form.weighingProfile} options={PERFILES_PESAJE} onChange={(v) => setField('weighingProfile', String(v))} placeholder="Sin especificar" vacio="Sin especificar" />
                </Campo>
              </Rejilla>
            </Seccion>

            <Seccion titulo="Peso">
              <Rejilla>
                <Campo etiqueta="Unidad de entrada" htmlFor="rec-unidad" obligatorio ancho={3}>
                  <SelectorCacao
                    id="rec-unidad"
                    value={form.unitOfMeasure}
                    options={[
                      { value: 'KG', label: 'Kilogramos' },
                      { value: 'QQ', label: 'Quintales' },
                      { value: 'LB', label: 'Libras' },
                      { value: 'TON', label: 'Toneladas' },
                      kgPorSaco ? { value: 'SACO', label: 'Sacos' } : { value: 'SACO', label: 'Sacos', deshabilitada: true, motivo: 'Sin peso del saco configurado' },
                    ]}
                    onChange={(v) => { if (v) setField('unitOfMeasure', String(v)); }}
                  />
                </Campo>
                {!porTandas && (
                  <>
                    <Campo etiqueta={`Peso bruto (${unitAbbr})`} htmlFor="rec-bruto" obligatorio ancho={3} error={errores.bruto}>
                      <input id="rec-bruto" className={errores.bruto ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.0001" min="0" placeholder={`Ej.: ${EJEMPLO_BRUTO[form.unitOfMeasure]}`} value={form.grossWeight} onChange={(e) => setField('grossWeight', e.target.value)} />
                    </Campo>
                    <Campo etiqueta={<>{`Tara (${unitAbbr})`}<Ayuda texto="Peso del envase o del vehículo, que se resta del peso bruto para sacar el neto." /></>} htmlFor="rec-tara" ancho={3} error={errores.tara}>
                      <input id="rec-tara" className={errores.tara ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.0001" min="0" placeholder={`Ej.: ${EJEMPLO_TARA[form.unitOfMeasure]}`} value={form.tare} onChange={(e) => setField('tare', e.target.value)} />
                    </Campo>
                  </>
                )}
                <Calculado
                  etiqueta={`Peso neto (${unitAbbr})`}
                  ancho={porTandas ? 4 : 3}
                  valor={netWeightInUnit > 0 ? formatNum(netWeightInUnit, 2, true) : '—'}
                />
                {isNotKg && (
                  <div className="cc-nota cc-c12">
                    <span>1 {unitAbbr} = <strong>{formatKg(unitFactor, 4)}</strong></span>
                  </div>
                )}
                <Casilla checked={porTandas} onChange={activarTandas} ayuda="Cada pesada con su bruto y su tara; el sistema suma todas. Es el mismo cacao, la misma calidad y un solo lote.">
                  Se pesó por tandas (varias pesadas del mismo ticket)
                </Casilla>
                {porTandas && (
                  <div className="cc-filas cc-c12" id="rec-tandas">
                    <div className="cc-fila cc-fila--cab" aria-hidden>
                      <span>Pesada</span><span>Bruto ({unitAbbr})</span><span>Tara ({unitAbbr})<Ayuda texto="Peso del envase o del vehículo, que se resta del peso bruto para sacar el neto." /></span><span style={{ textAlign: 'right' }}>Neto</span><span />
                    </div>
                    {tandas.map((t, i) => {
                      const neto = round4((parseFloat(t.gross) || 0) - (parseFloat(t.tare) || 0));
                      return (
                        <div key={i} className="cc-fila">
                          <span className="cc-fila-n">{i + 1}</span>
                          <input type="number" inputMode="decimal" step="0.0001" min="0" aria-label={`Peso bruto de la pesada ${i + 1}`} value={t.gross} onChange={(e) => cambiarTanda(i, 'gross', e.target.value)} />
                          <input id={`rec-tanda-${i}-tara`} type="number" inputMode="decimal" step="0.0001" min="0" aria-label={`Tara de la pesada ${i + 1}`} value={t.tare} onChange={(e) => cambiarTanda(i, 'tare', e.target.value)} />
                          <span className="cc-fila-neto">{neto > 0 ? `${formatNum(neto, 2, true)} ${unitAbbr}` : '—'}</span>
                          <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} disabled={tandas.length === 1} onClick={() => { isDirty.current = true; setTandas(tandas.filter((_, j) => j !== i)); }} title="Quitar pesada" aria-label={`Quitar la pesada ${i + 1}`}>
                            <Trash2 size={15} aria-hidden />
                          </button>
                        </div>
                      );
                    })}
                    {erroresTandas.map((m) => <span key={m} className="field-error">{m}</span>)}
                    <button type="button" className="btn-secondary cc-agregar" onClick={() => { isDirty.current = true; setTandas([...tandas, { gross: '', tare: '' }]); }}>
                      <Plus size={14} aria-hidden /> Agregar pesada
                    </button>
                  </div>
                )}
              </Rejilla>
            </Seccion>

            <Seccion titulo="Calidad">
              <Rejilla>
                <Campo etiqueta="Calidad del cacao" htmlFor="rec-calidad" obligatorio ancho={5}
                  ayuda={qualities.length === 0 ? <>Tu empresa aún no tiene calidades. <button type="button" className="enlace-tabla" onClick={() => navigate('/cacao/configuracion?tab=calidades')}>Crear calidades</button></> : undefined}>
                  <SelectorCacao id="rec-calidad" value={form.qualityId} placeholder="Elegir calidad…" sinOpciones="No hay calidades" options={qualities.map((q) => ({ value: String(q.id), label: q.name, detalle: conDinero ? (q.isFixedPrice ? 'Precio fijo' : 'Precio provisional') : undefined }))} onChange={(v) => {
                    const qId = String(v);
                    const q = qualities.find((x) => x.id === Number(qId));
                    isDirty.current = true;
                    setPrecioSinConfigurar(false);
                    setForm((prev) => ({
                      ...prev,
                      qualityId: qId,
                      isFixedPrice: !!q?.isFixedPrice,
                      provisionalPrice: q?.isFixedPrice && q.fixedPrice ? String(Math.round(desdeKg(Number(q.fixedPrice), unidadPrecio) * 10000) / 10000) : '',
                    }));
                  }} />
                </Campo>
                <Campo etiqueta="Humedad %" htmlFor="rec-humedad" ancho={2} error={errores.humedad} aviso={avisoHumedad(form.humidity)}>
                  <input id="rec-humedad" className={errores.humedad ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.01" min="0" max="100" placeholder="0" value={form.humidity} onChange={(e) => setField('humidity', e.target.value)} />
                </Campo>
                <Campo etiqueta={<>Impurezas %<Ayuda texto="Restos que no son cacao (hojas, palos, tierra). Se descuenta del peso el mismo porcentaje que midas." /></>} htmlFor="rec-impurezas" ancho={2} error={errores.impurezas}>
                  <input id="rec-impurezas" className={errores.impurezas ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.01" min="0" max="100" placeholder="0" value={form.impurities} onChange={(e) => setField('impurities', e.target.value)} />
                </Campo>
                <Campo etiqueta={<>Calificación %<Ayuda texto="Porcentaje del peso que no se paga por la calidad del grano." /></>} htmlFor="rec-calificacion" ancho={3} error={errores.calificacion}>
                  <input id="rec-calificacion" className={errores.calificacion ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.01" min="0" max="99.99" placeholder="0" value={form.calificacionPct} onChange={(e) => setField('calificacionPct', e.target.value)} title="Opcional: un solo porcentaje que descuenta peso al liquidar, además de la humedad y las impurezas" />
                </Campo>
                <p className="cc-ayuda cc-c12" style={{ margin: 0 }}>
                  La humedad se descuenta del peso al liquidar: con {formatNum(Number(form.humidity) || 8)} % se restan {formatNum(Number(form.humidity) || 8)} kg por cada 100 kg, porque es agua y no se paga como cacao. Si no mediste, déjala en 0.
                </p>
                {selectedQuality && (
                  <div className="cc-nota cc-c12">
                    {/* Es lo que se aplicará al liquidar: lo medido aquí (la liquidación usa la medición del ticket; el % de la calidad solo es respaldo cuando no hay medición, y una recepción nueva siempre la trae). */}
                    <span title="Es el descuento de peso que se aplicará al liquidar: sale de lo que mediste en este ticket">
                      Descuento al liquidar: humedad <strong>{formatNum(Number(form.humidity) || 0)}%</strong>
                    </span>
                    <span>impurezas <strong>{formatNum(Number(form.impurities) || 0)}%</strong></span>
                    {(Number(form.calificacionPct) || 0) > 0 && <span>calificación <strong>{formatNum(Number(form.calificacionPct))}%</strong></span>}
                    <span>total <strong>{formatNum((Number(form.humidity) || 0) + (Number(form.impurities) || 0) + (Number(form.calificacionPct) || 0))}%</strong></span>
                    {conDinero && selectedQuality.isFixedPrice && <span>Precio fijo <strong>{selectedQuality.fixedPrice ? precioEnAmbas(Number(selectedQuality.fixedPrice), unidadPrecio) : '—'}</strong></span>}
                    {conDinero && !selectedQuality.isFixedPrice && <span>Precio provisional<Ayuda texto="Precio con el que se compra hoy: el precio definitivo se acuerda después con el proveedor (fijación de precio)." />: se fija después</span>}
                  </div>
                )}
                <Casilla checked={form.consigned} onChange={(v) => { isDirty.current = true; setForm((prev) => ({ ...prev, consigned: v })); }} ayuda="Solo la marca en las listas; no cambia cómo se liquida.">
                  Entrega en consignación (se le paga al proveedor después de venderla)<Ayuda texto="Consignación: el proveedor deja el cacao y se le paga cuando tú lo vendas. Aquí solo queda marcada en las listas; no cambia cómo se liquida." />
                </Casilla>
              </Rejilla>
            </Seccion>

            {conDinero && (
              <Seccion titulo="Precio">
                <Rejilla>
                  <Campo
                    etiqueta={form.isFixedPrice ? 'Precio fijo (según la calidad)' : <>Precio provisional<Ayuda texto="Precio con el que se compra hoy: el precio definitivo se acuerda después con el proveedor (fijación de precio)." /></>}
                    htmlFor="rec-precio"
                    ancho={7}
                    error={precioSinConfigurar ? 'Esta calidad no tiene precio configurado: escríbelo aquí' : errores.precio || false}
                  >
                    <PrecioConUnidad id="rec-precio" valor={form.provisionalPrice} unidad={unidadPrecio} onUnidad={setUnidadPrecio}
                      onChange={(v) => { setField('provisionalPrice', v); setPrecioSinConfigurar(false); }}
                      disabled={form.isFixedPrice && !!selectedQuality?.fixedPrice} invalido={precioSinConfigurar || !!errores.precio} />
                  </Campo>
                  <Campo etiqueta={<>Diferencial pactado ($/T)<Ayuda texto="Diferencial: lo que se paga por encima (+) o por debajo (−) del precio de bolsa ICE de Nueva York, en dólares por tonelada. Es un dato informativo para la fijación de precio: no cambia lo que se paga." /></>} htmlFor="rec-diferencial" ancho={5} error={errores.diferencial} ayuda="Opcional. Solo informativo.">
                    <input id="rec-diferencial" className={errores.diferencial ? 'input-error' : undefined} type="number" inputMode="decimal" step="0.01" placeholder="Ej.: -200" value={form.differential} onChange={(e) => setField('differential', e.target.value)} />
                  </Campo>
                </Rejilla>
              </Seccion>
            )}
          </>
        )}
      </FormModal>

      {avisoPrecio && (
        <ConfirmDialog
          title="Precio fuera de rango"
          message={avisoPrecio}
          confirmLabel="Sí, registrar igual"
          cancelLabel="Corregir el precio"
          onConfirm={() => { setAvisoPrecio(null); void registrar({ precio: true }); }}
          onCancel={() => setAvisoPrecio(null)}
        />
      )}
      {confirmarSalir && (
        <ConfirmDialog
          title="¿Descartar la recepción?"
          message="Escribiste datos que todavía no se guardaron. Si cierras la ventana se pierden."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { setConfirmarSalir(false); isDirty.current = false; onClose(); }}
          onCancel={() => setConfirmarSalir(false)}
        />
      )}
    </>
  );
}
