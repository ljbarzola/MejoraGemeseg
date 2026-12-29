import { Fragment, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronRight, ExternalLink, Eye, PackageMinus, Send } from 'lucide-react';
import { getInventarioPuestos } from '../../../services/inventario.service';
import type { PuestoInventario, TipoMovimiento } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import RowActionsMenu, { type RowAction } from '../../../components/common/RowActionsMenu';
import { filtroDeValores } from '../../../utils/columnFilters';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { EnviarAPuestoModal, PuestoDetalleModal, RetirarTodoModal } from './PuestoModales';
import { formatoFecha, hoyEcuador, mensajeError } from './inventarioUi';
import '../../../components/common/chevronFila.css';
import { nombreLegible, esSinNumero } from '../../../utils/textoNombre';
import './inventario-contratos.css';

const COLUMNAS = [
  { key: 'contrato', label: 'Vigencia' },
  { key: 'armas', label: 'Armas' },
  { key: 'material', label: 'Dotación' },
];
const DEFAULT_VISIBLE = ['contrato', 'armas', 'material'];
// Anchos en px para vigencia y armas; la dotación toma lo que sobra (así no queda un hueco antes de las acciones).
const ANCHO: Record<string, string> = { contrato: '170px', armas: '170px' };

const sinNumeroTexto = (n: string | null) => (esSinNumero(n) ? 'sin número' : (n ?? ''));
const cero = <span style={{ color: '#a0aec0' }}>—</span>;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const botonFila: React.CSSProperties = { padding: '6px 10px', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5 };

/** «2 chalecos · 5 uniformes · 1 de otro equipo»: lo que tiene el puesto, sin las categorías en cero. */
export function resumenMaterial(p: Pick<PuestoInventario, 'chalecos' | 'uniformes' | 'municion' | 'otroEquipo'>): string {
  const partes = [
    p.chalecos > 0 && plural(p.chalecos, 'chaleco', 'chalecos'),
    p.uniformes > 0 && plural(p.uniformes, 'uniforme', 'uniformes'),
    p.municion > 0 && `${p.municion} de munición`,
    p.otroEquipo > 0 && plural(p.otroEquipo, 'radio u otro equipo', 'radios u otro equipo'),
  ].filter(Boolean);
  return partes.join(' · ');
}

const tieneAlgo = (p: PuestoInventario) => p.totalArmas + p.totalEquipo > 0;

interface Grupo {
  clave: string;
  contratoId: number | null;
  numero: string | null;
  entidad: string;
  terminado: boolean;
  porIniciar: boolean;
  /** Orden «POR COMPLETAR…»: sus fechas son de relleno, no está terminada. */
  sinFechas: boolean;
  fechaFin: string | null;
  puestos: PuestoInventario[];
}

/**
 * Por contrato: cada contrato con sus puestos y lo que tiene cada puesto hoy (armas y dotación). Desde cada puesto se le envía
 * («Enviar»), se ve o se mueve lo que tiene, o se le retira todo («Retirar todo»). Las acciones dependen del contrato: a un puesto
 * de un contrato terminado no se le envía nada, solo se le retira. Los contratos terminados sin nada pendiente no salen: ya no
 * tienen inventario. Al final, los nombres de puesto cargados del Excel que no existen en la aplicación, solo para retirarles lo suyo.
 */
export default function PuestosTab({
  puedeEscribir,
  recarga,
  buscarInicial,
  filtroInicial,
  onAviso,
  onCambio,
  onMovimiento,
  rutaContrato,
}: {
  puedeEscribir: boolean;
  /** A dónde lleva «Abrir el contrato»; por defecto, la pestaña de armas del contrato en Operaciones. Contratación Pública pasa el suyo. */
  rutaContrato?: (contratoId: number) => string;
  recarga: number;
  buscarInicial?: string;
  /** `terminados`: solo los puestos de contratos que ya terminaron y aún tienen armas o dotación. */
  filtroInicial?: string;
  onAviso: (texto: string) => void;
  onCambio: () => void;
  /** Registrar un movimiento de dotación desde un puesto (p. ej. devolver un radio dañado). */
  onMovimiento: (inicial: { articuloId: number; tipo: TipoMovimiento; puestoId: number }) => void;
}) {
  const navigate = useNavigate();
  const columnPrefs = useColumnPreferences('op-inventario-por-contrato2', DEFAULT_VISIBLE);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('op-inventario-por-contrato3', ['puesto', ...columnasVisibles]);
  const [puestos, setPuestos] = useState<PuestoInventario[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', buscarInicial ?? '');
  // Los contratos empiezan plegados (Leidy, 2026-12-15): se ve la lista de contratos y se abre el que interesa.
  // Al buscar o filtrar se abren solos, para ver qué puesto coincidió; ahí 'cambiados' guarda los que se plegaron a mano.
  const [cambiados, setCambiados] = useState<Set<string>>(new Set());
  const [detalle, setDetalle] = useState<PuestoInventario | null>(null);
  const [enviando, setEnviando] = useState<PuestoInventario | null>(null);
  const [retirando, setRetirando] = useState<PuestoInventario | null>(null);

  useEffect(() => { setSearch(buscarInicial ?? ''); }, [buscarInicial]);

  const cargar = () => {
    setLoading(true);
    getInventarioPuestos()
      // Un contrato terminado sin nada en sus puestos ya no tiene inventario: no se lista.
      .then((d) => { setPuestos(d.puestos.filter((p) => !p.contratoTerminado || tieneAlgo(p))); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los contratos y sus puestos.')))
      .finally(() => setLoading(false));
  };
  useEffect(cargar, [recarga]);

  const porTipo = useFiltroEntidad();
  const cf = useColumnFilters<PuestoInventario>(puestos.filter((p) => porTipo.coincide({ nombre: p.entidad })), [
    { key: 'puesto', etiqueta: 'Contrato y puesto', tipo: 'texto', getValue: (p) => `${p.nombre} ${p.contratoNumero ?? ''} ${p.entidad}` },
    {
      key: 'contrato', etiqueta: 'Vigencia', tipo: 'valores', orden: ['TERMINADO', 'ACTIVO', 'POR_INICIAR', 'SINFECHAS', 'SIN'], etiquetasConocidas: { TERMINADO: 'Terminado', ACTIVO: 'Vigente', POR_INICIAR: 'Por iniciar', SINFECHAS: 'Sin fechas, por completar', SIN: 'Sin contrato en la aplicación' },
      getValues: (p) => (p.contratoId == null ? { valor: 'SIN', etiqueta: 'Sin contrato en la aplicación' } : p.contratoSinFechas ? { valor: 'SINFECHAS', etiqueta: 'Sin fechas, por completar' } : p.contratoTerminado ? { valor: 'TERMINADO', etiqueta: 'Terminado' } : p.contratoPorIniciar ? { valor: 'POR_INICIAR', etiqueta: 'Por iniciar' } : { valor: 'ACTIVO', etiqueta: 'Vigente' }),
    },
    { key: 'armas', etiqueta: 'Armas', tipo: 'numero', getValue: (p) => p.totalArmas },
    {
      key: 'material', etiqueta: 'Dotación', tipo: 'valores', orden: ['CON', 'SIN'],
      getValues: (p) => (p.totalEquipo > 0 ? { valor: 'CON', etiqueta: 'Con dotación' } : { valor: 'SIN', etiqueta: 'Sin dotación' }),
    },
  ]);

  // Enlace desde el Resumen: ?filtro=terminados deja solo los contratos terminados (que, por lo de arriba, son los que aún tienen algo).
  useEffect(() => {
    if (filtroInicial === 'terminados') cf.fijarVarios({ contrato: filtroDeValores(['TERMINADO']) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroInicial]);

  // Tras retirar lo del último contrato terminado, el filtro «Terminado» ya no tiene a quién mostrar: se quita solo.
  const { quitar } = cf;
  useEffect(() => {
    if (!loading && filtroInicial === 'terminados' && !puestos.some((p) => p.contratoTerminado)) quitar('contrato');
  }, [loading, puestos, filtroInicial, quitar]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((p) => !q || `${p.nombre} ${p.entidad} ${p.contratoNumero ?? ''}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;

  // Agrupa los puestos visibles por contrato, en el orden en que aparecen; los que no tienen contrato van al final.
  const grupos = useMemo(() => {
    const mapa = new Map<string, Grupo>();
    for (const p of filas) {
      const clave = p.contratoId == null ? 'sin' : String(p.contratoId);
      if (!mapa.has(clave)) {
        mapa.set(clave, { clave, contratoId: p.contratoId, numero: p.contratoNumero, entidad: p.entidad, terminado: p.contratoTerminado, porIniciar: !!p.contratoPorIniciar, sinFechas: !!p.contratoSinFechas, fechaFin: p.contratoFechaFin, puestos: [] });
      }
      mapa.get(clave)!.puestos.push(p);
    }
    const lista = [...mapa.values()];
    return [...lista.filter((g) => g.contratoId != null), ...lista.filter((g) => g.contratoId == null)];
  }, [filas]);

  // Sin búsqueda ni filtro, 'cambiados' son los abiertos; con búsqueda o filtro, los plegados.
  const abiertoPorDefecto = hayFiltros;
  const estaAbierto = (clave: string) => cambiados.has(clave) !== abiertoPorDefecto;
  useEffect(() => { setCambiados(new Set()); }, [abiertoPorDefecto]);
  const alternarGrupo = (clave: string) => setCambiados((s) => { const n = new Set(s); if (n.has(clave)) n.delete(clave); else n.add(clave); return n; });
  // Todos los contratos se despliegan igual (también los de un solo puesto o sin número): mismo bloque para todos (Leidy, 2026-12-18).
  const desplegables = grupos;
  const todosCerrados = desplegables.length > 0 && desplegables.every((g) => !estaAbierto(g.clave));
  const fijarTodos = (abrir: boolean) => setCambiados(abrir === abiertoPorDefecto ? new Set() : new Set(desplegables.map((g) => g.clave)));

  const terminado = (aviso?: string) => {
    setEnviando(null);
    setRetirando(null);
    setDetalle(null);
    cargar();
    onCambio();
    if (aviso) onAviso(aviso);
  };

  // Se puede enviar solo a un puesto de la aplicación cuyo contrato sigue vigente; retirar, cuando el puesto tiene algo.
  const puedeEnviar = (p: PuestoInventario) => puedeEscribir && p.puestoId != null && !p.contratoTerminado;
  const puedeRetirar = (p: PuestoInventario) => puedeEscribir && tieneAlgo(p);

  const accionPrincipal = (p: PuestoInventario) => {
    if (puedeEnviar(p))
      return <button type="button" className="btn-secondary" style={botonFila} title="Mandar armas y dotación del rastrillo a este puesto" onClick={() => setEnviando(p)}><Send size={13} /> Enviar</button>;
    if (puedeRetirar(p))
      return <button type="button" className="btn-secondary" style={{ ...botonFila, color: '#c05621', borderColor: '#fbd38d' }} title="Devolver al rastrillo todo lo que tiene este puesto" onClick={() => setRetirando(p)}><PackageMinus size={13} /> Retirar todo</button>;
    if (tieneAlgo(p)) return <button type="button" className="btn-secondary" style={botonFila} onClick={() => setDetalle(p)}><Eye size={13} /> Ver puesto</button>;
    return null;
  };

  const menu = (p: PuestoInventario): RowAction[] => {
    const principalEsVer = !puedeEnviar(p) && !puedeRetirar(p);
    return [
      ...(!principalEsVer && tieneAlgo(p) ? [{ label: 'Ver puesto', icon: <Eye size={14} />, onClick: () => setDetalle(p) }] : []),
      // «Retirar todo» va en el menú solo cuando el botón de la fila es «Enviar».
      ...(puedeEnviar(p) && puedeRetirar(p) ? [{ label: 'Retirar todo', icon: <PackageMinus size={14} />, danger: true, onClick: () => setRetirando(p) }] : []),
    ];
  };

  const celdaPuesto = (k: string, p: PuestoInventario) => {
    switch (k) {
      case 'armas':
        return p.totalArmas === 0 ? cero : (
          <>
            <strong>{plural(p.totalArmas, 'arma', 'armas')}</strong>
            {p.armasSinInspeccion > 0 && <div className="inv-por-inspeccionar">{p.armasSinInspeccion} por inspeccionar</div>}
          </>
        );
      case 'material':
        return p.totalEquipo === 0 ? cero : <span style={{ fontSize: '0.85rem' }}>{resumenMaterial(p)}</span>;
      default:
        return null;
    }
  };

  const celdaGrupo = (k: string, g: Grupo) => {
    const armas = g.puestos.reduce((n, p) => n + p.totalArmas, 0);
    switch (k) {
      case 'contrato':
        if (g.contratoId == null) return <span style={{ fontSize: '0.8rem', color: '#718096' }}>Sin contrato</span>;
        // Colores con sentido: ámbar = pendiente, gris = terminado, verde = vigente (rojo se reserva para vencido o falta).
        if (g.sinFechas) return <span className="status-badge inv-vigencia inv-vigencia--pendiente">Sin fechas</span>;
        return g.terminado ? (
          <>
            <span className="status-badge inv-vigencia inv-vigencia--terminado">Terminado</span>
            {g.fechaFin && g.fechaFin.slice(0, 10) <= hoyEcuador() && <div className="inv-vigencia-fecha">Terminó el {formatoFecha(g.fechaFin)}</div>}
          </>
        ) : g.porIniciar ? <span className="status-badge inv-vigencia inv-vigencia--pendiente" title="Su fecha de inicio todavía no llega">Por iniciar</span> : <span className="status-badge inv-vigencia inv-vigencia--vigente">Vigente</span>;
      case 'armas':
        return armas === 0 ? cero : <strong>{plural(armas, 'arma', 'armas')}</strong>;
      case 'material': {
        const suma = { chalecos: 0, uniformes: 0, municion: 0, otroEquipo: 0 };
        for (const p of g.puestos) { suma.chalecos += p.chalecos; suma.uniformes += p.uniformes; suma.municion += p.municion; suma.otroEquipo += p.otroEquipo; }
        const texto = resumenMaterial(suma);
        return texto ? <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>{texto}</span> : cero;
      }
      default:
        return null;
    }
  };

  const totalColumnas = columnasVisibles.length + 2;

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por n.º de contrato, entidad o puesto..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          {desplegables.length > 0 && (
            <button type="button" className="btn-secondary" onClick={() => fijarTodos(todosCerrados)}>
              {todosCerrados ? 'Abrir todos' : 'Cerrar todos'}
            </button>
          )}
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Contrato y puesto"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando contratos...</div>
        ) : puestos.length === 0 ? (
          <div className="empty-state">Todavía no hay contratos con puestos. Los puestos se crean dentro de cada contrato, en Operaciones → Contratos.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table inv-tabla cf-pegado" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: '34%' }}>Contrato y puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>
                  ))}
                  <th className="col-acciones col-acciones--ancha" style={{ width: 168, textAlign: 'left' }} title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {grupos.length === 0 && (
                  <FilaSinResultados columnas={totalColumnas} mensaje="No hay contratos ni puestos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {grupos.map((g, i) => {
                  const abierto = estaAbierto(g.clave);
                  return (
                    <Fragment key={g.clave}>
                      {i > 0 && <tr className="inv-sep" aria-hidden><td colSpan={totalColumnas} /></tr>}
                      <tr className={`inv-contrato fila-desplegable${abierto ? ' inv-contrato--abierto' : ''}`} data-testid="fila-contrato" onClick={(e) => { if (!(e.target as HTMLElement).closest('a, input, select, textarea, button:not(.inv-contrato-toggle)')) alternarGrupo(g.clave); }}>
                        <td>
                          {(() => {
                            const sinNumero = g.contratoId != null && esSinNumero(g.numero);
                            const titulo = (
                              <span>
                                {g.contratoId == null
                                  ? <strong className="inv-contrato-num">Puestos que no están en la aplicación</strong>
                                  : sinNumero ? <strong className="inv-contrato-num inv-contrato-num--vacio">Sin número</strong> : <strong className="inv-contrato-num">{g.numero}</strong>}
                                <span className="inv-contrato-sub">
                                  {g.contratoId == null ? 'Puestos sin enlazar a la aplicación: solo para retirarles lo que tienen' : g.entidad}<span className="inv-nowrap"> · {plural(g.puestos.length, 'puesto', 'puestos')}</span>
                                </span>
                              </span>
                            );
                            return (
                              <button type="button" aria-expanded={abierto} title={abierto ? 'Cerrar sus puestos' : 'Ver sus puestos'} className="inv-contrato-toggle">
                                <span className="fila-chevron" aria-hidden="true">{abierto ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</span>
                                {titulo}
                              </button>
                            );
                          })()}
                        </td>
                        {columnasVisibles.map((k) => <td key={k}>{celdaGrupo(k, g)}</td>)}
                        <td className="col-acciones col-acciones--ancha" style={{ textAlign: 'left' }}>
                          {g.contratoId != null && (
                            <div className="acciones-iconos" style={{ flexWrap: 'nowrap', justifyContent: 'flex-start' }}>
                              <button type="button" className="btn-secondary" style={botonFila} title="Abrir el contrato" aria-label={`Abrir el contrato ${sinNumeroTexto(g.numero)}`} onClick={() => navigate(rutaContrato ? rutaContrato(g.contratoId!) : `/operaciones/contratos/${g.contratoId}?tab=INVENTARIO`)}>
                                <ExternalLink size={13} /> Abrir contrato
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                      {abierto && g.puestos.map((p, j) => (
                        <tr key={p.key} className={`inv-puesto${j === g.puestos.length - 1 ? ' inv-puesto--ultimo' : ''}`}>
                          <td>
                            <div className="inv-puesto-nombre">
                              <span className="inv-puesto-etiqueta">Puesto</span>
                              <button type="button" className="inv-puesto-boton" onClick={() => setDetalle(p)} title="Ver lo que tiene este puesto">{nombreLegible(p.nombre)}</button>
                            </div>
                          </td>
                          {columnasVisibles.map((k) => <td key={k}>{celdaPuesto(k, p)}</td>)}
                          <td className="col-acciones col-acciones--ancha" style={{ textAlign: 'left' }}>
                            <div className="acciones-iconos" style={{ flexWrap: 'nowrap', justifyContent: 'flex-start' }}>
                              {accionPrincipal(p)}
                              <RowActionsMenu actions={menu(p)} />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detalle && (
        <PuestoDetalleModal
          puesto={detalle}
          puedeEscribir={puedeEscribir}
          onClose={() => setDetalle(null)}
          onEnviar={puedeEnviar(detalle) ? () => { const p = detalle; setDetalle(null); setEnviando(p); } : undefined}
          onRetirar={puedeRetirar(detalle) ? () => { const p = detalle; setDetalle(null); setRetirando(p); } : undefined}
          onDevolverMaterial={puedeEnviar(detalle) ? (articuloId) => { const p = detalle; setDetalle(null); onMovimiento({ articuloId, tipo: 'DEVOLUCION', puestoId: p.puestoId! }); } : undefined}
          onCambio={() => { cargar(); onCambio(); }}
        />
      )}
      {enviando && <EnviarAPuestoModal puesto={enviando} onClose={() => setEnviando(null)} onSaved={terminado} />}
      {retirando && <RetirarTodoModal puesto={retirando} onClose={() => setRetirando(null)} onSaved={terminado} />}
    </>
  );
}
