import './contabilidad-ux.css';
import SelectPropio from '../../components/contabilidad/SelectPropio';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import CargoBancoModal from '../../components/contabilidad/CargoBancoModal';
import { CheckCheck, FileSpreadsheet, HandCoins, Trash2, Undo2, Upload, Ban, Landmark, StickyNote, Pencil } from 'lucide-react';
import FormModal from '../../components/common/FormModal';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ExportTableButton from '../../components/common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import ImportarExtractoModal from '../../components/contabilidad/ImportarExtractoModal';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import AsignarManualModal from '../../components/contabilidad/AsignarManualModal';
import { Contador, KpiFila, dinero } from '../../components/ventas/dashboard/DashboardBits';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { filtroDeValores } from '../../utils/columnFilters';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import {
  confirmarPropuestas, deshacerConciliacion, eliminarExtracto, getExtracto, getExtractos, guardarNotaMovimiento, marcarSinPareja,
  type ExtractoDetalle, type ExtractoResumen, type MovimientoExtracto, type PropuestaPareja,
} from '../../services/contabilidad.service';
import { mensajeDe, textoDia, plural } from '../../utils/facturacion';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const badge = (texto: string, color: string) => <span className="status-badge" style={{ background: `${color}1f`, color }}>{texto}</span>;

type EstadoMov = MovimientoExtracto['estado'];
const ESTADO_LABEL: Record<EstadoMov, string> = { PENDIENTE: 'Pendiente', CONCILIADO: 'Conciliado', SIN_PAREJA: 'Sin pareja' };
const ESTADO_COLOR: Record<EstadoMov, string> = { PENDIENTE: '#b7791f', CONCILIADO: '#2f855a', SIN_PAREJA: '#718096' };
const CONF_COLOR: Record<PropuestaPareja['confianza'], string> = { ALTA: '#2f855a', MEDIA: '#b7791f', BAJA: '#718096' };
const CONF_LABEL: Record<PropuestaPareja['confianza'], string> = { ALTA: 'Confianza alta', MEDIA: 'Confianza media', BAJA: 'Confianza baja' };

const COLUMNAS_EXPORTAR = [
  { key: 'fecha', label: 'Fecha' }, { key: 'descripcion', label: 'Descripción' }, { key: 'referencia', label: 'Referencia' },
  { key: 'monto', label: 'Monto' }, { key: 'estado', label: 'Estado' }, { key: 'pareja', label: 'Coincidencia' },
];
/** Neto con su signo: «−$2.50» si salió más de lo que entró. */
const COLUMNAS_TABLA: { key: string; label: string }[] = [
  { key: 'descripcion', label: 'Descripción' },
  { key: 'referencia', label: 'Referencia' },
  { key: 'monto', label: 'Monto' },
  { key: 'estado', label: 'Estado' },
  { key: 'pareja', label: 'Coincidencia' },
];
const COLUMNAS_POR_DEFECTO = ['descripcion', 'monto', 'estado', 'pareja'];
const ANCHO_COL: Record<string, number> = { descripcion: 200, referencia: 120, monto: 115, estado: 110, pareja: 280 };
const netoTxt = (n: number) => `${n < 0 ? '−' : ''}${dinero(Math.abs(n))}`;
// El número grande es lo que entró menos lo que salió («neto»); abajo se ven las dos partes.
const flujoTxt = (f: { entro: number; salio: number }) => `Neto: entró ${dinero(f.entro)} − salió ${dinero(f.salio)}`;
/** «Nota de Ana · 22/12/2026 10:30»: quién y cuándo la escribió. */
const autoriaNota = (m: MovimientoExtracto) => {
  const cuando = m.notaAt ? new Date(m.notaAt).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return [m.notaAutor ? `Nota de ${m.notaAutor}` : 'Nota', cuando].filter(Boolean).join(' · ');
};
const textoPareja = (m: MovimientoExtracto) =>
  m.parejas.length ? m.parejas.map((p) => p.etiqueta).join(' + ') : m.propuesta ? m.propuesta.etiqueta : m.estado === 'SIN_PAREJA' ? 'Marcado sin pareja' : '';

/**
 * Conciliación bancaria: se sube el estado de cuenta, el sistema propone con qué cobro (créditos) o pago (débitos) se
 * corresponde cada movimiento y la persona confirma, corrige a mano, marca los que no tienen pareja o deshace. Solo lee los
 * cobros y pagos de Contabilidad; conciliar no los modifica.
 */
export default function ConciliacionPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  // Filtro «Empresas»: viaja solo en la consulta (lista de estados de cuenta); cada estado de cuenta es de UNA empresa.
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();
  const [params, setParams] = useSearchParams();
  const extractoUrl = Number(params.get('extracto')) || null;

  const [extractos, setExtractos] = useState<ExtractoResumen[] | null>(null);
  const [detalle, setDetalle] = useState<ExtractoDetalle | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  const [subiendo, setSubiendo] = useState(false);
  const [manual, setManual] = useState<MovimientoExtracto | null>(null);
  const [sinParejaDe, setSinParejaDe] = useState<MovimientoExtracto | null>(null);
  const [gastoDe, setGastoDe] = useState<MovimientoExtracto | null>(null);
  const [notaSinPareja, setNotaSinPareja] = useState('');
  const [borrando, setBorrando] = useState(false);
  const [notaDe, setNotaDe] = useState<MovimientoExtracto | null>(null);
  const [textoNota, setTextoNota] = useState('');
  const [quitarNotaDe, setQuitarNotaDe] = useState<MovimientoExtracto | null>(null);
  const [errorNota, setErrorNota] = useState('');
  const [guardandoNota, setGuardandoNota] = useState(false);
  const [porConfirmar, setPorConfirmar] = useState<MovimientoExtracto[] | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargarLista = useCallback(() => getExtractos()
    .then((l) => { setExtractos(l); return l; })
    .catch((e) => { setExtractos([]); setError(mensajeDe(e, 'No se pudieron cargar los estados de cuenta. Inténtalo de nuevo.')); return [] as ExtractoResumen[]; }), []);
  useEffect(() => {
    cargarLista().then((l) => {
      // Sin estado elegido, o el elegido quedó fuera del filtro de empresas: se abre el primero que se ve.
      if (l.length && (!extractoUrl || !l.some((x) => x.id === extractoUrl))) setParams({ extracto: String(l[0].id) }, { replace: true });
      else if (!l.length && extractoUrl) setParams({}, { replace: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveEmpresas]);

  const cargarDetalle = useCallback(() => {
    if (!extractoUrl) { setDetalle(null); return Promise.resolve(); }
    setCargando(true);
    return getExtracto(extractoUrl)
      .then((d) => { setDetalle(d); setError(''); setElegidos(new Set()); })
      .catch((e) => { setDetalle(null); setError(mensajeDe(e, 'No se pudo cargar el estado de cuenta. Inténtalo de nuevo.')); })
      .finally(() => setCargando(false));
  }, [extractoUrl]);
  useEffect(() => { cargarDetalle(); }, [cargarDetalle]);

  const refrescar = () => Promise.all([cargarDetalle(), cargarLista()]);

  const movs = detalle?.movimientos ?? [];
  const columnPrefs = useColumnPreferences('contabilidad-conciliacion', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_TABLA.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-conciliacion', [...(puedeEscribir ? ['sel'] : []), 'fecha', ...visibles, ...(puedeEscribir ? ['acciones'] : [])]);
  const refTarjetas = useTablaTarjetas();
  const cf = useColumnFilters<MovimientoExtracto>(movs, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (m) => m.fecha.slice(0, 10) },
    { key: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', getValue: (m) => m.descripcion },
    { key: 'referencia', etiqueta: 'Referencia', tipo: 'texto', getValue: (m) => m.referencia },
    { key: 'monto', etiqueta: 'Monto', tipo: 'numero', getValue: (m) => m.monto, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['PENDIENTE', 'CONCILIADO', 'SIN_PAREJA'], etiquetasConocidas: ESTADO_LABEL, getValues: (m) => ({ valor: m.estado, etiqueta: ESTADO_LABEL[m.estado] }) },
    {
      key: 'pareja', etiqueta: 'Coincidencia', tipo: 'valores', vacio: 'Sin coincidencia',
      getValues: (m) => (m.parejas.length ? m.parejas[0].tipo : m.propuesta ? `Propuesta ${m.propuesta.confianza}` : null),
      etiquetasConocidas: { COBRO: 'Cobro', PAGO_GASTO: 'Pago a proveedor', PAGO_CUSTODIA: 'Pago de custodia', REPOSICION_CAJA: 'Reposición de caja', 'Propuesta ALTA': 'Propuesta · alta', 'Propuesta MEDIA': 'Propuesta · media', 'Propuesta BAJA': 'Propuesta · baja' },
    },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((m) => sinTildes(`${m.descripcion} ${m.referencia} ${textoPareja(m)} ${m.notaLibre ?? ""}`).includes(q));
  }, [cf.filas, busqueda]);

  // Las tarjetas «Pendiente» y «Sin pareja» dejan la lista con esos movimientos; tocar la misma otra vez la devuelve completa.
  const filtroEstado = cf.filtro('estado');
  const soloEstado = filtroEstado?.tipo === 'valores' && filtroEstado.incluir.length === 1 ? filtroEstado.incluir[0] : null;
  const verSolo = (estado: EstadoMov) => { setBusqueda(''); cf.fijar('estado', soloEstado === estado ? null : filtroDeValores([estado])); };

  const confirmables = filas.filter((m) => m.estado === 'PENDIENTE' && m.propuesta);
  const altas = confirmables.filter((m) => m.propuesta!.confianza === 'ALTA');
  const marcados = confirmables.filter((m) => elegidos.has(m.id));
  // Un solo botón: si la persona marcó filas se confirman esas; si no, las sugerencias de confianza alta.
  const sugeridos = marcados.length ? marcados : altas;
  const todosMarcados = confirmables.length > 0 && confirmables.every((m) => elegidos.has(m.id));
  const alternar = (id: number) => setElegidos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  /** Toda confirmación pasa por un diálogo propio: dice cuántos movimientos y qué monto se concilian. */
  const pedirConfirmar = (lista: MovimientoExtracto[]) => { if (lista.length) setPorConfirmar(lista); };

  async function confirmar(lista: MovimientoExtracto[]) {
    if (!detalle || !lista.length) return;
    setPorConfirmar(null);
    setOcupado(true);
    setError('');
    try {
      const r = await confirmarPropuestas(detalle.extracto.id, lista.map((m) => ({ movId: m.id, clave: m.propuesta!.clave })));
      showToast(`${r.confirmados} ${plural(r.confirmados, 'movimiento')} ${plural(r.confirmados, 'conciliado')}`, r.omitidos.length ? 'info' : 'success');
      if (r.omitidos.length) setError(`${r.omitidos.length} no se pudieron conciliar: ${r.omitidos.slice(0, 3).map((o) => o.motivo).join(' ')}`);
      await refrescar();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo conciliar. Inténtalo de nuevo.'));
    } finally {
      setOcupado(false);
    }
  }

  async function deshacer(m: MovimientoExtracto) {
    setOcupado(true);
    try {
      await deshacerConciliacion(m.id);
      showToast('Movimiento devuelto a pendiente', 'success');
      await refrescar();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo deshacer. Inténtalo de nuevo.'));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarSinPareja() {
    if (!sinParejaDe) return;
    const m = sinParejaDe;
    setSinParejaDe(null);
    try {
      await marcarSinPareja(m.id, notaSinPareja.trim() || undefined);
      showToast('Marcado sin pareja', 'success');
      await refrescar();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo marcar el movimiento. Inténtalo de nuevo.'));
    }
  }

  function abrirNota(m: MovimientoExtracto) {
    setTextoNota(m.notaLibre ?? '');
    setErrorNota('');
    setNotaDe(m);
  }

  async function guardarNota(m: MovimientoExtracto, texto: string) {
    setGuardandoNota(true);
    setErrorNota('');
    try {
      await guardarNotaMovimiento(m.id, texto);
      showToast(texto.trim() ? 'Nota guardada' : 'Nota quitada', 'success');
      setNotaDe(null);
      setQuitarNotaDe(null);
      await refrescar();
    } catch (e) {
      console.error(e);
      const msg = mensajeDe(e, 'No se pudo guardar la nota. Inténtalo de nuevo.');
      if (quitarNotaDe) { setQuitarNotaDe(null); setError(msg); } else setErrorNota(msg);
    } finally {
      setGuardandoNota(false);
    }
  }

  async function confirmarBorrar() {
    if (!detalle) return;
    const id = detalle.extracto.id;
    setBorrando(false);
    try {
      await eliminarExtracto(id);
      showToast('Estado de cuenta eliminado', 'success');
      const l = await cargarLista();
      setDetalle(null);
      setParams(l.length ? { extracto: String(l[0].id) } : {}, { replace: true });
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo eliminar el estado de cuenta. Inténtalo de nuevo.'));
    }
  }

  const accionesDe = (m: MovimientoExtracto): RowAction[] => {
    const a: RowAction[] = [];
    if (puedeEscribir) {
      a.push({ label: m.notaLibre ? 'Editar nota' : 'Agregar nota', icon: m.notaLibre ? <Pencil size={14} /> : <StickyNote size={14} />, onClick: () => abrirNota(m), hint: 'Un recordatorio para el equipo; se queda aunque se concilie o se deshaga' });
      if (m.notaLibre) a.push({ label: 'Quitar nota', icon: <Trash2 size={14} />, danger: true, onClick: () => setQuitarNotaDe(m) });
    }
    if (m.estado === 'PENDIENTE') {
      a.push({ label: 'Asignar a mano', icon: <HandCoins size={14} />, onClick: () => setManual(m), hint: m.propuesta ? 'Elegir otro cobro o pago distinto de la propuesta' : undefined });
      if (m.monto < 0 && puedeEscribir) a.push({ label: 'Registrar como gasto', icon: <Landmark size={14} />, onClick: () => setGastoDe(m), hint: 'Comisión u otro cargo del banco sin factura' });
      a.push({ label: 'Marcar sin pareja', icon: <Ban size={14} />, onClick: () => { setNotaSinPareja(''); setSinParejaDe(m); }, hint: 'No corresponde a ningún cobro ni pago registrado' });
    }
    return a;
  };

  const r = detalle?.resumen;
  const pct = r && r.movimientos ? Math.round(((r.conciliado.cantidad + r.sinPareja.cantidad) / r.movimientos) * 100) : 0;
  const ext = detalle?.extracto;
  const tituloExtracto = (e: ExtractoResumen) => `${variasMarcadas && e.emisorNombre ? `${e.emisorNombre} · ` : ''}${e.nombre || 'Estado de cuenta'} · ${e.banco ? `${e.banco} · ` : ''}${e.desde ? `${textoDia(e.desde)} al ${textoDia(e.hasta)}` : ''}`;

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Conciliación bancaria"
        description="Compara el estado de cuenta del banco con los cobros y pagos registrados. Confirma las coincidencias, asigna a mano las que no cuadran y marca las que no tienen pareja."
        actions={(
          <>
            <FiltroEmpresas />
            {puedeEscribir && (
              <button className="auth-btn" onClick={() => setSubiendo(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Upload size={16} /> Importar estado de cuenta
              </button>
            )}
          </>
        )}
      />
      <ErrorBanner mensaje={error} />

      {extractos === null ? (
        <div className="loading-state">Cargando...</div>
      ) : extractos.length === 0 ? (
        <div className="admin-section">
          <div className="empty-state" style={{ textAlign: 'center' }}>
            <FileSpreadsheet size={34} style={{ color: '#a0aec0', marginBottom: 8 }} />
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Todavía no has subido ningún estado de cuenta</div>
            <div style={{ fontSize: 13.5, color: '#718096', marginBottom: 12 }}>
              Importa el PDF, la foto, el Excel o el CSV del banco. Se propondrá con qué cobro o pago se corresponde cada movimiento.
            </div>
            {puedeEscribir && <button className="auth-btn" onClick={() => setSubiendo(true)}><Upload size={16} style={{ verticalAlign: -3 }} /> Importar estado de cuenta</button>}
          </div>
        </div>
      ) : (
        <>
          <div style={{ marginTop: 16, display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ flex: '0 1 560px', minWidth: 0, maxWidth: '100%' }}>
              <SelectPropio
                className="filter-select" style={{ width: '100%', minWidth: 'min(560px, 100%)' }}
                value={extractoUrl ?? ''} onChange={(e) => { setBusqueda(''); setParams({ extracto: e.target.value }, { replace: true }); }}
                aria-label="Estado de cuenta"
              >
                {extractos.map((e) => <option key={e.id} value={e.id}>{tituloExtracto(e)} ({e.pendientes} pendientes)</option>)}
              </SelectPropio>
            </div>
            {ext?.emisorNombre && <span className="status-badge" style={{ background: '#2b6cb01f', color: '#2b6cb0', flex: 'none' }} title="Solo se concilia con cobros y pagos de esta empresa">{ext.emisorNombre}</span>}
            {puedeEscribir && ext && (
              <div style={{ flex: 'none' }}><RowActionsMenu
                label="Más acciones de este estado de cuenta"
                actions={[{ label: 'Eliminar este estado de cuenta', icon: <Trash2 size={14} />, danger: true, onClick: () => setBorrando(true), hint: 'Borra sus movimientos y conciliaciones' }]}
              /></div>
            )}
          </div>

          {r && (
            <div style={{ marginTop: 16 }}>
              <KpiFila className="conc-kpis-6">
                <Contador titulo="Entradas conciliadas" valor={dinero(r.conciliado.entro)} color="#2f855a" detalle={`${r.conciliado.cantidad} de ${r.movimientos} movimientos conciliados${r.sinPareja.cantidad > 0 ? ` · ${r.sinPareja.cantidad} sin pareja` : ''} · ${pct}% resuelto`} />
                <Contador titulo="Salidas conciliadas" valor={dinero(r.conciliado.salio)} color="#6b46c1" detalle="Lo que salió del banco y ya tiene su pago o gasto" />
                <Contador titulo={`Pendiente · ${r.pendiente.cantidad}${r.conPropuesta ? ` (${r.conPropuesta} con propuesta)` : ''}`} valor={netoTxt(r.pendiente.neto)} color="#b7791f" detalle={flujoTxt(r.pendiente)} activo={soloEstado === 'PENDIENTE'} onClick={r.pendiente.cantidad ? () => verSolo('PENDIENTE') : undefined} />
                <Contador titulo={`Sin pareja · ${r.sinPareja.cantidad}`} valor={netoTxt(r.sinPareja.neto)} color="#718096" detalle={flujoTxt(r.sinPareja)} activo={soloEstado === 'SIN_PAREJA'} onClick={r.sinPareja.cantidad ? () => verSolo('SIN_PAREJA') : undefined} />
                <Contador titulo="Entró al banco" valor={dinero(r.creditos)} color="#2b6cb0" detalle="Créditos del estado de cuenta" />
                <Contador titulo="Salió del banco" valor={dinero(r.debitos)} color="#c53030" detalle="Débitos del estado de cuenta" />
              </KpiFila>
            </div>
          )}

          <div className="filter-bar" style={{ marginTop: 16 }}>
            <div className="filter-bar-fields">
              <input
                value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por descripción, referencia o coincidencia..."
                style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
              />
            </div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu columns={COLUMNAS_TABLA} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
                fixedLabel="Fecha" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
              <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
              <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
              <ExportTableButton
                titulo={`Conciliación ${detalle?.extracto.nombre ?? ''}`.trim()}
                columns={COLUMNAS_EXPORTAR} defaultKeys={COLUMNAS_EXPORTAR.map((c) => c.key)} rows={filas}
                getValue={(m, k) => (k === 'fecha' ? textoDia(m.fecha) : k === 'descripcion' ? m.descripcion : k === 'referencia' ? m.referencia : k === 'monto' ? m.monto : k === 'estado' ? ESTADO_LABEL[m.estado] : textoPareja(m))}
                disabled={movs.length === 0} disabledTitle="Este estado de cuenta no tiene movimientos"
              />
              {puedeEscribir && (
                <>
                  <button
                    className="auth-btn conc-confirmar-sugeridos" disabled={sugeridos.length === 0 || ocupado} onClick={() => pedirConfirmar(sugeridos)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    title={marcados.length ? 'Concilia solo las filas que marcaste' : 'Concilia las coincidencias de confianza alta (mismo monto, fecha cercana y referencia o nombre). Marca filas para elegir otras.'}
                  >
                    <CheckCheck size={16} /> {marcados.length ? 'Confirmar marcados' : 'Confirmar sugeridos'}{sugeridos.length ? ` (${sugeridos.length})` : ''}
                  </button>
                </>
              )}
            </div>
          </div>
          <ChipsFiltros cf={cf} />

          <div className="admin-section">
            {cargando && !detalle ? (
              <div className="loading-state">Cargando movimientos...</div>
            ) : movs.length === 0 ? (
              <div className="empty-state"><div>Este estado de cuenta no tiene movimientos.</div></div>
            ) : (
              <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
                <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                  <thead>
                    <tr>
                      {puedeEscribir && (
                        <th style={{ width: 36 }}>
                          <input type="checkbox" checked={todosMarcados} disabled={confirmables.length === 0} onChange={() => setElegidos(todosMarcados ? new Set() : new Set(confirmables.map((m) => m.id)))} aria-label="Marcar todas las coincidencias propuestas" />
                        </th>
                      )}
                      <th style={{ width: 105 }}>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                      {visibles.map((k) => (
                        <th key={k} style={{ width: ANCHO_COL[k], textAlign: k === 'monto' ? 'right' : undefined }}>
                          {COLUMNAS_TABLA.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                        </th>
                      ))}
                      {puedeEscribir && <th className="col-acciones col-acciones--ancha" style={{ width: 215 }}><span className="visually-hidden">Acciones</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filas.length === 0 && (
                      <FilaSinResultados columnas={visibles.length + 1 + (puedeEscribir ? 2 : 0)} mensaje="No hay movimientos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                    )}
                    {filas.map((m) => (
                      <tr key={m.id}>
                        {puedeEscribir && (
                          <td><input type="checkbox" checked={elegidos.has(m.id)} disabled={!(m.estado === 'PENDIENTE' && m.propuesta)} onChange={() => alternar(m.id)} aria-label={`Marcar el movimiento del ${textoDia(m.fecha)}`} /></td>
                        )}
                        <td style={{ whiteSpace: 'nowrap' }}>{textoDia(m.fecha)}</td>
                        {visibles.map((k) => {
                          switch (k) {
                            case 'descripcion': return (
                              <td key="descripcion">
                                <div className="conc-desc">
                                <span className="truncate" title={m.descripcion}>{m.descripcion || '—'}</span>
                                {m.notaLibre && (
                                  <>
                                    <button type="button" className="conc-nota-icono" title={`${m.notaLibre}\n— ${autoriaNota(m)}`} aria-label={`Nota del movimiento: ${m.notaLibre}`} onClick={() => (puedeEscribir ? abrirNota(m) : undefined)}>
                                      <StickyNote size={14} />
                                    </button>
                                  </>
                                )}
                                </div>
                                {m.notaLibre && <div className="conc-nota-texto"><strong>{autoriaNota(m)}:</strong> {m.notaLibre}</div>}
                              </td>
                            );
                            case 'referencia': return (
                              <td key="referencia"><span className="truncate" title={m.referencia} style={{ fontFamily: 'monospace' }}>{m.referencia || '—'}</span></td>
                            );
                            case 'monto': return (
                              <td key="monto" style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: m.monto > 0 ? '#2f855a' : '#c53030' }}>{m.monto > 0 ? '+' : '−'}{dinero(Math.abs(m.monto))}</td>
                            );
                            case 'estado': return (
                              <td key="estado">{badge(ESTADO_LABEL[m.estado], ESTADO_COLOR[m.estado])}</td>
                            );
                            case 'pareja': return (
                              <td key="pareja">
                              {m.estado === 'CONCILIADO' && m.parejas.map((p, i) => (
                                <div key={i}><span className="truncate" title={p.etiqueta}>{p.etiqueta}</span> <span style={{ color: '#718096', fontSize: 12 }}>· {dinero(p.monto)}</span></div>
                              ))}
                              {m.estado === 'PENDIENTE' && m.propuesta && (
                                <div title={m.propuesta.razones.join(', ')}>
                                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                    {badge(CONF_LABEL[m.propuesta.confianza], CONF_COLOR[m.propuesta.confianza])}
                                    <span style={{ fontSize: 12, color: '#718096' }}>{m.propuesta.tipoEtiqueta}</span>
                                  </div>
                                  <span className="truncate">{m.propuesta.etiqueta}</span>
                                  <div style={{ fontSize: 11.5, color: '#718096' }}>{textoDia(m.propuesta.fecha)} · {m.propuesta.razones.join(', ')}</div>
                                </div>
                              )}
                              {m.estado === 'PENDIENTE' && !m.propuesta && <span style={{ color: '#a0aec0', fontSize: 12.5 }}>Sin coincidencia automática</span>}
                              {m.estado === 'SIN_PAREJA' && <span style={{ color: '#718096', fontSize: 12.5 }}>{m.notaLibre ? 'Marcado sin pareja' : m.nota || 'Marcado sin pareja'}</span>}
                            </td>
                            );
                            default: return null;
                          }
                        })}
                        {puedeEscribir && (
                          <td className="col-acciones">
                            {m.estado === 'PENDIENTE' && m.propuesta && (
                              <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12 }} disabled={ocupado} onClick={() => pedirConfirmar([m])}>Confirmar</button>
                            )}
                            {m.estado === 'PENDIENTE' && !m.propuesta && (m.monto < 0 ? (
                              <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12, whiteSpace: 'nowrap' }} onClick={() => setGastoDe(m)} title="Comisión u otro cargo del banco que no tiene factura">Registrar como gasto</button>
                            ) : (
                              <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12 }} onClick={() => setManual(m)}>Asignar</button>
                            ))}
                            {m.estado !== 'PENDIENTE' && (
                              <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }} disabled={ocupado} onClick={() => deshacer(m)}>
                                <Undo2 size={13} /> Deshacer
                              </button>
                            )}
                            {accionesDe(m).length > 0 && <RowActionsMenu actions={accionesDe(m)} />}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {subiendo && (
        <ImportarExtractoModal
          onClose={() => setSubiendo(false)}
          onImportado={(id) => { setSubiendo(false); cargarLista(); setParams({ extracto: String(id) }, { replace: true }); }}
        />
      )}
      {gastoDe && (
        <CargoBancoModal mov={gastoDe} onClose={() => setGastoDe(null)}
          onHecho={() => { setGastoDe(null); showToast('Cargo del banco registrado y conciliado', 'success'); refrescar(); }} />
      )}
      {manual && <AsignarManualModal mov={manual} onClose={() => setManual(null)} onHecho={() => { setManual(null); showToast('Movimiento conciliado', 'success'); refrescar(); }} />}
      {notaDe && (
        <FormModal
          title={notaDe.notaLibre ? 'Editar nota del movimiento' : 'Nota del movimiento'}
          descripcion={`Movimiento del ${textoDia(notaDe.fecha)} por ${notaDe.monto > 0 ? '+' : '−'}${dinero(Math.abs(notaDe.monto))}. La nota se queda aunque se concilie o se deshaga; queda anotado quién y cuándo la escribió.`}
          tamano="sm"
          onClose={() => setNotaDe(null)}
          onSubmit={() => guardarNota(notaDe, textoNota)}
          submitLabel="Guardar nota"
          saving={guardandoNota}
          error={errorNota}
          avisarAlDescartar={textoNota.trim() !== (notaDe.notaLibre ?? '')}
        >
          <div className="form-group">
            <label htmlFor="conc-nota-texto">Nota</label>
            <textarea id="conc-nota-texto" className="form-textarea" rows={4} value={textoNota} maxLength={500} autoFocus onChange={(e) => setTextoNota(e.target.value)} placeholder="Ej: el cliente dijo que lo transfirió desde la cuenta de su socio; esperar el comprobante" />
            <small style={{ color: '#718096' }}>{textoNota.length}/500 · Si la dejas vacía, la nota se quita.</small>
          </div>
        </FormModal>
      )}
      {quitarNotaDe && (
        <ConfirmDialog
          title="Quitar la nota"
          message={<p style={{ margin: 0 }}>Se borrará la nota de este movimiento: «{quitarNotaDe.notaLibre}». Esto no cambia su estado.</p>}
          confirmLabel="Quitar nota"
          danger
          onConfirm={() => guardarNota(quitarNotaDe, '')}
          onCancel={() => setQuitarNotaDe(null)}
        />
      )}
      {sinParejaDe && (
        <ConfirmDialog
          title="Marcar sin pareja"
          message={
            <div>
              <p style={{ margin: '0 0 10px' }}>El movimiento del {textoDia(sinParejaDe.fecha)} por {dinero(Math.abs(sinParejaDe.monto))} quedará como «sin pareja»: no corresponde a ningún cobro ni pago registrado. Puedes deshacerlo después.</p>
              <label htmlFor="sp-nota" style={{ fontSize: 13 }}>Nota (opcional): queda como la nota del movimiento</label>
              <input id="sp-nota" value={notaSinPareja} onChange={(e) => setNotaSinPareja(e.target.value)} maxLength={300} placeholder="Ej: comisión bancaria" style={{ width: '100%', boxSizing: 'border-box' }} />
            </div>
          }
          confirmLabel="Marcar sin pareja"
          onConfirm={confirmarSinPareja}
          onCancel={() => setSinParejaDe(null)}
        />
      )}
      {porConfirmar && (
        <ConfirmDialog
          title="Confirmar coincidencias"
          message={
            <div>
              <p style={{ margin: '0 0 8px' }}>
                Se concilian <strong>{porConfirmar.length} {porConfirmar.length === 1 ? 'movimiento' : 'movimientos'}</strong>: entran <strong>{dinero(porConfirmar.filter((m) => m.monto > 0).reduce((t, m) => t + m.monto, 0))}</strong> y salen <strong>{dinero(porConfirmar.filter((m) => m.monto < 0).reduce((t, m) => t + Math.abs(m.monto), 0))}</strong> (neto <strong>{netoTxt(porConfirmar.reduce((t, m) => t + m.monto, 0))}</strong>), cada uno con el cobro o pago que se propone. No cambia ningún cobro ni pago; puedes deshacer cada conciliación después.
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, maxHeight: 150, overflow: 'auto' }}>
                {porConfirmar.slice(0, 8).map((m) => <li key={m.id}>{textoDia(m.fecha)} · {m.monto > 0 ? '+' : '−'}{dinero(Math.abs(m.monto))} → {m.propuesta?.etiqueta}</li>)}
                {porConfirmar.length > 8 && <li>y {porConfirmar.length - 8} más…</li>}
              </ul>
            </div>
          }
          confirmLabel={`Confirmar ${porConfirmar.length}`}
          onConfirm={() => confirmar(porConfirmar)}
          onCancel={() => setPorConfirmar(null)}
        />
      )}
      {borrando && ext && (
        <ConfirmDialog
          title="Eliminar estado de cuenta"
          message={
            <div>
              <p style={{ margin: '0 0 8px' }}>Vas a eliminar «{ext.nombre || 'Estado de cuenta'}» con sus <strong>{r?.movimientos ?? 0} {plural(r?.movimientos ?? 0, 'movimiento')}</strong>.</p>
              <p style={{ margin: '0 0 8px' }}>Se pierde:{' '}
                {r && r.conciliado.cantidad + r.sinPareja.cantidad > 0
                  ? <>las <strong>{r.conciliado.cantidad} {plural(r.conciliado.cantidad, 'conciliación')}</strong> y las <strong>{r.sinPareja.cantidad} {plural(r.sinPareja.cantidad, 'marca')} «sin pareja»</strong> que ya hiciste (los cobros y pagos quedan libres otra vez).</>
                  : 'el avance de esta conciliación (aún no confirmaste ninguna).'}
              </p>
              <p style={{ margin: 0 }}>Los cobros y pagos de Contabilidad no se tocan. Podrás volver a importar el archivo.</p>
            </div>
          }
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarBorrar}
          onCancel={() => setBorrando(false)}
        />
      )}
    </div>
  );
}
