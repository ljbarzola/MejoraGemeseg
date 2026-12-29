import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ColumnPickerMenu from '../../common/ColumnPickerMenu';
import ConfirmDialog from '../../common/ConfirmDialog';
import ErrorBanner from '../../common/ErrorBanner';
import RowActionsMenu from '../../common/RowActionsMenu';
import { useToast } from '../../../contexts/ToastContext';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import {
  deleteCotFicha,
  generarCotFicha,
  generarCotFichasPendientes,
  getCotFichas,
  getCotFichasPendientes,
  setCotFichaEstado,
} from '../../../services/cotizador.service';
import { apiError } from '../../../utils/cotizador/format';
import type { CotFicha, CotFichaAlcance, CotFichasPendientes, CotProduct } from '../../../utils/cotizador/types';
import FichaFormModal, { Etiqueta, FICHA_ESTADO_LABEL, tonoEstado } from './FichaFormModal';

const COLS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'familia', label: 'Familia' },
  { key: 'estado', label: 'Estado' },
  { key: 'origen', label: 'Origen' },
  { key: 'queEs', label: 'Qué es' },
  { key: 'aprobadaPor', label: 'Aprobada por' },
  { key: 'aprobadaEn', label: 'Aprobada el' },
  { key: 'actualizado', label: 'Actualizada' },
];
const DEF_COLS = ['tipo', 'familia', 'estado', 'origen', 'actualizado'];
const ANCHO: Record<string, number> = { ficha: 280, tipo: 100, familia: 190, estado: 120, origen: 150, queEs: 320, aprobadaPor: 160, aprobadaEn: 120, actualizado: 120, acciones: 200 };
const sumaAnchos = (keys: string[]) => keys.reduce((t, k) => t + (ANCHO[k] ?? 120), 0);

const ESTADOS = ['BORRADOR', 'REVISION', 'APROBADA'];
const ORIGEN_LABEL: Record<string, string> = { AGENTE: 'Borrador del agente', MANUAL: 'A mano', CONVERSACION: 'Desde una conversación' };
const MESES_PARA_REVISAR = 6;

const fechaEc = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const diaEc = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' }) : null);
/** Una ficha aprobada hace más de 6 meses conviene revisarla: el producto o la forma de venderlo pudo cambiar. */
const hayQueRevisar = (f: CotFicha) =>
  f.estado === 'APROBADA' && !!f.aprobadaEn && Date.now() - new Date(f.aprobadaEn).getTime() > MESES_PARA_REVISAR * 30 * 24 * 3600 * 1000;

interface Props {
  products: CotProduct[];
  /** Pide permiso de escritura (abre «solo administradores…» si la persona no puede). */
  pedir: (accion: string, fn: () => void) => void;
}

export default function FichasTab({ products, pedir }: Props) {
  const { showToast } = useToast();
  const [fichas, setFichas] = useState<CotFicha[] | null>(null);
  const [pendientes, setPendientes] = useState<CotFichasPendientes | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [form, setForm] = useState<{ ficha: CotFicha | null; nueva?: { alcance: CotFichaAlcance; familia?: string; productCode?: string } } | null>(null);
  const [aEliminar, setAEliminar] = useState<CotFicha | null>(null);
  // Qué vista abrió la persona (null = la que corresponde según haya o no fichas).
  const [vistaElegida, setVistaElegida] = useState<'fichas' | 'pendientes' | null>(null);
  /** Qué se está generando con IA ahora (para bloquear botones y mostrar «Generando…»). */
  const [generando, setGenerando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const [f, p] = await Promise.all([getCotFichas(), getCotFichasPendientes()]);
      setFichas(f);
      setPendientes(p);
    } catch (e) {
      setError(apiError(e, 'No se pudieron cargar las fichas. Intenta de nuevo.'));
      setFichas((a) => a ?? []);
    }
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const filas0 = fichas ?? [];
  const cf = useColumnFilters<CotFicha>(filas0, [
    { key: 'ficha', etiqueta: 'Ficha', tipo: 'texto', getValue: (f) => f.titulo },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['FAMILIA', 'PRODUCTO'], getValues: (f) => ({ valor: f.alcance, etiqueta: f.alcance === 'FAMILIA' ? 'Familia' : 'Producto' }) },
    { key: 'familia', etiqueta: 'Familia', tipo: 'valores', vacio: 'Sin familia', getValues: (f) => f.subcategoria },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ESTADOS, getValues: (f) => ({ valor: f.estado, etiqueta: FICHA_ESTADO_LABEL[f.estado] }) },
    { key: 'origen', etiqueta: 'Origen', tipo: 'valores', getValues: (f) => ({ valor: f.origen, etiqueta: ORIGEN_LABEL[f.origen] ?? f.origen }) },
    { key: 'queEs', etiqueta: 'Qué es', tipo: 'texto', getValue: (f) => f.queEs },
    { key: 'aprobadaPor', etiqueta: 'Aprobada por', tipo: 'valores', vacio: 'Sin aprobar', getValues: (f) => f.aprobadaPorNombre },
    { key: 'aprobadaEn', etiqueta: 'Aprobada el', tipo: 'fecha', soloDia: true, getValue: (f) => diaEc(f.aprobadaEn) },
    { key: 'actualizado', etiqueta: 'Actualizada', tipo: 'fecha', soloDia: true, getValue: (f) => diaEc(f.updatedAt) },
  ], { recordar: false });
  const prefs = useColumnPreferences('cotizador-fichas', DEF_COLS);
  // Una columna oculta con filtro activo se muestra igual, para que se vea qué está filtrando.
  const visibles = useMemo(() => {
    const elegidas = prefs.visible.filter((k) => COLS.some((c) => c.key === k));
    return [...elegidas, ...COLS.map((c) => c.key).filter((k) => !elegidas.includes(k) && cf.filtro(k))];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cf.filtro lee los filtros de ese momento; se recalcula cuando cambian.
  }, [prefs.visible, cf.filtros]);
  const tablaRef = useResizableColumns('cotizador-fichas', ['ficha', ...visibles, 'acciones']);

  const filtradas = useMemo(() => {
    const t = q.toLowerCase().trim();
    return cf.filas.filter((f) => !t || f.titulo.toLowerCase().includes(t) || f.queEs.toLowerCase().includes(t) || (f.productCode ?? '').toLowerCase().includes(t));
  }, [cf.filas, q]);
  const hayFiltros = !!q || cf.hayFiltros;
  const limpiarTodo = () => {
    setQ('');
    cf.limpiar();
  };
  const campos = useMemo(
    () => ({
      ficha: (f: CotFicha) => f.titulo,
      tipo: (f: CotFicha) => f.alcance,
      familia: (f: CotFicha) => f.subcategoria,
      estado: (f: CotFicha) => ESTADOS.indexOf(f.estado),
      origen: (f: CotFicha) => f.origen,
      queEs: (f: CotFicha) => f.queEs,
      aprobadaPor: (f: CotFicha) => f.aprobadaPorNombre ?? '',
      aprobadaEn: (f: CotFicha) => f.aprobadaEn ?? '',
      actualizado: (f: CotFicha) => f.updatedAt,
    }),
    [],
  );
  const { filas, thProps, ordenDe } = useSortableTable(filtradas, campos, 'ficha', undefined, { recordar: false });
  const th = (key: string, label: string) => (
    <th {...thProps(key)} className="sortable-th" style={{ width: ANCHO[key] }}>
      {label} <ColumnFilter cf={cf} col={key} orden={ordenDe(key)} />
    </th>
  );

  // ---- Acciones ----
  const guardada = (f: CotFicha, aviso: string, cerrar: boolean) => {
    if (cerrar) setForm(null);
    showToast(aviso, 'success');
    // La lista se actualiza sin volver a pedirla entera: la ficha entra o reemplaza a la que había.
    setFichas((a) => [f, ...(a ?? []).filter((x) => x.id !== f.id)]);
    void getCotFichasPendientes().then(setPendientes).catch(() => undefined);
  };
  const aprobar = async (f: CotFicha) => {
    setError('');
    try {
      guardada(await setCotFichaEstado(f.id, 'APROBADA'), 'Ficha aprobada: el bot ya la puede usar.', false);
    } catch (e) {
      setError(apiError(e, 'No se pudo aprobar la ficha. Intenta de nuevo.'));
    }
  };
  const borrador = async (clave: string, datos: { alcance: CotFichaAlcance; productCode?: string; familia?: string }) => {
    setError('');
    setGenerando(clave);
    try {
      guardada(await generarCotFicha(datos), 'Borrador generado con IA. Ábrelo, corrígelo y apruébalo.', false);
    } catch (e) {
      setError(apiError(e, 'No se pudo generar el borrador. Intenta de nuevo o escríbela a mano.'));
    } finally {
      setGenerando(null);
    }
  };
  const borradoresMasivos = async () => {
    setError('');
    setGenerando('masivo');
    try {
      const r = await generarCotFichasPendientes(5);
      showToast(
        r.creadas ? `${r.creadas} borrador(es) generados con IA${r.fallidas.length ? `; ${r.fallidas.length} no salieron` : ''}.` : 'No se pudo generar ningún borrador.',
        r.creadas ? 'success' : 'error',
      );
      await cargar();
    } catch (e) {
      setError(apiError(e, 'No se pudieron generar los borradores. Intenta de nuevo.'));
    } finally {
      setGenerando(null);
    }
  };
  const eliminar = async () => {
    if (!aEliminar) return;
    const f = aEliminar;
    setAEliminar(null);
    setError('');
    try {
      await deleteCotFicha(f.id);
      showToast('Ficha eliminada.', 'success');
      await cargar();
    } catch (e) {
      setError(apiError(e, 'No se pudo eliminar la ficha. Intenta de nuevo.'));
    }
  };

  const fam = pendientes?.familias ?? [];
  const prodPend = pendientes?.productos ?? [];
  const ocupado = generando !== null;
  // Dos vistas para no mezclar tareas: la lista de fichas hechas y lo que falta por completar. Si todavía no hay
  // ninguna ficha se abre directo en «Por completar», que es por donde se empieza.
  const vista: 'fichas' | 'pendientes' = vistaElegida ?? (fichas !== null && fichas.length === 0 && fam.length > 0 ? 'pendientes' : 'fichas');
  const paraRevisar = filas0.filter((f) => f.estado !== 'APROBADA').length;

  /** Acción principal de la fila, visible (no escondida en el menú ⋯): lo siguiente que toca hacer con esa ficha. */
  const accionPrincipal = (f: CotFicha) => {
    if (f.estado === 'REVISION')
      return (
        <button type="button" className="auth-btn" style={botonFila} onClick={() => pedir('apruebe fichas', () => void aprobar(f))} title="El bot la podrá usar">
          <Check size={13} /> Aprobar
        </button>
      );
    return (
      <button type="button" className="btn-secondary" style={botonFila} onClick={() => setForm({ ficha: f })}>
        {f.estado === 'BORRADOR' ? (
          <>
            <Pencil size={13} /> Revisar
          </>
        ) : (
          <>
            <Pencil size={13} /> Editar
          </>
        )}
      </button>
    );
  };

  const pasos = (
    <div className="cot-muted" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
      <span><strong>1</strong> Pide un borrador a la IA</span>
      <span aria-hidden>→</span>
      <span><strong>2</strong> Corrígelo con lo que sabes</span>
      <span aria-hidden>→</span>
      <span><strong>3</strong> Apruébalo y el bot lo usa</span>
      <span style={{ marginLeft: 'auto' }}>Las fichas no llevan precios.</span>
    </div>
  );

  return (
    <>
      <ErrorBanner mensaje={error} />
      {pasos}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div role="tablist" aria-label="Qué ver" style={{ display: 'inline-flex', border: '1px solid #cbd5e0', borderRadius: 10, overflow: 'hidden' }}>
          {([
            ['fichas', `Mis fichas (${filas0.length})`],
            ['pendientes', `Por completar (${fam.length})`],
          ] as const).map(([k, etiqueta]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={vista === k}
              onClick={() => setVistaElegida(k)}
              style={{
                padding: '7px 16px', border: 'none', cursor: 'pointer', fontSize: 13.5, fontWeight: 600, fontFamily: 'inherit',
                background: vista === k ? 'var(--azul-oscuro, #1a365d)' : '#fff', color: vista === k ? '#fff' : '#4a5568',
              }}
            >
              {etiqueta}
            </button>
          ))}
        </div>
        {vista === 'fichas' && paraRevisar > 0 && (
          <span className="cot-muted" style={{ fontSize: 12.5 }}>{paraRevisar} sin aprobar: el bot todavía no las usa.</span>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {vista === 'pendientes' && fam.length > 0 && (
            <button type="button" className="auth-btn cot-cat-new" disabled={ocupado} onClick={() => pedir('genere fichas con IA', () => void borradoresMasivos())}
              title="Pide a la IA un borrador de cada una de las 5 familias que más se cotizan">
              <Sparkles size={15} /> {generando === 'masivo' ? 'Generando borradores…' : `Generar ${Math.min(5, fam.length)} borradores con IA`}
            </button>
          )}
          <button type="button" className={vista === 'pendientes' ? 'btn-secondary cot-cat-new' : 'auth-btn cot-cat-new'} onClick={() => pedir('cree fichas', () => setForm({ ficha: null }))}>
            <Plus size={15} /> Nueva ficha
          </button>
        </div>
      </div>

      {vista === 'fichas' && (
        <>
          <div className="filter-bar">
            <div className="filter-bar-fields">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar ficha por nombre o contenido..." aria-label="Buscar ficha" className="cot-cat-search" />
              <span className="cot-cat-count">{filas.length} fichas</span>
            </div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu columns={COLS} visible={visibles} fixedLabel="Ficha" pinned={prefs.pinned} maxPinned={prefs.maxPinned} onApply={(k, fijas) => prefs.set(k, fijas)} />
              <ClearFiltersButton disabled={!hayFiltros} onClear={limpiarTodo} />
            </div>
          </div>
          <ChipsFiltros cf={cf} />

          {fichas === null ? (
            <div className="cot-empty">Cargando fichas…</div>
          ) : fichas.length === 0 ? (
            <div className="cot-empty">
              <div className="cot-empty-icon">📝</div>
              Aún no hay fichas.
              <div className="cot-muted" style={{ marginTop: 6 }}>Empieza por «Por completar»: pide un borrador a la IA, corrígelo y apruébalo.</div>
              <button type="button" className="auth-btn" style={{ marginTop: 12 }} onClick={() => setVistaElegida('pendientes')}>
                Ver lo que falta por completar
              </button>
            </div>
          ) : (
            <div className="tasks-table-wrapper cot-cat-wrap" data-viva-en-modal="">
              <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={prefs.fijas} style={{ minWidth: sumaAnchos(['ficha', ...visibles, 'acciones']) }}>
                <thead>
                  <tr>
                    {th('ficha', 'Ficha')}
                    {visibles.map((k) => th(k, COLS.find((c) => c.key === k)!.label))}
                    <th className="col-acciones col-acciones--ancha" style={{ width: ANCHO.acciones }} title="Acciones">
                      <span className="visually-hidden">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay fichas con esos filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                  {filas.map((f) => (
                    <tr key={f.id}>
                      <td className="truncate" title={f.titulo}>
                        <button type="button" className="cot-link" onClick={() => setForm({ ficha: f })} title="Abrir la ficha">
                          <strong style={{ fontWeight: 600 }}>{f.titulo}</strong>
                        </button>
                        {f.productCode && <small className="cot-mono"> {f.productCode}</small>}
                      </td>
                      {visibles.map((k) => {
                        switch (k) {
                          case 'tipo':
                            return <td key={k}><Etiqueta tono="violeta">{f.alcance === 'FAMILIA' ? 'Familia' : 'Producto'}</Etiqueta></td>;
                          case 'familia':
                            return <td key={k} className="truncate">{f.subcategoria || '—'}</td>;
                          case 'estado':
                            return (
                              <td key={k}>
                                <Etiqueta tono={tonoEstado(f.estado)}>{FICHA_ESTADO_LABEL[f.estado]}</Etiqueta>
                                {hayQueRevisar(f) && (
                                  <span className="cot-warn" title={`Aprobada hace más de ${MESES_PARA_REVISAR} meses: conviene revisarla`}> revisar</span>
                                )}
                              </td>
                            );
                          case 'origen':
                            return <td key={k}><Etiqueta tono={f.origen === 'AGENTE' ? 'celeste' : 'gris'}>{ORIGEN_LABEL[f.origen] ?? f.origen}</Etiqueta></td>;
                          case 'queEs':
                            return <td key={k} className="truncate" title={f.queEs}>{f.queEs || '—'}</td>;
                          case 'aprobadaPor':
                            return <td key={k} className="truncate">{f.aprobadaPorNombre ?? '—'}</td>;
                          case 'aprobadaEn':
                            return <td key={k}>{fechaEc(f.aprobadaEn) || '—'}</td>;
                          default:
                            return <td key={k}>{fechaEc(f.updatedAt)}</td>;
                        }
                      })}
                      <td className="col-acciones col-acciones--ancha">
                        <div className="acciones-iconos" style={{ justifyContent: 'flex-end' }}>
                          {accionPrincipal(f)}
                          <RowActionsMenu
                            actions={[
                              { label: 'Abrir y editar', icon: <Pencil size={14} />, onClick: () => setForm({ ficha: f }) },
                              ...(f.estado === 'BORRADOR'
                                ? [{ label: 'Rehacer borrador con IA', icon: <Sparkles size={14} />, onClick: () => pedir('genere fichas con IA', () => void borrador(`r:${f.id}`, { alcance: f.alcance, productCode: f.productCode ?? undefined, familia: f.familia ?? undefined })) }]
                                : []),
                              ...(f.estado === 'BORRADOR'
                                ? [{ label: 'Aprobar sin revisar más', icon: <Check size={14} />, hint: 'El bot la podrá usar', onClick: () => pedir('apruebe fichas', () => void aprobar(f)) }]
                                : []),
                              { label: 'Eliminar', icon: <Trash2 size={14} />, danger: true, onClick: () => pedir('elimine fichas', () => setAEliminar(f)) },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {vista === 'pendientes' && (
        fam.length === 0 && prodPend.length === 0 ? (
          <div className="cot-empty">
            <div className="cot-empty-icon">✅</div>
            Todas las familias del catálogo ya tienen ficha.
          </div>
        ) : (
          // Dos listas lado a lado, de lo que más se cotiza a lo que menos: así se ve de un vistazo por dónde empezar.
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 14, alignItems: 'start' }}>
            <div style={bloqueLista}>
              <h4 style={tituloLista}>Familias sin ficha ({fam.length})</h4>
              <p className="cot-muted" style={{ margin: '0 0 6px', fontSize: 12 }}>Una ficha de familia basta para todos sus productos.</p>
              <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
                {fam.length === 0 && <div className="cot-muted" style={{ padding: '10px 0' }}>Todas las familias ya tienen ficha.</div>}
                {fam.map((f, i) => (
                  <div key={f.familia} style={filaLista}>
                    <span style={rango}>{i + 1}</span>
                    <span style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>
                      <strong style={{ fontSize: 14 }}>{f.familia}</strong>
                      <div className="cot-muted" style={{ fontSize: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {f.productos} producto(s)
                        <Etiqueta tono={f.cotizado > 0 ? 'azul' : 'gris'}>{f.cotizado > 0 ? `Cotizada ${f.cotizado} ${f.cotizado === 1 ? 'vez' : 'veces'}` : 'Sin cotizar'}</Etiqueta>
                      </div>
                    </span>
                    <button type="button" className="auth-btn" style={botonFila} disabled={ocupado} onClick={() => pedir('genere fichas con IA', () => void borrador(`f:${f.familia}`, { alcance: 'FAMILIA', familia: f.familia }))}>
                      <Sparkles size={13} /> {generando === `f:${f.familia}` ? 'Generando…' : 'Borrador con IA'}
                    </button>
                    <button type="button" className="btn-secondary" style={botonFila} disabled={ocupado} onClick={() => pedir('cree fichas', () => setForm({ ficha: null, nueva: { alcance: 'FAMILIA', familia: f.familia } }))}>
                      <Pencil size={13} /> Escribirla
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div style={bloqueLista}>
              <h4 style={tituloLista}>Productos más cotizados sin ficha propia</h4>
              <p className="cot-muted" style={{ margin: '0 0 6px', fontSize: 12 }}>Opcional: la ficha de su familia ya los cubre. Úsalo para los que más venden.</p>
              <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
                {prodPend.length === 0 && <div className="cot-muted" style={{ padding: '10px 0' }}>No hay productos cotizados sin ficha.</div>}
                {prodPend.slice(0, 15).map((p, i) => (
                  <div key={p.code} style={filaLista}>
                    <span style={rango}>{i + 1}</span>
                    <span style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600 }}>{p.name}</span>
                      <div className="cot-muted" style={{ fontSize: 11.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className="cot-mono">{p.code}</span>
                        <Etiqueta tono="azul">Cotizado {p.cotizado} {p.cotizado === 1 ? 'vez' : 'veces'}</Etiqueta>
                      </div>
                    </span>
                    <button type="button" className="btn-secondary" style={botonFila} disabled={ocupado} onClick={() => pedir('genere fichas con IA', () => void borrador(`p:${p.code}`, { alcance: 'PRODUCTO', productCode: p.code }))}>
                      <Sparkles size={13} /> {generando === `p:${p.code}` ? 'Generando…' : 'Borrador con IA'}
                    </button>
                    <button type="button" className="btn-secondary" style={botonFila} disabled={ocupado} onClick={() => pedir('cree fichas', () => setForm({ ficha: null, nueva: { alcance: 'PRODUCTO', productCode: p.code } }))}>
                      <Pencil size={13} /> Escribirla
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      )}

      {form && <FichaFormModal ficha={form.ficha} nueva={form.nueva} products={products} onClose={() => setForm(null)} onSaved={guardada} />}
      {aEliminar && (
        <ConfirmDialog
          title="Eliminar ficha"
          message={`¿Eliminar la ficha de «${aEliminar.titulo}»? Si estaba aprobada, el bot dejará de usarla.`}
          confirmLabel="Eliminar"
          danger
          onConfirm={() => void eliminar()}
          onCancel={() => setAEliminar(null)}
        />
      )}
    </>
  );
}

/** Botones de una fila: compactos, con el texto de la acción a la vista. */
const botonFila: React.CSSProperties = { padding: '4px 10px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' };

const bloqueLista: React.CSSProperties = { padding: 14, borderRadius: 12, border: '1px solid #e2e8f0', minWidth: 0 };
const tituloLista: React.CSSProperties = { margin: '0 0 2px', fontSize: '0.95rem', color: 'var(--azul-oscuro)' };
const filaLista: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid #edf2f7', flexWrap: 'wrap' };
const rango: React.CSSProperties = { width: 24, height: 24, borderRadius: 999, background: '#edf2f7', color: '#4a5568', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' };
