import './contabilidad-ux.css';
import SelectPropio from '../../components/contabilidad/SelectPropio';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import PageHeader from '../../components/common/PageHeader';
import FormModal, { type FaltaFormulario } from '../../components/common/FormModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import DateInput from '../../components/common/DateInput';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ExportTableButton from '../../components/common/ExportTableButton';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { usePermissions } from '../../hooks/usePermissions';
import {
  actualizarTarifa, crearTarifa, eliminarTarifa, getTarifas,
  type TarifaHistorial, type TarifasRespuesta,
} from '../../services/contabilidad.service';
import { mensajeDe, sumarDias, textoDia } from '../../utils/facturacion';
import './tarifas.css';

const TIPOS = ['HACIENDA', 'PUERTO', 'VIP'] as const;
const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
const SIN_FILAS: TarifaHistorial[] = [];
const MAX_TARIFA = 100000; // el servidor rechaza más que esto

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Columnas elegibles del historial («Tipo» va siempre primera). */
const COLUMNAS: { key: string; label: string }[] = [
  { key: 'valor', label: 'Por persona' },
  { key: 'viaje', label: 'Por viaje' },
  { key: 'desde', label: 'Rige desde' },
  { key: 'hasta', label: 'Hasta' },
  { key: 'estado', label: 'Estado' },
];
const COLUMNAS_POR_DEFECTO = COLUMNAS.map((c) => c.key);
const ANCHO: Record<string, number> = { valor: 130, viaje: 130, desde: 130, hasta: 130, estado: 130 };
const NUMERICAS = new Set(['valor', 'viaje']);

const ESTADO_ESTILO: Record<string, { color: string; texto: string }> = {
  vigente: { color: '#2f855a', texto: 'Vigente' },
  proxima: { color: '#2b6cb0', texto: 'Próxima' },
  anterior: { color: '#718096', texto: 'Anterior' },
};

/** Valor escrito → número, o null si no es un número válido. Acepta coma o punto decimal. */
function leerValor(texto: string): number | null {
  const limpio = texto.trim().replace(/\s/g, '').replace(',', '.');
  if (!limpio || !/^\d+(\.\d{1,2})?$/.test(limpio)) return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** `embebida`: dentro de Configuración (que ya pone el título y las pestañas), solo con su botón y su explicación. */
export default function TarifasPage({ embebida = false }: { embebida?: boolean } = {}) {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const [data, setData] = useState<TarifasRespuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');

  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<string>('HACIENDA');
  const [valor, setValor] = useState('');
  const [desde, setDesde] = useState('');
  const [desdeInvalido, setDesdeInvalido] = useState(false);
  const [intentado, setIntentado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState('');
  const [aBorrar, setABorrar] = useState<TarifaHistorial | null>(null);
  // Toda tarifa se puede corregir (valor y día de inicio): lo ya pagado no cambia, lo pendiente se recalcula.
  const [editando, setEditando] = useState<TarifaHistorial | null>(null);

  const cargar = useCallback(() => {
    setCargando(true);
    getTarifas()
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las tarifas. Inténtalo de nuevo.')))
      .finally(() => setCargando(false));
  }, []);
  useEffect(cargar, [cargar]);

  function prepararFormulario(t: TarifaHistorial | null, tipoInicial: string, desdeInicial: string) {
    setEditando(t);
    setTipo(tipoInicial);
    setValor(t ? String(t.valorPorPersona) : '');
    setDesde(desdeInicial);
    setDesdeInvalido(false);
    setIntentado(false);
    setErrorForm('');
    setAbierto(true);
  }

  // «Definir tarifa» desde Pagos llega con el tipo y el día del viaje que la necesita: se abre el formulario ya lleno.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!data || params.get('nueva') !== '1') return;
    const t = params.get('tipo') ?? '';
    const d = params.get('desde') ?? '';
    setParams({}, { replace: true });
    if (!puedeEscribir) return;
    prepararFormulario(null, (TIPOS as readonly string[]).includes(t) ? t : 'HACIENDA', /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : data.hoy);
  }, [data, params, setParams, puedeEscribir]);

  const historial = data?.historial ?? SIN_FILAS;
  const hoy = data?.hoy ?? '';
  const personas = data?.personasPorViaje ?? 3;

  // Para cada tarifa: hasta qué día rigió (el día antes de la siguiente del mismo tipo) y su estado.
  const extra = useMemo(() => {
    const m = new Map<number, { hasta: string | null; estado: string }>();
    for (const t of historial) {
      const siguiente = historial
        .filter((x) => x.tipo === t.tipo && x.vigenteDesde > t.vigenteDesde)
        .reduce<TarifaHistorial | null>((a, x) => (!a || x.vigenteDesde < a.vigenteDesde ? x : a), null);
      const hasta = siguiente ? sumarDias(siguiente.vigenteDesde, -1) : null;
      const estado = t.vigenteDesde > hoy ? 'proxima' : hasta && hasta < hoy ? 'anterior' : 'vigente';
      m.set(t.id, { hasta, estado });
    }
    return m;
  }, [historial, hoy]);

  const columnPrefs = useColumnPreferences('contabilidad-tarifas', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-tarifas', ['tipo', ...visibles, 'acciones']);

  const cf = useColumnFilters<TarifaHistorial>(historial, [
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (t) => ({ valor: t.tipo, etiqueta: TIPO_LABEL[t.tipo] ?? t.tipo }) },
    { key: 'valor', etiqueta: 'Por persona', tipo: 'numero', getValue: (t) => t.valorPorPersona, formato: (n) => usd(n) },
    { key: 'viaje', etiqueta: 'Por viaje', tipo: 'numero', getValue: (t) => t.valorPorPersona * personas, formato: (n) => usd(n) },
    { key: 'desde', etiqueta: 'Rige desde', tipo: 'fecha', getValue: (t) => t.vigenteDesde },
    { key: 'hasta', etiqueta: 'Hasta', tipo: 'fecha', getValue: (t) => extra.get(t.id)?.hasta ?? null },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['vigente', 'proxima', 'anterior'],
      getValues: (t) => { const e = extra.get(t.id)?.estado ?? 'vigente'; return { valor: e, etiqueta: ESTADO_ESTILO[e].texto }; },
    },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((t) =>
      sinTildes([TIPO_LABEL[t.tipo] ?? t.tipo, usd(t.valorPorPersona), String(t.valorPorPersona), textoDia(t.vigenteDesde)].join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  // Próxima tarifa programada de cada tipo (si hay), para avisarla en el panel de arriba.
  const proximaDe = (t: string) => historial
    .filter((x) => x.tipo === t && x.vigenteDesde > hoy)
    .reduce<TarifaHistorial | null>((a, x) => (!a || x.vigenteDesde < a.vigenteDesde ? x : a), null);
  const vigenteDe = (t: string) => historial.find((x) => x.tipo === t && extra.get(x.id)?.estado === 'vigente') ?? null;

  // ── Formulario ──
  const num = leerValor(valor);
  const valorMalo = valor.trim() !== '' && (num === null || num <= 0 || num > MAX_TARIFA);
  const repetida = abierto && !desdeInvalido && desde
    ? historial.find((x) => x.tipo === tipo && x.vigenteDesde === desde && x.id !== editando?.id) ?? null
    : null;
  const faltan: FaltaFormulario[] = [];
  if (!valor.trim()) faltan.push({ id: 'tarifa-valor', etiqueta: 'Valor por persona' });
  if (!desde && !desdeInvalido) faltan.push({ id: 'tarifa-desde', etiqueta: 'Rige desde' });
  if (valorMalo) faltan.push({ id: 'tarifa-valor', etiqueta: 'Valor por persona', tipo: 'revisar' });
  if (desdeInvalido) faltan.push({ id: 'tarifa-desde', etiqueta: 'Rige desde', tipo: 'revisar' });
  // Al editar, el servidor no deja dos tarifas del mismo tipo el mismo día; al crear, la nueva reemplaza a la de ese día.
  if (editando && repetida) faltan.push({ id: 'tarifa-desde', etiqueta: 'Rige desde (ya hay otra ese día)', tipo: 'revisar' });
  const marcarValor = valorMalo || (intentado && !valor.trim());
  const marcarDesde = desdeInvalido || (intentado && !desde) || (!!editando && !!repetida);

  async function guardar() {
    if (num === null || faltan.length > 0) { setIntentado(true); return; }
    setGuardando(true);
    setErrorForm('');
    try {
      setData(editando
        ? await actualizarTarifa(editando.id, { valorPorPersona: num, vigenteDesde: desde })
        : await crearTarifa({ tipo, valorPorPersona: num, vigenteDesde: desde }));
      setAbierto(false);
    } catch (e) {
      setErrorForm(mensajeDe(e, 'No se pudo guardar la tarifa. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  async function borrar() {
    if (!aBorrar) return;
    const t = aBorrar;
    setABorrar(null);
    try {
      setData(await eliminarTarifa(t.id));
      setError('');
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo quitar la tarifa. Inténtalo de nuevo.'));
    }
  }

  const retroactiva = !!data && !!desde && !desdeInvalido && desde < data.hoy;
  // Al corregir una tarifa que ya rige se recalculan los pagos PENDIENTES de esos viajes; los ya pagados no cambian.
  const afectaPendientes = !!editando && (editando.rige || retroactiva);
  const vigenteTipo = abierto ? vigenteDe(tipo) : null;

  const botonNueva = puedeEscribir ? <button className="auth-btn" onClick={() => prepararFormulario(null, 'HACIENDA', hoy)}><Plus size={16} aria-hidden="true" /> Nueva tarifa</button> : undefined;
  const descripcion = 'Lo que se paga a cada persona del viaje (chofer y custodios) según el tipo de custodia.';

  return (
    <div className={embebida ? undefined : 'page-container contab-pagina'}>
      {embebida ? (
        <div className="tarifas-intro">
          <p>{descripcion}</p>
          {botonNueva}
        </div>
      ) : (
        <PageHeader eyebrow="Contabilidad" title="Tarifas de custodia" description={descripcion} actions={botonNueva} />
      )}

      <ErrorBanner mensaje={error} />

      {cargando && !data ? (
        <div className="loading-state">Cargando tarifas...</div>
      ) : data && (
        <>
          <section className="tarifas-hoy" aria-labelledby="tarifas-hoy-titulo">
            <div className="tarifas-hoy-cab">
              <h2 id="tarifas-hoy-titulo">Lo que se paga hoy</h2>
              <span>Cada viaje se paga con la tarifa que regía el día en que se hizo.</span>
            </div>
            <div className="tarifas-tipos">
              {TIPOS.map((t) => {
                const v = data.vigentes[t];
                const actual = vigenteDe(t);
                const prox = proximaDe(t);
                return (
                  <div key={t} className={v === null ? 'tarifa-tipo tarifa-tipo--sin' : 'tarifa-tipo'}>
                    <div className="tarifa-tipo-nombre"><i aria-hidden="true" />{TIPO_LABEL[t]}</div>
                    {v === null ? (
                      <>
                        <div className="tarifa-tipo-valor"><strong>Sin definir</strong></div>
                        <div className="tarifa-tipo-detalle">Los viajes de {TIPO_LABEL[t]} se cuentan en $0 hasta que la definas.</div>
                      </>
                    ) : (
                      <>
                        <div className="tarifa-tipo-valor"><strong>{usd(v)}</strong><span>por persona</span></div>
                        <div className="tarifa-tipo-detalle"><b>{usd(v * data.personasPorViaje)}</b> por viaje de {data.personasPorViaje} personas</div>
                        {actual && <div className="tarifa-tipo-meta">Rige desde el {textoDia(actual.vigenteDesde)}</div>}
                      </>
                    )}
                    {prox && <div className="tarifa-tipo-proxima">Desde el {textoDia(prox.vigenteDesde)}: {usd(prox.valorPorPersona)}</div>}
                    {puedeEscribir && (
                      <div className="tarifa-tipo-accion">
                        {v === null
                          ? <button className="auth-btn" onClick={() => prepararFormulario(null, t, hoy)}>Definir tarifa</button>
                          : <button className="btn-secondary" onClick={() => prepararFormulario(null, t, hoy)}>Cambiar tarifa</button>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <div className="tarifas-historial-cab">
            <h2>Historial de tarifas</h2>
            <span>Una tarifa nueva no borra las anteriores: cada una vale para su periodo.</span>
          </div>

          <div className="filter-bar" style={{ marginTop: 8 }}>
            <div className="filter-bar-fields">
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Ej: Hacienda o 25.00"
                aria-label="Buscar en el historial de tarifas"
                style={{ flex: '1 1 200px', minWidth: 160, maxWidth: 360, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
              />
            </div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu
                columns={COLUMNAS}
                visible={columnPrefs.visible}
                pinned={columnPrefs.pinned}
                maxPinned={columnPrefs.maxPinned}
                fixedLabel="Tipo"
                onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
              />
              <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
              <ExportTableButton
                titulo="Tarifas de custodia"
                columns={[{ key: 'tipo', label: 'Tipo' }, ...COLUMNAS]} defaultKeys={['tipo', ...visibles]} rows={filas}
                getValue={(t, k) => {
                  const e = extra.get(t.id);
                  switch (k) {
                    case 'tipo': return TIPO_LABEL[t.tipo] ?? t.tipo;
                    case 'valor': return t.valorPorPersona;
                    case 'viaje': return Math.round(t.valorPorPersona * personas * 100) / 100;
                    case 'desde': return textoDia(t.vigenteDesde);
                    case 'hasta': return e?.hasta ? textoDia(e.hasta) : 'Sigue vigente';
                    default: return ESTADO_ESTILO[e?.estado ?? 'vigente'].texto;
                  }
                }}
                disabled={historial.length === 0} disabledTitle="Todavía no hay tarifas"
              />
            </div>
          </div>
          <ChipsFiltros cf={cf} />

          <div className="admin-section">
            {historial.length === 0 ? (
              <div className="empty-state"><div>Todavía no hay tarifas. Define la de cada tipo con «Definir tarifa».</div></div>
            ) : (
              <div className="tasks-table-wrapper">
                <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                  <thead>
                    <tr>
                      <th style={{ width: 130 }}>Tipo <ColumnFilter cf={cf} col="tipo" orden={cf.ordenDe('tipo')} /></th>
                      {visibles.map((k) => (
                        <th key={k} style={{ width: ANCHO[k], textAlign: NUMERICAS.has(k) ? 'right' : undefined }}>
                          {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                        </th>
                      ))}
                      <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.length === 0 && (
                      <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay tarifas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                    )}
                    {filas.map((t) => {
                      const ex = extra.get(t.id);
                      const est = ESTADO_ESTILO[ex?.estado ?? 'vigente'];
                      return (
                        <tr key={t.id}>
                          <td style={{ fontWeight: 600 }}>{TIPO_LABEL[t.tipo] ?? t.tipo}</td>
                          {visibles.map((k) => {
                            switch (k) {
                              case 'valor': return <td key={k} className="tarifas-valor">{usd(t.valorPorPersona)}</td>;
                              case 'viaje': return <td key={k} className="tarifas-valor-suave">{usd(t.valorPorPersona * personas)}</td>;
                              case 'desde': return <td key={k}>{textoDia(t.vigenteDesde)}</td>;
                              case 'hasta': return <td key={k} style={{ color: ex?.hasta ? undefined : '#a0aec0' }}>{ex?.hasta ? textoDia(ex.hasta) : 'Sin fecha de fin'}</td>;
                              case 'estado': return <td key={k}><span className="status-badge" style={{ background: `${est.color}1f`, color: est.color }}>{est.texto}</span></td>;
                              default: return <td key={k} />;
                            }
                          })}
                          <td className="col-acciones">
                            {puedeEscribir ? (
                              <RowActionsMenu actions={[
                                { label: 'Editar', icon: <Pencil size={14} />, onClick: () => prepararFormulario(t, t.tipo, t.vigenteDesde) },
                                { label: 'Quitar', icon: <Trash2 size={14} />, danger: true, onClick: () => setABorrar(t) },
                              ]} />
                            ) : <span className="icon-btn" />}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {abierto && data && (
        <FormModal avisarAlDescartar
          title={editando ? `Editar tarifa de ${TIPO_LABEL[editando.tipo] ?? editando.tipo}` : 'Nueva tarifa'}
          descripcion={editando
            ? 'Corrige el valor o el día desde el que rige esta tarifa.'
            : 'Se guarda con su fecha de inicio y no borra las anteriores: los viajes de antes siguen con su tarifa.'}
          onClose={() => setAbierto(false)}
          onSubmit={guardar}
          submitLabel={editando ? 'Guardar cambios' : 'Guardar tarifa'}
          saving={guardando}
          error={errorForm}
          ancho={500}
          alineado
          faltan={faltan}
          onIrACampo={() => setIntentado(true)}
        >
          <div className="form-group">
            <label htmlFor="tarifa-tipo">Tipo de custodia *</label>
            <SelectPropio id="tarifa-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} disabled={!!editando}>
              {TIPOS.map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
            </SelectPropio>
            {!editando && (
              <p className="tarifa-ayuda">
                {vigenteTipo
                  ? `Hoy rige ${usd(vigenteTipo.valorPorPersona)} por persona desde el ${textoDia(vigenteTipo.vigenteDesde)}.`
                  : `${TIPO_LABEL[tipo]} todavía no tiene tarifa.`}
              </p>
            )}
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="tarifa-valor">Valor por persona *</label>
              <div className={marcarValor ? 'tarifa-valor-campo tarifa-campo-error' : 'tarifa-valor-campo'}>
                <span aria-hidden="true">$</span>
                <input id="tarifa-valor" type="text" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ej: 25.00" autoComplete="off" />
              </div>
              {valorMalo ? (
                <p className="tarifa-ayuda tarifa-ayuda--error">
                  {num !== null && num > MAX_TARIFA ? 'Es demasiado alto: revisa la cifra.' : 'Escribe un valor mayor a 0, con hasta 2 decimales.'}
                </p>
              ) : num !== null && num > 0 ? (
                <p className="tarifa-ayuda">= {usd(num * personas)} por viaje de {personas} personas</p>
              ) : (
                <p className="tarifa-ayuda">En dólares, lo que se paga a cada persona.</p>
              )}
            </div>
            <div className="form-group">
              <label htmlFor="tarifa-desde">Rige desde *</label>
              <div id="tarifa-desde-campo" className={marcarDesde ? 'tarifa-campo-error' : undefined}>
                <DateInput id="tarifa-desde" value={desde} onChange={setDesde} onInvalidoChange={setDesdeInvalido} required placeholder="Ej: 01/01/2027" />
              </div>
              {desdeInvalido ? (
                <p className="tarifa-ayuda tarifa-ayuda--error">Esa fecha no existe o está incompleta. Escríbela como dd/mm/aaaa.</p>
              ) : editando && repetida ? (
                <p className="tarifa-ayuda tarifa-ayuda--error">Ya hay otra tarifa de {TIPO_LABEL[tipo]} que rige ese día.</p>
              ) : (
                <p className="tarifa-ayuda">Primer día de viajes con este valor.</p>
              )}
            </div>
          </div>
          {!editando && repetida && (
            <div className="tarifa-nota tarifa-nota--aviso">
              Ya hay una tarifa de {TIPO_LABEL[tipo]} que rige desde el {textoDia(repetida.vigenteDesde)} ({usd(repetida.valorPorPersona)}). Al guardar, se reemplaza por este valor.
            </div>
          )}
          {(retroactiva || afectaPendientes) && (
            <div className="tarifa-nota tarifa-nota--aviso">
              {editando
                ? 'Esta tarifa ya rige: los viajes de esos días que todavía no se pagaron se recalcularán con este valor. Los pagos ya registrados como pagados no cambian.'
                : 'Esa fecha ya pasó: los viajes desde ese día que todavía no se pagaron se calcularán con este valor. Los ya registrados como pagados no cambian.'}
            </div>
          )}
        </FormModal>
      )}

      {aBorrar && (
        <ConfirmDialog
          title="Quitar tarifa"
          message={aBorrar.rige
            ? `Se quitará la tarifa de ${TIPO_LABEL[aBorrar.tipo] ?? aBorrar.tipo} (${usd(aBorrar.valorPorPersona)}) que rige desde el ${textoDia(aBorrar.vigenteDesde)}. Los viajes pendientes de pago desde ese día usarán la tarifa anterior (o quedarán sin tarifa si no hay otra). Los pagos ya registrados no cambian.`
            : `Se quitará la tarifa de ${TIPO_LABEL[aBorrar.tipo] ?? aBorrar.tipo} (${usd(aBorrar.valorPorPersona)}) que rige desde el ${textoDia(aBorrar.vigenteDesde)}. Todavía no se usa en ningún pago.`}
          confirmLabel="Quitar"
          danger
          onConfirm={borrar}
          onCancel={() => setABorrar(null)}
        />
      )}
    </div>
  );
}
