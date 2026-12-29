import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { filtroDeFecha, filtroDeValores, type FiltrosColumna } from '../../../utils/columnFilters';
import { Bot, Camera, Eye, Pencil, Printer, Settings, Smartphone, Trash2 } from 'lucide-react';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import {
  eliminarBitacora,
  getAgenteBitacoras,
  getBitacoras,
} from '../../../services/bitacoras.service';
import type {
  BitacoraResumen,
  EstadoAgenteBitacoras,
} from '../../../types/bitacoras';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { formatFechaHoraSync } from '../../../utils/formatFechaHora';
import {
  LECTURA_LABEL,
  RESULTADO_COLOR,
  RESULTADO_LABEL,
  resultadoVisible,
  periodoBitacora,
  textoOrigen,
} from '../../../utils/bitacoras';
import { mensajeError } from '../../../utils/entregasCp';
import SubirBitacoraModal from './SubirBitacoraModal';
import HojaEnBlancoModal from './HojaEnBlancoModal';
import '../../../styles/operaciones-bitacoras.css';

const COL_ENTIDAD = 'entidad';
const COL_CONTRATO = 'contrato';
const COL_SUBIDA = 'subida';
const COL_LECTURA = 'lectura';
const COL_NOVEDADES = 'novedades';
const COL_FECHA_SUBIDA = 'fechaSubida';
const DEFAULT_VISIBLE = [COL_ENTIDAD, COL_NOVEDADES];
const COLUMNAS = [
  { key: COL_ENTIDAD, label: 'Entidad' },
  { key: COL_CONTRATO, label: 'Contrato' },
  { key: COL_NOVEDADES, label: 'Novedades' },
  { key: COL_SUBIDA, label: 'Subida por' },
  { key: COL_FECHA_SUBIDA, label: 'Fecha de subida' },
  { key: COL_LECTURA, label: 'Lectura' },
];

const PAGE_SIZE = 50;
/** El servidor entrega como máximo 100 por página: se piden todas (hasta este tope) para filtrar desde la cabecera de cada columna. */
const PEDIDO_SIZE = 100;
const MAX_PEDIDOS = 30;

const ORDEN_RESULTADO = ['CON_ERRORES', 'A_REVISAR', 'CONFORME', 'SIN_COMPARAR'];
const textoLectura = (b: BitacoraResumen) => (b.origenLectura === 'APP' ? 'App del guardia' : LECTURA_LABEL[b.estadoLectura]);

/** Filtros que trae un enlace (las tarjetas de Resumen › Bitácoras): período, puesto y «con hallazgos abiertos». */
function delEnlace(p: URLSearchParams): FiltrosColumna {
  const f: FiltrosColumna = {};
  const desde = p.get('desde');
  const hasta = p.get('hasta');
  if (desde || hasta) f.hoja = filtroDeFecha({ atajo: 'personalizado', desde: desde ?? '', hasta: hasta ?? '' });
  const puesto = p.get('puesto');
  if (puesto) f.puesto = filtroDeValores([puesto]);
  if (p.get('hallazgos') === 'abiertos') f.hallazgos = { tipo: 'numero', min: '1', max: '' };
  return f;
}

/**
 * Bitácoras de guardianía: la foto de la hoja que llenan los guardias se sube
 * aquí, el agente revisor la lee y el sistema la compara con el horario del
 * puesto. Aquí está la lista de hojas; las novedades y el cumplimiento están en
 * el Resumen de Operaciones.
 */
export default function BitacorasPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('OPERACIONES');
  const tablaRef = useResizableColumns('cp-bitacoras-v2');
  const columnPrefs = useColumnPreferences('cp-bitacoras', DEFAULT_VISIBLE);

  const [agente, setAgente] = useState<EstadoAgenteBitacoras | null>(null);
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [pagina, setPagina] = useEstadoRecordado('pagina', 1);
  const [filas, setFilas] = useState<BitacoraResumen[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  const [subiendo, setSubiendo] = useState(false);
  const [hojaEnBlanco, setHojaEnBlanco] = useState(false);
  const [sinPermiso, setSinPermiso] = useState('');
  const [borrando, setBorrando] = useState<BitacoraResumen | null>(null);

  useEffect(() => {
    getAgenteBitacoras().then(setAgente).catch(() => setAgente(null));
  }, []);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const todas: BitacoraResumen[] = [];
      let totalServidor = 0;
      for (let p = 1; p <= MAX_PEDIDOS; p++) {
        const r = await getBitacoras({ page: p, pageSize: PEDIDO_SIZE });
        todas.push(...r.items);
        totalServidor = r.total;
        if (todas.length >= r.total || r.items.length === 0) break;
      }
      setFilas(todas);
      setTotal(totalServidor);
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron cargar las bitácoras.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Dos puestos de contratos distintos pueden llamarse igual («Garita norte»): se les pone la entidad al lado.
  const puestosRepetidos = useMemo(() => {
    const vistos = new Map<string, Set<number>>();
    for (const b of filas) vistos.set(b.puestoNombre, (vistos.get(b.puestoNombre) ?? new Set()).add(b.puestoId));
    return new Set([...vistos].filter(([, ids]) => ids.size > 1).map(([nombre]) => nombre));
  }, [filas]);

  // Los filtros viven en la cabecera de cada columna y se aplican a todas las bitácoras cargadas.
  const porTipo = useFiltroEntidad();
  const cf = useColumnFilters<BitacoraResumen>(filas.filter((b) => porTipo.coincide({ id: b.entidadId, nombre: b.entidadNombre })), [
    { key: 'hoja', etiqueta: 'Hoja', tipo: 'fecha', getValue: (b) => b.fechaDesde, getFin: (b) => b.fechaHasta },
    {
      key: 'puesto', etiqueta: 'Puesto', tipo: 'valores',
      getValues: (b) => ({ valor: String(b.puestoId), etiqueta: puestosRepetidos.has(b.puestoNombre) ? `${b.puestoNombre} (${b.entidadNombre})` : b.puestoNombre }),
    },
    { key: COL_ENTIDAD, etiqueta: 'Entidad', tipo: 'valores', getValues: (b) => ({ valor: String(b.entidadId), etiqueta: b.entidadNombre }) },
    { key: COL_CONTRATO, etiqueta: 'Contrato', tipo: 'valores', getValues: (b) => ({ valor: String(b.contratoId), etiqueta: b.contratoNumero }) },
    { key: COL_NOVEDADES, etiqueta: 'Novedades', tipo: 'numero', getValue: (b) => b.novedades },
    { key: COL_SUBIDA, etiqueta: 'Subida por', tipo: 'valores', getValues: (b) => ({ valor: b.subidoPorNombre, etiqueta: b.subidoPorNombre }) },
    { key: COL_FECHA_SUBIDA, etiqueta: 'Subida el', tipo: 'fecha', getValue: (b) => b.createdAt },
    { key: COL_LECTURA, etiqueta: 'Lectura', tipo: 'valores', getValues: (b) => ({ valor: textoLectura(b), etiqueta: textoLectura(b) }) },
    {
      key: 'resultado', etiqueta: 'Resultado', tipo: 'valores', orden: ORDEN_RESULTADO,
      getValues: (b) => { const r = resultadoVisible(b.resultado, b.hallazgosAbiertos, b.hallazgosAltos); return { valor: r, etiqueta: RESULTADO_LABEL[r] }; },
    },
    { key: 'hallazgos', etiqueta: 'Hallazgos', tipo: 'numero', getValue: (b) => b.hallazgosAbiertos },
  ], { inicial: delEnlace(params) });

  const texto = busqueda.trim().toLowerCase();
  const visibles = useMemo(
    () => (texto
      ? cf.filas.filter((b) => `${b.id} ${b.puestoNombre} ${b.entidadNombre} ${b.contratoNumero} ${b.subidoPorNombre}`.toLowerCase().includes(texto))
      : cf.filas),
    [cf.filas, texto],
  );
  const hayFiltros = cf.hayFiltros || texto !== '';
  const limpiar = () => { cf.limpiar(); setBusqueda(''); setPagina(1); };
  // Solo cuando cambia lo buscado o filtrado: al volver de un detalle se conserva la página.
  const firmaFiltros = JSON.stringify([cf.filtros, texto]);
  const firmaPrevia = useRef(firmaFiltros);
  useEffect(() => {
    if (firmaPrevia.current !== firmaFiltros) { firmaPrevia.current = firmaFiltros; setPagina(1); }
  }, [firmaFiltros]);

  const columnasVisibles = columnPrefs.visible
    .map((key) => COLUMNAS.find((c) => c.key === key))
    .filter((c): c is (typeof COLUMNAS)[number] => !!c);
  const ver = (k: string) => columnasVisibles.some((c) => c.key === k);

  // Si el filtro de puesto deja uno solo, «Subir bitácora» ya sabe de cuál es.
  const fPuesto = cf.filtros.puesto;
  const puestoInicial = fPuesto?.tipo === 'valores' && fPuesto.incluir.length === 1 ? Number(fPuesto.incluir[0]) : undefined;

  const pedirSubir = () => {
    if (!puedeEscribir) {
      setSinPermiso('subir bitácoras');
      return;
    }
    setSubiendo(true);
  };

  const confirmarBorrar = async () => {
    if (!borrando) return;
    const b = borrando;
    setBorrando(null);
    try {
      await eliminarBitacora(b.id);
      void cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo eliminar la bitácora.'));
    }
  };

  const paginas = Math.max(1, Math.ceil(visibles.length / PAGE_SIZE));
  const paginaActual = Math.min(pagina, paginas);
  const enPagina = visibles.slice((paginaActual - 1) * PAGE_SIZE, paginaActual * PAGE_SIZE);
  const nColumnas = 4 + columnasVisibles.length + 1;

  const agenteMal = !!agente && (!agente.activo || !agente.iaConfigurada);

  return (
    <div className="page-container">
      <OperacionesPageHeader
        pantalla="bitacoras"
        title="Bitácoras"
        description="Sube la foto de la hoja que llenan los guardias. El agente la lee y la compara con el horario del puesto: avisa si quien aparece no es quien debía estar, o si faltan guardias u horas."
        actions={
          <>
            <button className="btn-secondary" onClick={() => setHojaEnBlanco(true)} title="Hoja de bitácora para imprimir, con el puesto ya escrito">
              <Printer size={16} /> Hoja en blanco
            </button>
            <button className="auth-btn" onClick={pedirSubir}>
              <Camera size={16} /> Subir bitácora
            </button>
          </>
        }
      />

      {/* Un solo aviso, delgado: lo del horario de los turnos y, si hace falta, lo del agente. */}
      <div className={`bt-aviso${agenteMal ? ' bt-aviso--ambar' : ''}`} role="note">
        {agenteMal ? <Bot size={15} aria-hidden /> : <Settings size={15} aria-hidden />}
        <span>
          {agenteMal && agente && (!agente.activo
            ? `${agente.nombre} está desactivado (Sistemas → Agentes): las fotos se transcriben a mano. `
            : 'Lectura con IA apagada en este entorno: las fotos se transcriben a mano. ')}
          ¿Cuáles faltan? <Link to="/operaciones?ver=bitacoras" className="bt-aviso-enlace">Puestos con bitácoras por subir</Link>. La hora de cada turno se ajusta en{' '}
          <button type="button" className="bt-aviso-enlace" onClick={() => navigate('/operaciones/configuracion?pestana=horas')}>
            Horario de los turnos
          </button>
        </span>
      </div>

      {error && <div ref={errorRef} className="form-error" style={{ margin: '8px 0' }}>{error}</div>}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por puesto, entidad, contrato, n.º o quien la subió..."
            className="filtro-buscar"
            aria-label="Buscar bitácoras"
          />
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            fixedLabel="Hoja"
            onApply={async (keys) => {
              const guardado = await columnPrefs.set(keys);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} visibles={visibles.length} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando bitácoras…</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">Todavía no se ha subido ninguna bitácora. Pulsa «Subir bitácora» y toma la foto de la hoja de un puesto.</div>
        ) : (
          <>
            <div className="tasks-table-wrapper">
              <table className="tasks-table resizable-table bt-tabla" ref={tablaRef}>
                <thead>
                  <tr>
                    <th style={{ width: '17%', minWidth: 190 }}>Hoja <ColumnFilter cf={cf} col="hoja" orden={cf.ordenDe('hoja')} /></th>
                    <th style={{ width: '16%', minWidth: 140 }}>Puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                    {ver(COL_ENTIDAD) && <th style={{ width: '18%', minWidth: 150 }}>Entidad <ColumnFilter cf={cf} col={COL_ENTIDAD} orden={cf.ordenDe(COL_ENTIDAD)} /></th>}
                    {ver(COL_CONTRATO) && <th style={{ width: '9%', minWidth: 90 }}>Contrato <ColumnFilter cf={cf} col={COL_CONTRATO} orden={cf.ordenDe(COL_CONTRATO)} /></th>}
                    {ver(COL_NOVEDADES) && <th style={{ width: '13%', minWidth: 150 }}>Novedades <ColumnFilter cf={cf} col={COL_NOVEDADES} orden={cf.ordenDe(COL_NOVEDADES, ['Menos primero', 'Más primero'])} /></th>}
                    {ver(COL_SUBIDA) && <th style={{ width: '11%', minWidth: 110 }}>Subida por <ColumnFilter cf={cf} col={COL_SUBIDA} orden={cf.ordenDe(COL_SUBIDA)} /></th>}
                    {ver(COL_FECHA_SUBIDA) && <th style={{ width: '11%', minWidth: 120 }}>Subida el <ColumnFilter cf={cf} col={COL_FECHA_SUBIDA} orden={cf.ordenDe(COL_FECHA_SUBIDA)} /></th>}
                    {ver(COL_LECTURA) && <th style={{ width: '10%', minWidth: 100 }}>Lectura <ColumnFilter cf={cf} col={COL_LECTURA} orden={cf.ordenDe(COL_LECTURA)} /></th>}
                    <th style={{ width: '14%', minWidth: 160 }}>Resultado <ColumnFilter cf={cf} col="resultado" orden={cf.ordenDe('resultado', ['Más grave primero', 'Menos grave primero'])} /></th>
                    <th style={{ width: '13%', minWidth: 150 }}>Hallazgos <ColumnFilter cf={cf} col="hallazgos" orden={cf.ordenDe('hallazgos', ['Menos primero', 'Más primero'])} /></th>
                    <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {enPagina.length === 0 && (
                    <FilaSinResultados columnas={nColumnas} mensaje="No hay bitácoras con esos filtros. Prueba quitando alguno." onLimpiar={limpiar} />
                  )}
                  {enPagina.map((b) => (
                    <tr key={b.id} onClick={() => navigate(`/operaciones/bitacoras/${b.id}`)} style={{ cursor: 'pointer' }}>
                      <td>
                        <Link to={`/operaciones/bitacoras/${b.id}`} className="enlace-tabla" onClick={(e) => e.stopPropagation()} style={{ fontWeight: 700 }}>
                          {periodoBitacora(b.fechaDesde, b.fechaHasta)}
                        </Link>
                        <div className="bt-hoja-sub">
                          {b.origenLectura === 'APP' ? <Smartphone size={12} aria-hidden /> : b.archivoKey ? <Camera size={12} aria-hidden /> : <Pencil size={12} aria-hidden />}
                          <span>n.º {b.id} · {textoOrigen(b.origenLectura, b.estadoLectura)}</span>
                        </div>
                      </td>
                      <td><span className="bt-clamp2" title={b.puestoNombre}>{b.puestoNombre}</span></td>
                      {ver(COL_ENTIDAD) && <td><span className="bt-clamp2" title={b.entidadNombre}>{b.entidadNombre}</span></td>}
                      {ver(COL_CONTRATO) && <td><span className="bt-clamp2">{b.contratoNumero}</span></td>}
                      {ver(COL_NOVEDADES) && <td>{b.novedades}</td>}
                      {ver(COL_SUBIDA) && <td><span className="bt-clamp2">{b.subidoPorNombre}</span></td>}
                      {ver(COL_FECHA_SUBIDA) && <td><span className="bt-clamp2">{formatFechaHoraSync(b.createdAt)}</span></td>}
                      {ver(COL_LECTURA) && <td><span className="bt-clamp2" title={b.mensajeLectura ?? undefined}>{textoLectura(b)}</span></td>}
                      <td>
                        <span className="status-badge" style={{ background: RESULTADO_COLOR[resultadoVisible(b.resultado, b.hallazgosAbiertos, b.hallazgosAltos)].bg, color: RESULTADO_COLOR[resultadoVisible(b.resultado, b.hallazgosAbiertos, b.hallazgosAltos)].fg }}>
                          {RESULTADO_LABEL[resultadoVisible(b.resultado, b.hallazgosAbiertos, b.hallazgosAltos)]}
                        </span>
                      </td>
                      <td>
                        {b.hallazgosAbiertos === 0 ? '—' : (
                          <span className="bt-hallazgos" style={{ color: b.hallazgosAltos ? '#c53030' : '#b45309' }}>
                            {b.hallazgosAbiertos}
                            {b.hallazgosAltos > 0 && <small>{b.hallazgosAltos} {b.hallazgosAltos === 1 ? 'grave' : 'graves'}</small>}
                          </span>
                        )}
                      </td>
                      <td className="col-acciones col-acciones--ancha" onClick={(e) => e.stopPropagation()}>
                        <div className="acciones-iconos">
                          <Link to={`/operaciones/bitacoras/${b.id}`} className="btn-secondary icon-btn" title="Abrir la bitácora" aria-label="Abrir la bitácora"><Eye size={16} /></Link>
                          {puedeEscribir ? (
                            <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Eliminar la bitácora" aria-label="Eliminar la bitácora" onClick={() => setBorrando(b)}>
                              <Trash2 size={16} />
                            </button>
                          ) : <span className="icon-btn" />}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {visibles.length > PAGE_SIZE && (
              <div className="bt-paginas">
                <button className="btn-secondary" disabled={paginaActual <= 1} onClick={() => setPagina(paginaActual - 1)}>Anterior</button>
                <span>Página {paginaActual} de {paginas} · {visibles.length} bitácoras</span>
                <button className="btn-secondary" disabled={paginaActual >= paginas} onClick={() => setPagina(paginaActual + 1)}>Siguiente</button>
              </div>
            )}
            {total > filas.length && (
              <p className="bt-aviso bt-aviso--ambar" role="note">Se muestran las {filas.length} bitácoras más recientes de {total}.</p>
            )}
          </>
        )}
      </div>

      {hojaEnBlanco && <HojaEnBlancoModal onClose={() => setHojaEnBlanco(false)} />}
      {subiendo && (
        <SubirBitacoraModal
          puestoInicial={puestoInicial}
          onClose={() => setSubiendo(false)}
          onSubida={(id) => navigate(`/operaciones/bitacoras/${id}`)}
        />
      )}
      {borrando && (
        <ConfirmDialog
          title="Eliminar bitácora"
          danger
          confirmLabel="Eliminar"
          message={`Se elimina la bitácora n.º ${borrando.id} de «${borrando.puestoNombre}» (${periodoBitacora(borrando.fechaDesde, borrando.fechaHasta)}) con su foto, lo leído y sus hallazgos. No se puede deshacer.`}
          onConfirm={() => void confirmarBorrar()}
          onCancel={() => setBorrando(null)}
        />
      )}
      {sinPermiso && (
        <ConfirmDialog
          title="No tienes permiso para esto"
          hideCancel
          confirmLabel="Entendido"
          message={`Tu usuario solo puede ver las bitácoras. Pide a alguien de Operaciones con permiso de escribir que te lo dé para poder ${sinPermiso}.`}
          onConfirm={() => setSinPermiso('')}
          onCancel={() => setSinPermiso('')}
        />
      )}
    </div>
  );
}
