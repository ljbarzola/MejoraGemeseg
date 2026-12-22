import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileText, Files } from 'lucide-react';
import ArchivoInput from './ArchivoInput';
import AyudaTermino from './AyudaTermino';
import CampoEmpresa from './CampoEmpresa';
import SelectPropio from './SelectPropio';
import { opcionesSustento } from './opcionesCatalogo';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import ClearFiltersButton from '../common/ClearFiltersButton';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import {
  analizarClavesLote, analizarXmlLote, confirmarLote, leerArchivoSriLote,
  type ArchivoSriLeido, type DecisionFilaLote, type EstadoFilaLote, type FilaLote, type FormaPagoGasto, type ResultadoFilaLote,
} from '../../services/contabilidad-gastos.service';
import { useCatalogosGastos } from '../../utils/gastos';
import { mensajeDe, plural, textoDia } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';
import './carga-lote.css';

type Paso = 'elegir' | 'analizando' | 'revisar' | 'guardando' | 'listo';
type Origen = 'sri' | 'xml';

interface Dec { incluir: boolean; categoria: string; sustento: string; centro: string; formaPago: FormaPagoGasto }

const COLUMNAS = [
  { key: 'comprobante', label: 'Comprobante' },
  { key: 'fecha', label: 'Fecha' },
  { key: 'tercero', label: 'Proveedor o cliente' },
  { key: 'total', label: 'Total' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'sustento', label: 'Sustento' },
  { key: 'centro', label: 'Centro de costo' },
  { key: 'pago', label: 'Pago' },
  { key: 'estado', label: 'Qué pasará' },
];
const POR_DEFECTO = ['comprobante', 'tercero', 'total', 'categoria', 'sustento', 'estado'];
const POR_PAGINA = 40;
const TAMANO_LOTE = 50;

const ETIQUETA_ESTADO: Record<EstadoFilaLote, string> = {
  NUEVO: 'Gasto nuevo', RETENCION: 'Retención recibida', NOTA_CREDITO: 'Nota de crédito', DUPLICADO: 'Ya registrado', ERROR: 'Con problema', IGNORADO: 'No se carga',
};
const COLOR_ESTADO: Record<EstadoFilaLote, string> = {
  NUEVO: '#2f855a', RETENCION: '#2b6cb0', NOTA_CREDITO: '#6b46c1', DUPLICADO: '#718096', ERROR: '#c53030', IGNORADO: '#a0aec0',
};
const ORDEN_ESTADO: EstadoFilaLote[] = ['NUEVO', 'RETENCION', 'NOTA_CREDITO', 'ERROR', 'DUPLICADO', 'IGNORADO'];
const cant = (n: number, singular: string, pl?: string) => `${n} ${n === 1 ? singular : pl ?? plural(n, singular)}`;
const guardable = (f: FilaLote) => f.estado === 'NUEVO' || f.estado === 'RETENCION' || f.estado === 'NOTA_CREDITO';

/**
 * Carga en lote de comprobantes recibidos (2026-12-22): el archivo «Comprobantes electrónicos recibidos» del SRI (se traen los XML uno a uno)
 * o varios XML sueltos. Primero se REVISA todo (nada se guarda), la persona corrige la categoría y el sustento y marca lo que quiere,
 * y solo al confirmar se guarda. Un comprobante con problema no detiene a los demás.
 */
export default function CargaLoteModal({ inicial, archivosIniciales, onClose, onTerminado }: {
  inicial?: Origen;
  archivosIniciales?: File[];
  onClose: () => void;
  onTerminado: (mensaje: string) => void;
}) {
  const cat = useCatalogosGastos();
  const [origen, setOrigen] = useState<Origen>(inicial ?? 'sri');
  const [emisorId, setEmisorId] = useState<number | null>(null);
  const [paso, setPaso] = useState<Paso>('elegir');
  const refTarjetas = useTablaTarjetas();
  const refTarjetasRes = useTablaTarjetas();
  const [error, setError] = useState('');
  const [xmls, setXmls] = useState<File[]>(archivosIniciales ?? []);
  const [leido, setLeido] = useState<ArchivoSriLeido | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [filas, setFilas] = useState<FilaLote[]>([]);
  const [dec, setDec] = useState<Record<string, Dec>>({});
  const [progreso, setProgreso] = useState({ hechos: 0, total: 0 });
  const [resultados, setResultados] = useState<ResultadoFilaLote[]>([]);
  const [pagina, setPagina] = useState(0);
  const [lotesConError, setLotesConError] = useState(0);
  const cancelar = useRef(false);
  const arriba = useRef<HTMLDivElement>(null);
  const columnPrefs = useColumnPreferences('contabilidad-carga-lote', POR_DEFECTO);

  useEffect(() => { if (error) arriba.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  // ───────── Paso 1: elegir ─────────
  async function leerSri(f: File | null) {
    setLeido(null);
    setError('');
    if (!f) return;
    setLeyendo(true);
    try { setLeido(await leerArchivoSriLote(f)); } catch (e) { console.error(e); setError(mensajeDe(e, 'No se pudo leer el archivo. Revisa que sea el de «Comprobantes electrónicos recibidos» del SRI.')); } finally { setLeyendo(false); }
  }

  function decisionInicial(f: FilaLote): Dec {
    const s = f.factura?.sugerencia;
    const completa = !!(s?.categoria && s?.sustento);
    return {
      incluir: f.estado === 'NUEVO' ? completa && !f.factura?.ajena && !(f.factura?.posiblesDuplicados.length) && !!f.factura?.emisorId : guardable(f),
      categoria: s?.categoria ?? '', sustento: s?.sustento ?? '', centro: s?.centroCosto ?? '', formaPago: f.factura?.formaPago ?? 'CONTADO',
    };
  }

  function recibir(nuevas: FilaLote[]) {
    setFilas((prev) => [...prev, ...nuevas]);
    setDec((prev) => {
      const sig = { ...prev };
      for (const f of nuevas) if (f.clave && !sig[f.clave]) sig[f.clave] = decisionInicial(f);
      return sig;
    });
  }

  async function revisar() {
    setError('');
    cancelar.current = false;
    setFilas([]);
    setDec({});
    setLotesConError(0);
    setPagina(0);
    setPaso('analizando');
    try {
      if (origen === 'sri') {
        const claves = (leido?.claves ?? []).filter((c) => ['01', '04', '07'].includes(c.tipo)).map((c) => c.clave);
        setProgreso({ hechos: 0, total: claves.length });
        for (let i = 0; i < claves.length && !cancelar.current; i += TAMANO_LOTE) {
          const trozo = claves.slice(i, i + TAMANO_LOTE);
          try {
            recibir(await analizarClavesLote(trozo, emisorId));
          } catch (e) {
            // Un lote que falla no tumba a los demás: sus claves quedan como «con problema» para reintentar.
            console.error(e);
            setLotesConError((n) => n + 1);
            recibir(trozo.map((clave) => ({
              clave, estado: 'ERROR' as const, tipo: clave.slice(8, 10), tipoNombre: '', mensaje: mensajeDe(e, 'No se pudo consultar este grupo. Vuelve a intentarlo.'), numero: '',
              fechaEmision: '', contraparteIdentificacion: '', contraparteNombre: '', total: 0, avisos: [],
            })));
          }
          setProgreso({ hechos: Math.min(i + TAMANO_LOTE, claves.length), total: claves.length });
        }
      } else {
        setProgreso({ hechos: 0, total: xmls.length });
        for (let i = 0; i < xmls.length && !cancelar.current; i += TAMANO_LOTE) {
          const trozo = xmls.slice(i, i + TAMANO_LOTE);
          try {
            recibir(await analizarXmlLote(trozo, emisorId));
          } catch (e) {
            console.error(e);
            setLotesConError((n) => n + 1);
            recibir(trozo.map((a) => ({
              clave: '', archivo: a.name, estado: 'ERROR' as const, tipo: '', tipoNombre: '', mensaje: mensajeDe(e, 'No se pudieron leer estos archivos.'), numero: '',
              fechaEmision: '', contraparteIdentificacion: '', contraparteNombre: '', total: 0, avisos: [],
            })));
          }
          setProgreso({ hechos: Math.min(i + TAMANO_LOTE, xmls.length), total: xmls.length });
        }
      }
      setPaso('revisar');
    } catch (e) {
      console.error(e);
      setError(mensajeDe(e, 'No se pudieron revisar los comprobantes. Inténtalo de nuevo.'));
      setPaso('elegir');
    }
  }

  // ───────── Paso 2: revisar ─────────
  const completa = (f: FilaLote, d: Dec | undefined) => !d || f.estado !== 'NUEVO' || !!(d.categoria && d.sustento && f.factura?.emisorId);
  const cambiar = (clave: string, parte: Partial<Dec>, f: FilaLote) => setDec((prev) => {
    const actual = prev[clave] ?? decisionInicial(f);
    const nuevo = { ...actual, ...parte };
    // Al completar categoría y sustento de una factura, se marca sola (salvo las que no son de tus empresas).
    if (f.estado === 'NUEVO' && ('categoria' in parte || 'sustento' in parte) && nuevo.categoria && nuevo.sustento && !actual.incluir && !f.factura?.ajena) nuevo.incluir = true;
    return { ...prev, [clave]: nuevo };
  });

  const [aplicarCat, setAplicarCat] = useState('');
  const [aplicarSus, setAplicarSus] = useState('');
  function aplicarATodas() {
    setDec((prev) => {
      const sig = { ...prev };
      for (const f of filas) {
        if (f.estado !== 'NUEVO' || !f.clave) continue;
        const d = { ...(sig[f.clave] ?? decisionInicial(f)) };
        if (aplicarCat && !d.categoria) d.categoria = aplicarCat;
        if (aplicarSus && !d.sustento) d.sustento = aplicarSus;
        if (d.categoria && d.sustento && !f.factura?.ajena && f.factura?.emisorId && !(f.factura?.posiblesDuplicados.length)) d.incluir = true;
        sig[f.clave] = d;
      }
      return sig;
    });
  }

  const cf = useColumnFilters<FilaLote>(filas, [
    { key: 'estado', etiqueta: 'Qué pasará', tipo: 'valores', orden: ORDEN_ESTADO, etiquetasConocidas: ETIQUETA_ESTADO, getValues: (f) => ({ valor: f.estado, etiqueta: ETIQUETA_ESTADO[f.estado] }) },
    { key: 'comprobante', etiqueta: 'Comprobante', tipo: 'texto', getValue: (f) => `${f.numero} ${f.tipoNombre} ${f.archivo ?? ''}` },
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaEmision || null },
    { key: 'tercero', etiqueta: 'Proveedor o cliente', tipo: 'valores', getValues: (f) => f.contraparteNombre || null, vacio: 'Sin nombre' },
    { key: 'total', etiqueta: 'Total', tipo: 'numero', getValue: (f) => f.total, formato: (n) => dinero(n) },
  ]);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const totalPaginas = Math.max(1, Math.ceil(cf.filas.length / POR_PAGINA));
  const paginaOk = Math.min(pagina, totalPaginas - 1);
  const enPantalla = cf.filas.slice(paginaOk * POR_PAGINA, (paginaOk + 1) * POR_PAGINA);

  const marcadas = useMemo(() => filas.filter((f) => f.clave && guardable(f) && dec[f.clave]?.incluir), [filas, dec]);
  const incompletas = marcadas.filter((f) => !completa(f, dec[f.clave]));
  const cuenta = (e: EstadoFilaLote) => filas.filter((f) => f.estado === e).length;
  const aGuardar = {
    gastos: marcadas.filter((f) => f.estado === 'NUEVO'),
    retenciones: marcadas.filter((f) => f.estado === 'RETENCION'),
    notas: marcadas.filter((f) => f.estado === 'NOTA_CREDITO'),
  };
  const totalGastos = aGuardar.gastos.reduce((s, f) => s + f.total, 0);

  const faltan: FaltaFormulario[] = (() => {
    if (paso === 'elegir') {
      const f: FaltaFormulario[] = [];
      if (origen === 'sri' && !leido) f.push({ id: 'lote-archivo', etiqueta: 'Archivo del SRI', tipo: leyendo ? 'revisar' : 'falta' });
      if (origen === 'xml' && !xmls.length) f.push({ id: 'lote-archivo', etiqueta: 'Archivos XML' });
      if (origen === 'sri' && leido && leido.cargables === 0) f.push({ id: 'lote-archivo', etiqueta: 'Comprobantes que se puedan cargar', tipo: 'revisar' });
      return f;
    }
    if (paso === 'revisar') {
      const f: FaltaFormulario[] = [];
      if (!marcadas.length) f.push({ id: 'lote-tabla', etiqueta: 'Marcar al menos un comprobante' });
      if (incompletas.length) f.push({ id: 'lote-tabla', etiqueta: `Categoría y sustento (${incompletas.length})` });
      return f;
    }
    return [];
  })();

  // ───────── Paso 3: guardar ─────────
  async function guardar() {
    setError('');
    setPaso('guardando');
    const decisiones: DecisionFilaLote[] = marcadas.map((f) => {
      const d = dec[f.clave]!;
      return { clave: f.clave, categoria: d.categoria, sustento: d.sustento, centroCosto: d.centro, emisorId: f.factura?.emisorId ?? emisorId, formaPago: d.formaPago };
    });
    setProgreso({ hechos: 0, total: decisiones.length });
    const todos: ResultadoFilaLote[] = [];
    for (let i = 0; i < decisiones.length; i += TAMANO_LOTE) {
      const trozo = decisiones.slice(i, i + TAMANO_LOTE);
      try {
        todos.push(...(await confirmarLote(trozo)));
      } catch (e) {
        console.error(e);
        const msg = mensajeDe(e, 'No se pudo guardar este grupo. Inténtalo de nuevo.');
        todos.push(...trozo.map((d) => ({ clave: d.clave, numero: '', estado: 'ERROR' as const, mensaje: msg })));
      }
      setProgreso({ hechos: Math.min(i + TAMANO_LOTE, decisiones.length), total: decisiones.length });
    }
    setResultados(todos);
    setPaso('listo');
  }

  const resumen = useMemo(() => {
    const c = (e: ResultadoFilaLote['estado']) => resultados.filter((r) => r.estado === e).length;
    return { guardados: c('GUARDADO'), asociadas: c('ASOCIADA'), pendientes: c('PENDIENTE'), duplicados: c('DUPLICADO'), errores: c('ERROR') };
  }, [resultados]);
  const porClave = useMemo(() => new Map(filas.map((f) => [f.clave, f])), [filas]);

  const enviar = () => {
    if (paso === 'elegir') { void revisar(); return; }
    if (paso === 'revisar') { void guardar(); return; }
    if (paso === 'listo') {
      const partes = [
        resumen.guardados && `${cant(resumen.guardados, 'gasto')} ${resumen.guardados === 1 ? 'registrado' : 'registrados'}`,
        resumen.asociadas && `${cant(resumen.asociadas, 'retención', 'retenciones')} ${resumen.asociadas === 1 ? 'asociada' : 'asociadas'}`,
        resumen.pendientes && `${resumen.pendientes} por revisar`,
      ].filter(Boolean);
      onTerminado(partes.length ? `Carga lista: ${partes.join(', ')}` : 'Carga terminada');
    }
  };

  const etiquetaBoton = paso === 'elegir' ? 'Revisar comprobantes'
    : paso === 'revisar' ? `Guardar ${cant(marcadas.length, 'comprobante')}`
      : paso === 'listo' ? 'Terminar' : 'Espera...';

  const mostrarColumna = (k: string) => visibles.includes(k);
  const clave = (f: FilaLote, i: number) => f.clave || `${f.archivo ?? 'x'}-${i}`;

  return (
    <FormModal avisarAlDescartar={paso === 'revisar'}
      title="Cargar comprobantes recibidos"
      descripcion={paso === 'elegir' ? 'Trae de una vez las facturas de tus proveedores y las retenciones de tus clientes. Primero las revisas; nada se guarda hasta que confirmes.'
        : paso === 'revisar' ? 'Revisa lo que se encontró, corrige la categoría y el sustento y deja marcado lo que quieres guardar.'
          : paso === 'listo' ? 'Así quedó la carga.' : 'Trabajando...'}
      onClose={() => { cancelar.current = true; if (paso === 'listo') enviar(); else onClose(); }}
      onSubmit={enviar}
      submitLabel={etiquetaBoton}
      saving={paso === 'analizando' || paso === 'guardando' || leyendo}
      error={error}
      ancho={1240}
      faltan={faltan}
    >
      <div ref={arriba} />
      {paso === 'elegir' && (
        <>
          <div className="lote-origen" role="tablist" aria-label="De dónde vienen los comprobantes">
            <button type="button" role="tab" aria-selected={origen === 'sri'} className={origen === 'sri' ? 'activa' : ''} onClick={() => setOrigen('sri')}>
              <FileText size={16} aria-hidden="true" /> Archivo del SRI (varios meses)
            </button>
            <button type="button" role="tab" aria-selected={origen === 'xml'} className={origen === 'xml' ? 'activa' : ''} onClick={() => setOrigen('xml')}>
              <Files size={16} aria-hidden="true" /> Varios archivos XML
            </button>
          </div>

          <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa"
            ayuda="Cada factura se pone a nombre de la empresa cuyo RUC es el del comprador; esta es la que se usa si no se puede saber." />

          <div className="form-group" id="lote-archivo">
            {origen === 'sri' ? (
              <>
                <label htmlFor="lote-sri">Archivo de texto del SRI * <AyudaTermino titulo="Archivo del SRI">En el portal del SRI en línea, entra a «Facturación electrónica → Comprobantes electrónicos recibidos», elige el mes (o el periodo) y descarga el reporte en formato texto (TXT). Trae una fila por cada comprobante con su clave de acceso: con ella se baja cada XML directamente del SRI.</AyudaTermino></label>
                <ArchivoInput id="lote-sri" accept=".txt,.csv,text/plain" onChange={(f) => void leerSri(f)} />
                <p className="gasto-ayuda">Sirve también para cargar los meses anteriores el día de la migración: puedes ir mes por mes.</p>
              </>
            ) : (
              <>
                <label htmlFor="lote-xml">Archivos XML * </label>
                <ArchivoInput id="lote-xml" accept=".xml,text/xml,application/xml" multiple etiqueta="Elegir archivos" cambiar="Elegir otros archivos"
                  onChange={() => undefined} onChangeVarios={(a) => setXmls(a)} />
                <p className="gasto-ayuda">Elige todos los XML que quieras a la vez (las veces que haga falta). Pueden ser facturas, retenciones o notas de crédito.</p>
              </>
            )}
          </div>

          {leyendo && <div className="loading-state">Leyendo el archivo...</div>}
          {origen === 'sri' && leido && (
            <div className="gasto-nota">
              <strong>El archivo trae {cant(leido.total, 'comprobante')}.</strong>
              <ul>
                {Object.entries(leido.porTipo).map(([t, n]) => <li key={t}>{n} {t === '01' ? (n === 1 ? 'factura' : 'facturas') : t === '07' ? (n === 1 ? 'retención' : 'retenciones') : t === '04' ? (n === 1 ? 'nota de crédito' : 'notas de crédito') : `de otro tipo (${t})`}{['01', '04', '07'].includes(t) ? '' : ': por ahora no se cargan'}</li>)}
                {leido.yaRegistradas > 0 && <li>{leido.yaRegistradas} ya estaban registrados: aparecerán marcados como «Ya registrado».</li>}
                {leido.repetidas > 0 && <li>{leido.repetidas} filas repetidas (se cuentan una sola vez).</li>}
              </ul>
              {leido.cantidadInvalidas > 0 && <p className="gasto-ayuda gasto-ayuda--error" style={{ margin: '6px 0 0' }}>{cant(leido.cantidadInvalidas, 'fila')} con una clave de acceso incorrecta (se omiten).</p>}
              {leido.cargables > 100 && <p className="gasto-ayuda" style={{ margin: '6px 0 0' }}>Son muchos comprobantes: la revisión puede tardar varios minutos. Puedes cancelarla y cargar mes por mes.</p>}
            </div>
          )}
          {origen === 'xml' && xmls.length > 0 && <div className="gasto-nota">{cant(xmls.length, 'archivo')} {xmls.length === 1 ? 'elegido' : 'elegidos'}.</div>}
        </>
      )}

      {(paso === 'analizando' || paso === 'guardando') && (
        <div className="lote-progreso" role="status">
          <p><strong>{paso === 'analizando' ? 'Consultando los comprobantes...' : 'Guardando...'}</strong> {progreso.hechos} de {progreso.total}</p>
          <div className="lote-barra" aria-hidden="true"><div style={{ width: `${progreso.total ? Math.round((progreso.hechos / progreso.total) * 100) : 0}%` }} /></div>
          {paso === 'analizando' && (
            <>
              <p className="gasto-ayuda">Se está pidiendo cada comprobante al SRI. No cierres esta ventana. Nada se guarda todavía.</p>
              <button type="button" className="btn-secondary" onClick={() => { cancelar.current = true; }}>Dejar de consultar y revisar lo que ya llegó</button>
            </>
          )}
        </div>
      )}

      {paso === 'revisar' && (
        <>
          <div className="lote-resumen">
            <div><span>Gastos nuevos</span><strong>{cuenta('NUEVO')}</strong></div>
            <div><span>Retenciones</span><strong>{cuenta('RETENCION')}</strong></div>
            <div><span>Notas de crédito</span><strong>{cuenta('NOTA_CREDITO')}</strong></div>
            <div><span>Ya registrados</span><strong>{cuenta('DUPLICADO')}</strong></div>
            <div><span>Con problema</span><strong style={{ color: cuenta('ERROR') ? '#c53030' : undefined }}>{cuenta('ERROR')}</strong></div>
            <div className="lote-resumen-guardar"><span>Se guardará</span><strong>{cant(aGuardar.gastos.length, 'gasto')} · {dinero(totalGastos)}</strong>
              <small>{aGuardar.retenciones.length} retenciones · {aGuardar.notas.length} notas de crédito</small></div>
          </div>
          {lotesConError > 0 && <div className="gasto-nota gasto-nota--aviso">No se pudo consultar {cant(lotesConError, 'grupo')} de comprobantes. Aparecen «Con problema»: cierra y vuelve a cargar el archivo; los ya registrados se saltan solos.</div>}

          {cuenta('NUEVO') > 0 && cat && (
            <div className="lote-aplicar">
              <strong>Completar de una vez</strong>
              <span>A los gastos nuevos que aún no tienen:</span>
              <SelectPropio value={aplicarCat} onChange={(e) => setAplicarCat(e.target.value)} aria-label="Categoría para los que no tienen">
                <option value="">Categoría...</option>
                {Object.entries(cat.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </SelectPropio>
              <SelectPropio value={aplicarSus} onChange={(e) => setAplicarSus(e.target.value)} aria-label="Sustento para los que no tienen">
                <option value="">Sustento...</option>
                {opcionesSustento(cat.sustentos)}
              </SelectPropio>
              <button type="button" className="btn-secondary" onClick={aplicarATodas} disabled={!aplicarCat && !aplicarSus}>Aplicar</button>
            </div>
          )}

          <div className="filter-bar lote-filtros">
            <div className="filter-bar-actions" style={{ marginLeft: 'auto' }}>
              <ColumnPickerMenu columns={COLUMNAS} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
                fixedLabel="Marcar" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
              <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
            </div>
          </div>
          <ChipsFiltros cf={cf} />

          <div id="lote-tabla" className="tasks-table-wrapper tabla-tarjetas lote-tabla" ref={refTarjetas}>
            <table className="tasks-table tabla-compacta">
              <thead>
                <tr>
                  <th style={{ width: 38 }}>
                    <input type="checkbox" aria-label="Marcar o desmarcar los de esta página"
                      checked={enPantalla.filter(guardable).length > 0 && enPantalla.filter(guardable).every((f) => dec[f.clave]?.incluir)}
                      onChange={(e) => setDec((prev) => {
                        const sig = { ...prev };
                        for (const f of enPantalla) if (guardable(f) && f.clave) sig[f.clave] = { ...(sig[f.clave] ?? decisionInicial(f)), incluir: e.target.checked };
                        return sig;
                      })} />
                  </th>
                  {mostrarColumna('comprobante') && <th style={{ width: 178 }}>Comprobante <ColumnFilter cf={cf} col="comprobante" orden={cf.ordenDe('comprobante')} /></th>}
                  {mostrarColumna('fecha') && <th style={{ width: 100 }}>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>}
                  {mostrarColumna('tercero') && <th style={{ width: 175 }}>Proveedor o cliente <ColumnFilter cf={cf} col="tercero" orden={cf.ordenDe('tercero')} /></th>}
                  {mostrarColumna('total') && <th style={{ width: 92, textAlign: 'right' }}>Total <ColumnFilter cf={cf} col="total" orden={cf.ordenDe('total')} /></th>}
                  {mostrarColumna('categoria') && <th style={{ width: 170 }}>Categoría</th>}
                  {mostrarColumna('sustento') && <th style={{ width: 170 }}>Sustento <AyudaTermino titulo="Sustento tributario">Le dice al SRI para qué sirve el comprobante. «01» deja descontar el IVA y «02» es para gastos sin crédito de IVA. No se elige solo: lo eliges tú o viene del historial del proveedor.</AyudaTermino></th>}
                  {mostrarColumna('centro') && <th style={{ width: 130 }}>Centro de costo</th>}
                  {mostrarColumna('pago') && <th style={{ width: 110 }}>Pago</th>}
                  {mostrarColumna('estado') && <th>Qué pasará <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>}
                </tr>
              </thead>
              <tbody>
                {enPantalla.length === 0 && <FilaSinResultados columnas={visibles.length + 1} mensaje="No hay comprobantes que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
                {enPantalla.map((f, i) => {
                  const d = f.clave ? dec[f.clave] : undefined;
                  const editable = f.estado === 'NUEVO' && !!d;
                  const falta = !!d?.incluir && !completa(f, d);
                  return (
                    <tr key={clave(f, i)} className={d?.incluir ? 'lote-fila--marcada' : undefined}>
                      <td>
                        <input type="checkbox" disabled={!guardable(f) || !d} checked={!!d?.incluir} aria-label={`Guardar ${f.numero || f.archivo || 'comprobante'}`}
                          onChange={(e) => cambiar(f.clave, { incluir: e.target.checked }, f)} />
                      </td>
                      {mostrarColumna('comprobante') && (
                        <td>
                          <div style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{f.numero || '—'}</div>
                          <div className="lote-sub">{f.tipoNombre || 'Comprobante'}{f.archivo ? ` · ${f.archivo}` : ''}</div>
                        </td>
                      )}
                      {mostrarColumna('fecha') && <td>{f.fechaEmision ? textoDia(f.fechaEmision) : '—'}</td>}
                      {mostrarColumna('tercero') && (
                        <td>
                          <div className="truncate" title={f.contraparteNombre}>{f.contraparteNombre || '—'}</div>
                          <div className="lote-sub" style={{ fontFamily: 'monospace' }}>{f.contraparteIdentificacion}</div>
                        </td>
                      )}
                      {mostrarColumna('total') && <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{f.total ? dinero(f.total) : '—'}</td>}
                      {mostrarColumna('categoria') && (
                        <td>
                          {editable && cat ? (
                            <SelectPropio className={falta && !d?.categoria ? 'gasto-campo-error' : undefined} value={d?.categoria ?? ''} aria-label="Categoría" onChange={(e) => cambiar(f.clave, { categoria: e.target.value }, f)}>
                              <option value="">Elegir...</option>
                              {Object.entries(cat.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </SelectPropio>
                          ) : '—'}
                        </td>
                      )}
                      {mostrarColumna('sustento') && (
                        <td>
                          {editable && cat ? (
                            <SelectPropio className={falta && !d?.sustento ? 'gasto-campo-error' : undefined} title={d?.sustento && cat ? `${d.sustento} · ${cat.sustentos[d.sustento] ?? ''}` : undefined} value={d?.sustento ?? ''} aria-label="Sustento" onChange={(e) => cambiar(f.clave, { sustento: e.target.value }, f)}>
                              <option value="">Elegir...</option>
                              {opcionesSustento(cat.sustentos)}
                            </SelectPropio>
                          ) : '—'}
                        </td>
                      )}
                      {mostrarColumna('centro') && (
                        <td>{editable ? <input value={d?.centro ?? ''} maxLength={80} aria-label="Centro de costo" onChange={(e) => cambiar(f.clave, { centro: e.target.value }, f)} /> : '—'}</td>
                      )}
                      {mostrarColumna('pago') && (
                        <td>
                          {editable ? (
                            <SelectPropio value={d?.formaPago ?? 'CONTADO'} aria-label="Forma de pago" onChange={(e) => cambiar(f.clave, { formaPago: e.target.value as FormaPagoGasto }, f)}>
                              <option value="CONTADO">Contado</option>
                              <option value="CREDITO">A crédito</option>
                            </SelectPropio>
                          ) : '—'}
                        </td>
                      )}
                      {mostrarColumna('estado') && (
                        <td>
                          <span className="gasto-pastilla" style={{ background: COLOR_ESTADO[f.estado] }}>{ETIQUETA_ESTADO[f.estado]}</span>
                          {f.mensaje && <div className="lote-sub lote-sub--texto">{f.mensaje}</div>}
                          {f.factura && !f.factura.proveedorExistente && <div className="lote-sub lote-sub--texto">Proveedor nuevo: se creará con su RUC.</div>}
                          {f.factura?.sugerencia.motivo && <div className="lote-sub lote-sub--texto lote-sugerencia">{f.factura.sugerencia.motivo}</div>}
                          {f.factura?.ajena && <div className="lote-sub lote-sub--aviso">No está a nombre de ninguna de tus empresas: llega sin marcar.</div>}
                          {f.factura?.posiblesDuplicados.map((p) => (
                            <div key={p.id} className="lote-sub lote-sub--aviso">Se parece al gasto {p.numero} del {textoDia(p.fechaEmision)} ({dinero(p.total)}): llega sin marcar, revísalo.</div>
                          ))}
                          {f.retencion && <div className="lote-sub lote-sub--texto">Retuvo {dinero(f.retencion.totalRenta)} de renta y {dinero(f.retencion.totalIva)} de IVA.</div>}
                          {f.notaCredito && <div className="lote-sub lote-sub--texto">Corrige la factura {f.notaCredito.numeroFacturaModificada}{f.notaCredito.motivo ? ` · ${f.notaCredito.motivo}` : ''}.</div>}
                          {f.avisos.map((a) => <div key={a} className="lote-sub lote-sub--aviso">{a}</div>)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {cf.filas.length > POR_PAGINA && (
            <div className="lote-paginas">
              <button type="button" className="btn-secondary" disabled={paginaOk === 0} onClick={() => setPagina(paginaOk - 1)}>Anterior</button>
              <span>Página {paginaOk + 1} de {totalPaginas} · {cf.filas.length} comprobantes</span>
              <button type="button" className="btn-secondary" disabled={paginaOk >= totalPaginas - 1} onClick={() => setPagina(paginaOk + 1)}>Siguiente</button>
            </div>
          )}
        </>
      )}

      {paso === 'listo' && (
        <>
          <div className="lote-resumen">
            <div><span>Gastos registrados</span><strong>{resumen.guardados}</strong></div>
            <div><span>Retenciones asociadas</span><strong>{resumen.asociadas}</strong></div>
            <div><span>Por revisar</span><strong>{resumen.pendientes}</strong></div>
            <div><span>Ya estaban</span><strong>{resumen.duplicados}</strong></div>
            <div><span>Con problema</span><strong style={{ color: resumen.errores ? '#c53030' : undefined }}>{resumen.errores}</strong></div>
          </div>
          {resumen.errores === 0 && <div className="gasto-nota"><CheckCircle2 size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> Todo lo marcado se procesó sin problemas.</div>}
          {resumen.pendientes > 0 && <p className="gasto-ayuda">Las retenciones sin factura y las notas de crédito quedan en Gastos → «Por revisar».</p>}
          {resultados.some((r) => r.estado === 'ERROR' || r.estado === 'DUPLICADO' || r.estado === 'PENDIENTE') && (
            <div className="tasks-table-wrapper tabla-tarjetas lote-tabla" ref={refTarjetasRes}>
              <table className="tasks-table tabla-compacta">
                <thead><tr><th style={{ width: 190 }}>Comprobante</th><th style={{ width: 240 }}>Proveedor o cliente</th><th style={{ width: 120 }}>Resultado</th><th>Detalle</th></tr></thead>
                <tbody>
                  {resultados.filter((r) => r.estado !== 'GUARDADO' && r.estado !== 'ASOCIADA').map((r) => {
                    const f = porClave.get(r.clave);
                    return (
                      <tr key={r.clave}>
                        <td style={{ fontFamily: 'monospace' }}>{r.numero || f?.numero || '—'}</td>
                        <td><span className="truncate">{f?.contraparteNombre ?? '—'}</span></td>
                        <td><span className="gasto-pastilla" style={{ background: r.estado === 'ERROR' ? '#c53030' : r.estado === 'PENDIENTE' ? '#b7791f' : '#718096' }}>{r.estado === 'ERROR' ? 'Con problema' : r.estado === 'PENDIENTE' ? 'Por revisar' : 'Ya estaba'}</span></td>
                        <td>{r.mensaje}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </FormModal>
  );
}
