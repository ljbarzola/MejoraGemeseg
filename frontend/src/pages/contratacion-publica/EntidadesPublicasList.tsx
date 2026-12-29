import { useState, useEffect } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate, useSearchParams } from 'react-router-dom';
import EnlaceEntidad from '../../components/contratacion-publica/EnlaceEntidad';
import {
  Plus, Pencil, Building2, FolderOpen, RefreshCw,
  ArchiveRestore, Trash2, ChevronRight, ChevronDown, AlertTriangle,
} from 'lucide-react';
import {
  getEntidadesPublicas,
  reactivarEntidadPublica,
  crearEntidadDesdeCarpeta,
  crearCarpetaEntidad,
  getCamposEntidad,
  getCarpetaEntregas,
  sincronizarEntidadesDrive,
  usarNombreDeDrive,
  usarNombreDelSistema,
  recrearCarpetaEntidad,
  getInformeEconomista,
} from '../../services/contratacion-publica.service';
import type {
  CPEntidadPublica,
  CPEntidadGuardada,
  CPEntidadCampo,
  CPCarpetaEntregas,
  CPSyncEntidadesDrive,
} from '../../types/contratacion-publica';
import { formatFechaHoraSync } from '../../utils/formatFechaHora';
import { usePerm } from '../../contexts/PermissionsContext';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../hooks/useTipoEntidad';
import { filtroDeValores, type ColumnaFiltro } from '../../utils/columnFilters';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import OperacionesPageHeader from '../../components/operaciones/OperacionesPageHeader';
import EntidadFormModal from '../../components/entidades/EntidadFormModal';
import ChipTipoEntidad from '../../components/entidades/ChipTipoEntidad';
import EliminarEntidadModal from './entidades/EliminarEntidadModal';
import './entidadesLista.css';
import { dinero } from '../../components/ventas/dashboard/DashboardBits';
import { filtrosDeEnlace, idsDeEnlace } from '../../utils/enlacesDashboardCP';

// La revisión de Drive es una sola consulta, pero no hace falta repetirla si la
// persona entra y sale de la pantalla: se reutiliza el último resultado 2 min.
// (v2: cambió la forma del resultado; un caché viejo no se puede leer.)
const SYNC_CACHE_KEY = 'cp-entidades-sync-v2';
const SYNC_MIN_MS = 2 * 60 * 1000;

function leerCacheSync(): CPSyncEntidadesDrive | null {
  try {
    const raw = sessionStorage.getItem(SYNC_CACHE_KEY);
    return raw ? (JSON.parse(raw) as CPSyncEntidadesDrive) : null;
  } catch {
    return null;
  }
}

function guardarCacheSync(r: CPSyncEntidadesDrive) {
  try {
    sessionStorage.setItem(SYNC_CACHE_KEY, JSON.stringify(r));
  } catch {
    /* sin almacenamiento: simplemente no se recuerda */
  }
}

const mensaje = (err: any, fallback: string): string => err?.response?.data?.message || fallback;

const cajaAmarilla: React.CSSProperties = {
  background: '#fffbeb', border: '1px solid #f6e05e', color: '#744210',
  borderRadius: '8px', padding: '12px 14px', marginBottom: '16px', fontSize: '0.85rem',
};

const filaAviso: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8,
};

const botonAviso: React.CSSProperties = { padding: '4px 12px', fontSize: '0.78rem' };

// Columnas opcionales que existen siempre; los campos configurables se suman.
const COL_RUC = 'ruc';
const COL_DIRECCION = 'direccion';
const COL_SECTOR = 'sector';
const COL_PROVINCIA = 'provincia';
const COL_CANTON = 'canton';
const COL_ESTADO = 'estado';
const COL_TIPO = 'tipo';
// Estado y Tipo se eligen en «Columnas» como las demás (2026-12-17) y vienen visibles por defecto.
// «Dirección» se elige en «Columnas»; no viene a la vista por defecto (ronda 5).
const DEFAULT_VISIBLE = [COL_ESTADO, COL_TIPO, COL_SECTOR, COL_PROVINCIA, COL_RUC];
const claveColumnaCampo = (id: number) => `campo:${id}`;
// Dinero y puestos del mes (2026-12-29): las mismas cuentas del Dashboard (informe del mes). Solo en Contratación Pública.
const COL_VALOR_MES = 'valorMes';
const COL_PUESTOS = 'puestosMes';
const mesValido = (m: string | null): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const mesDeHoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' }).slice(0, 7);
const textoMes = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString('es-EC', { month: 'short', year: 'numeric' }).replace('.', '');

/** Un valor guardado de un campo configurable, listo para mostrar (fechas en DD/MM/AAAA). */
function textoValor(campo: CPEntidadCampo, valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '';
  if (campo.tipo === 'FECHA') {
    const [a, m, d] = String(valor).split('-');
    return a && m && d ? `${d}/${m}/${a}` : String(valor);
  }
  return String(valor);
}

/**
 * Lista de entidades (los clientes o instituciones de los contratos). Es la misma pantalla en dos módulos:
 * en Contratación Pública (`modo="cp"`) se editan, archivan y sincronizan con Drive; en Operaciones
 * (`modo="operaciones"`, /operaciones/entidades) solo se ven y se crean, con los permisos de Operaciones.
 */
export default function EntidadesPublicasList({ modo = 'cp' }: { modo?: 'cp' | 'operaciones' }) {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const enOperaciones = modo === 'operaciones';
  // Cada módulo manda con su propio permiso: en Operaciones el de Operaciones, en Contratación Pública el suyo.
  // Crear, editar y archivar son iguales en los dos; lo de Drive (sincronizar, carpetas) es solo de Contratación Pública.
  const puedeEscribir = canWrite(enOperaciones ? 'OPERACIONES' : 'CONTRATACION_PUBLICA');
  const canEdit = !enOperaciones && puedeEscribir; // Drive
  const canCreate = puedeEscribir;
  const tablaRef = useResizableColumns(enOperaciones ? 'op-entidades-v3' : 'cp-entidades-v3'); // v2: columna «Estado» nueva (2026-12-17), los anchos viejos no cuadran
  const columnPrefs = useColumnPreferences(enOperaciones ? 'op-entidades-v3' : 'cp-entidades-v3', DEFAULT_VISIBLE);

  const [entidades, setEntidades] = useState<CPEntidadPublica[]>([]);
  const [campos, setCampos] = useState<CPEntidadCampo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');

  // «Eliminar» (2026-12-16) es el único punto de entrada: abre la ventana con el impacto y las dos salidas (Archivar / Eliminar definitivamente).
  const [eliminando, setEliminando] = useState<CPEntidadPublica | null>(null);

  // Ventana de crear/editar: la misma de «+ Nueva entidad» en el formulario de contrato.
  const [modal, setModal] = useState<{ entidad: CPEntidadPublica | null } | null>(null);

  // ---- carpeta de Drive y sincronización (la carpeta se elige en Configuración) ----
  const [carpeta, setCarpeta] = useState<CPCarpetaEntregas | null>(null);
  const [carpetaCargada, setCarpetaCargada] = useState(false);
  const [sync, setSync] = useState<CPSyncEntidadesDrive | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [avisoDrive, setAvisoDrive] = useState('');
  // Entidad recién creada que nace «Inactiva» (aún sin contrato vigente): se dice por qué y se deja a la vista (2026-12-22).
  const [avisoNueva, setAvisoNueva] = useState('');
  // Los avisos de carpetas de Drive ocupan mucho: van plegados en una sola línea hasta que se abren.
  const [avisosSyncAbiertos, setAvisosSyncAbiertos] = useState(false);

  const camposActivos = campos.filter((c) => c.activo);

  const [params, setParams] = useSearchParams();
  const mesUrl = params.get('mes');
  // Se recuerda junto con el chip «Del Dashboard»: al volver por el menú la dirección ya no trae el mes.
  const [mesDelEnlace, setMesDelEnlace] = useEstadoRecordado<string | null>('mes', () => (mesValido(mesUrl) ? mesUrl : null));
  const mes = mesValido(mesUrl) ? mesUrl : mesDelEnlace ?? mesDeHoy();
  // Enlace desde el Dashboard con las entidades exactas que cuenta una cifra (?ids=…&que=…), p. ej. las de una provincia del mapa.
  const [delDashboard, setDelDashboard] = useEstadoRecordado('delDashboard', () => idsDeEnlace(params));
  const [delMes, setDelMes] = useState<{ mes: string; porEntidad: Map<number, { valor: number; puestos: number }> } | null>(null);
  const [falloCifras, setFalloCifras] = useState(false);
  const quiereCifras = !enOperaciones && (!!delDashboard || columnPrefs.visible.includes(COL_VALOR_MES) || columnPrefs.visible.includes(COL_PUESTOS));
  useEffect(() => {
    if (!quiereCifras) return;
    let vivo = true;
    setFalloCifras(false);
    getInformeEconomista({ mes, tipo: '' })
      .then((inf) => {
        if (!vivo) return;
        const porEntidad = new Map<number, { valor: number; puestos: number }>();
        for (const a of inf.resumenMes.activos) {
          const x = porEntidad.get(a.entidadId) ?? { valor: 0, puestos: 0 };
          porEntidad.set(a.entidadId, { valor: Math.round((x.valor + a.prorrateado) * 100) / 100, puestos: x.puestos + a.puestos });
        }
        setDelMes({ mes, porEntidad });
      })
      .catch(() => { if (vivo) setFalloCifras(true); });
    return () => { vivo = false; };
  }, [mes, quiereCifras]);
  const cifraDe = (e: CPEntidadPublica, key: string): number | null => {
    const x = delMes?.mes === mes ? delMes.porEntidad.get(e.id) : undefined;
    return x ? (key === COL_VALOR_MES ? x.valor : x.puestos) : null;
  };

  // `silencioso`: recarga sin el "Cargando..." (para no parpadear tras sincronizar).
  const load = (silencioso = false) => {
    if (!silencioso) setLoading(true);
    setError('');
    // Siempre se piden también las archivadas: el filtro «Estado» de la cabecera decide cuáles se ven.
    getEntidadesPublicas(true)
      .then(setEntidades)
      .catch((err) => setError(mensaje(err, 'No se pudieron cargar las entidades.')))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => load(), []);

  // «Completar» desde el Dashboard (2026-11-18) llega con ?editar=<id>: se abre su ventana de edición una vez.
  const editarId = Number(params.get('editar'));
  useEffect(() => {
    if (!editarId || entidades.length === 0) return;
    const e = entidades.find((x) => x.id === editarId);
    if (e) setModal({ entidad: e });
    setParams((p) => { p.delete('editar'); return p; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editarId, entidades]);

  useEffect(() => {
    getCamposEntidad().then(setCampos).catch(() => setCampos([]));
  }, []);

  const sincronizar = async (manual: boolean) => {
    setSincronizando(true);
    setSyncError('');
    try {
      const r = await sincronizarEntidadesDrive();
      setSync(r);
      guardarCacheSync(r);
    } catch (err) {
      // En la revisión automática un fallo no debe interrumpir; en la manual sí se dice.
      if (manual) setSyncError(mensaje(err, 'No se pudo sincronizar con Google Drive. Intenta de nuevo.'));
    } finally {
      setSincronizando(false);
    }
  };

  useEffect(() => {
    // La carpeta de Drive es de Contratación Pública: desde Operaciones no se consulta.
    if (enOperaciones) return;
    getCarpetaEntregas()
      .then(setCarpeta)
      .catch(() => setCarpeta(null))
      .finally(() => setCarpetaCargada(true));
  }, [enOperaciones]);

  // Al abrir la lista se revisa Drive solo (la tabla ya está a la vista).
  useEffect(() => {
    if (!canEdit) return;
    const c = leerCacheSync();
    if (c && Date.now() - new Date(c.sincronizadoAt).getTime() < SYNC_MIN_MS) {
      setSync(c);
      return;
    }
    sincronizar(false);
  }, [canEdit]);

  // Resolver un aviso y volver a revisar para que lista y Drive queden iguales.
  // Si algo falla a medias (ej. "Crear todas"), igual se recarga para ver lo que sí se hizo.
  const resolverAviso = async (accion: () => Promise<unknown>, fallback: string) => {
    setSyncError('');
    let fallo = '';
    try {
      await accion();
    } catch (err) {
      fallo = mensaje(err, fallback);
    }
    load(true);
    await sincronizar(true);
    if (fallo) setSyncError(fallo);
  };

  const columnasElegibles = [
    { key: COL_ESTADO, label: 'Estado' },
    { key: COL_TIPO, label: 'Tipo' },
    { key: COL_SECTOR, label: 'Sector' },
    { key: COL_PROVINCIA, label: 'Provincia' },
    { key: COL_CANTON, label: 'Cantón' },
    { key: COL_RUC, label: 'RUC' },
    { key: COL_DIRECCION, label: 'Dirección' },
    ...(enOperaciones ? [] : [{ key: COL_VALOR_MES, label: `$ ${textoMes(mes)}` }, { key: COL_PUESTOS, label: 'Puestos' }]),
    ...camposActivos.map((c) => ({ key: claveColumnaCampo(c.id), label: c.nombre })),
  ];
  // Las keys que ya no existen (campo desactivado) se descartan al pintar.
  const columnasVisibles = columnPrefs.visible
    .map((key) => columnasElegibles.find((c) => c.key === key))
    .filter((c): c is { key: string; label: string } => !!c);

  // RUC mal cargado: solo se marca con un aviso (nada se corrige solo). Largo distinto de 13 números o repetido en otra entidad.
  const problemaRuc = (e: CPEntidadPublica): string | null => {
    const r = (e.ruc ?? '').trim().replace(/[\s\-.]/g, '');
    if (!r) return null;
    if (!/^\d{13}$/.test(r)) return `El RUC tiene ${r.length} caracteres y debe tener 13 números. Corrígelo en «Editar».`;
    const otras = entidades.filter((x) => x.id !== e.id && (x.ruc ?? '').trim().replace(/[\s\-.]/g, '') === r);
    return otras.length ? `Este RUC también lo tiene ${otras.map((x) => `«${x.nombre}»`).join(', ')}. Revisa cuál es la correcta.` : null;
  };

  const valorDeColumna = (e: CPEntidadPublica, key: string): string => {
    if (key === COL_SECTOR) return e.sector || '';
    if (key === COL_PROVINCIA) return e.provincia || '';
    if (key === COL_CANTON) return e.canton || '';
    if (key === COL_RUC) return e.ruc || '';
    if (key === COL_DIRECCION) return e.direccion || '';
    const campo = camposActivos.find((c) => claveColumnaCampo(c.id) === key);
    return campo ? textoValor(campo, e.camposExtra?.[String(campo.id)]) : '';
  };

  // Filtros en la cabecera de cada columna. Al abrir la pantalla solo se ven las activas (como antes con
  // «Mostrar archivadas» sin marcar); quitar el filtro de «Estado» muestra también las archivadas.
  const columnasFiltro: ColumnaFiltro<CPEntidadPublica>[] = [
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (e) => e.nombre },
    {
      // Estado CALCULADO (2026-12-17): Activa = hoy tiene una orden o contrato vigente; Inactiva = no. «Archivada» es la marca
      // manual para esconderla. Columna propia «Estado»; al abrir, filtro en Activa (pedido de Leidy, 2026-12-17).
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVA', 'INACTIVA', 'ARCHIVADA'], etiquetasConocidas: { ACTIVA: 'Activa', INACTIVA: 'Inactiva', ARCHIVADA: 'Archivada' },
      getValues: (e) => (e.archivada
        ? { valor: 'ARCHIVADA', etiqueta: 'Archivada' }
        : e.estadoCalculado === 'ACTIVA' ? { valor: 'ACTIVA', etiqueta: 'Activa' } : { valor: 'INACTIVA', etiqueta: 'Inactiva' }),
    },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], getValues: (e) => ({ valor: e.tipo ?? 'PUBLICA', etiqueta: (e.tipo ?? 'PUBLICA') === 'PRIVADA' ? 'Privada' : 'Pública' }) },
    { key: COL_SECTOR, etiqueta: 'Sector', tipo: 'valores', vacio: 'Sin dato', getValues: (e) => e.sector || null },
    { key: COL_PROVINCIA, etiqueta: 'Provincia', tipo: 'valores', vacio: 'Sin dato', getValues: (e) => e.provincia || null },
    { key: COL_CANTON, etiqueta: 'Cantón', tipo: 'texto', getValue: (e) => e.canton || null },
    { key: COL_RUC, etiqueta: 'RUC', tipo: 'texto', getValue: (e) => e.ruc },
    { key: COL_DIRECCION, etiqueta: 'Dirección', tipo: 'texto', getValue: (e) => e.direccion },
    ...(enOperaciones ? [] : [COL_VALOR_MES, COL_PUESTOS].map((key): ColumnaFiltro<CPEntidadPublica> => ({
      key, etiqueta: key === COL_VALOR_MES ? `$ ${textoMes(mes)}` : 'Puestos', tipo: 'numero', getValue: (e) => cifraDe(e, key),
    }))),
    ...camposActivos.map((c): ColumnaFiltro<CPEntidadPublica> => {
      const key = claveColumnaCampo(c.id);
      const dato = (e: CPEntidadPublica) => e.camposExtra?.[String(c.id)];
      if (c.tipo === 'LISTA') return { key, etiqueta: c.nombre, tipo: 'valores', vacio: 'Sin dato', getValues: (e) => { const v = dato(e); return v === undefined || v === null ? null : String(v); } };
      if (c.tipo === 'NUMERO') return { key, etiqueta: c.nombre, tipo: 'numero', getValue: (e) => { const v = dato(e); return v === undefined || v === null || v === '' ? null : Number(v); } };
      if (c.tipo === 'FECHA') return { key, etiqueta: c.nombre, tipo: 'fecha', soloDia: true, getValue: (e) => { const v = dato(e); return v === undefined || v === null || v === '' ? null : String(v); } };
      return { key, etiqueta: c.nombre, tipo: 'texto', getValue: (e) => { const v = dato(e); return v === undefined || v === null ? null : String(v); } };
    }),
  ];
  const porTipo = useFiltroEntidad();
  const cf = useColumnFilters<CPEntidadPublica>(entidades.filter((e) => porTipo.coincide({ tipo: e.tipo ?? 'PUBLICA' })), columnasFiltro, { inicial: { ...(idsDeEnlace(params) ? {} : { estado: filtroDeValores(['ACTIVA']) }), ...filtrosDeEnlace(params) } });

  const quitarDelDashboard = () => {
    setDelDashboard(null);
    setMesDelEnlace(null);
    setParams((p) => { p.delete('ids'); p.delete('que'); p.delete('mes'); return p; }, { replace: true });
  };

  // Al llegar desde el Dashboard se ven el dinero y los puestos aunque no estén elegidos en «Columnas» (no cambia la preferencia).
  if (delDashboard && !enOperaciones) {
    // Van primero, junto al nombre: al final de la tabla quedaban fuera de la pantalla.
    const cifras = columnasElegibles.filter((x) => x.key === COL_VALOR_MES || x.key === COL_PUESTOS);
    columnasVisibles.splice(0, columnasVisibles.length, ...cifras, ...columnasVisibles.filter((v) => !cifras.some((c) => c.key === v.key)));
  }
  // Una columna oculta que tiene filtro activo se muestra, para que se vea qué está filtrando.
  for (const c of columnasElegibles) {
    if (cf.filtro(c.key) && !columnasVisibles.some((v) => v.key === c.key)) columnasVisibles.push(c);
  }

  const filtered = cf.filas.filter((e) => {
    if (delDashboard && !delDashboard.ids.has(e.id)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return e.nombre.toLowerCase().includes(q) || (e.ruc || '').toLowerCase().includes(q);
  });

  // Al abrir solo se ven las activas: si lo buscado existe pero está oculto por un filtro (p. ej. una entidad inactiva), se dice y se ofrece verla.
  const ocultasPorFiltro = (() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const visibles = new Set(cf.filas.map((x) => x.id));
    return entidades.filter((x) => !visibles.has(x.id) && (x.nombre.toLowerCase().includes(q) || (x.ruc || '').toLowerCase().includes(q)));
  })();
  const textoOcultas = (() => {
    const inactivas = ocultasPorFiltro.filter((x) => !x.archivada && x.estadoCalculado !== 'ACTIVA').length;
    const archivadas = ocultasPorFiltro.filter((x) => x.archivada).length;
    const otras = ocultasPorFiltro.length - inactivas - archivadas;
    const partes = [
      inactivas > 0 ? `${inactivas} ${inactivas === 1 ? 'inactiva' : 'inactivas'}` : '',
      archivadas > 0 ? `${archivadas} ${archivadas === 1 ? 'archivada' : 'archivadas'}` : '',
      otras > 0 ? `${otras} ${otras === 1 ? 'oculta por otro filtro' : 'ocultas por otro filtro'}` : '',
    ].filter(Boolean);
    return partes.join(' y ');
  })();

  const hayFiltros = !!search || cf.hayFiltros || !!delDashboard;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); if (delDashboard) quitarDelDashboard(); };

  const { filas, thProps, ordenDe } = useSortableTable(
    filtered,
    {
      nombre: (e) => e.nombre,
      estado: (e) => (e.archivada ? 'Archivada' : e.estadoCalculado === 'ACTIVA' ? 'Activa' : 'Inactiva'),
      tipo: (e) => (e.tipo === 'PRIVADA' ? 'Privada' : 'Pública'),
      [COL_SECTOR]: (e) => e.sector,
      [COL_PROVINCIA]: (e) => e.provincia,
      [COL_CANTON]: (e) => e.canton,
      [COL_RUC]: (e) => e.ruc,
      [COL_DIRECCION]: (e) => e.direccion,
      [COL_VALOR_MES]: (e) => cifraDe(e, COL_VALOR_MES),
      [COL_PUESTOS]: (e) => cifraDe(e, COL_PUESTOS),
      ...Object.fromEntries(
        camposActivos.map((c) => [
          claveColumnaCampo(c.id),
          (e: CPEntidadPublica) => {
            const v = e.camposExtra?.[String(c.id)];
            return c.tipo === 'NUMERO' || c.tipo === 'FECHA' ? v : v === undefined ? null : String(v);
          },
        ]),
      ),
    },
    delDashboard && !enOperaciones ? COL_VALOR_MES : 'nombre',
    delDashboard && !enOperaciones ? 'desc' : 'asc',
  );
  const conDinero = columnasVisibles.some((c) => c.key === COL_VALOR_MES);
  // Con las cifras del mes la tabla no cabe: se fija el ancho del nombre y se desliza de lado, en vez de aplastarlo.
  const conCifras = columnasVisibles.some((c) => c.key === COL_VALOR_MES || c.key === COL_PUESTOS);
  const anchoDe = (key: string): number | undefined => (conCifras
    // Con dinero y puestos a la vista, anchos justos para que entre sin deslizar de lado a 1530 px (el texto baja a 2 líneas).
    ? ({ [COL_ESTADO]: 90, [COL_TIPO]: 114, [COL_SECTOR]: 116, [COL_PROVINCIA]: 114, [COL_RUC]: 160, [COL_VALOR_MES]: 124, [COL_PUESTOS]: 96 } as Record<string, number>)
    : ({ [COL_ESTADO]: 120, [COL_TIPO]: 126, [COL_SECTOR]: 142, [COL_PROVINCIA]: 142, [COL_RUC]: 168 } as Record<string, number>))[key];
  const anchoMinimo = conCifras ? 184 + 110 + columnasVisibles.reduce((s, c) => s + (anchoDe(c.key) ?? 140), 0) : undefined;
  const sumaValor = filas.reduce((s, e) => s + (cifraDe(e, COL_VALOR_MES) ?? 0), 0);
  const sumaPuestos = filas.reduce((s, e) => s + (cifraDe(e, COL_PUESTOS) ?? 0), 0);

  // Tras guardar: aviso de Drive si la carpeta no se pudo crear o renombrar, y se recarga la lista.
  const guardada = (g: CPEntidadGuardada) => {
    setAvisoDrive(g.advertenciaDrive || '');
    const eraNueva = modal?.entidad == null;
    setModal(null);
    if (eraNueva) {
      if (g.estadoCalculado !== 'ACTIVA') {
        setAvisoNueva(`«${g.nombre}» se creó y queda Inactiva: hoy no tiene ninguna orden ni contrato vigente. Pasa a Activa sola cuando tenga uno. Mientras, la ves en la lista: quité el filtro «Activa» y la busqué por ti.`);
        cf.limpiar();
        setSearch(g.nombre);
      } else setAvisoNueva('');
    }
    load();
    if (canEdit) sincronizar(false);
  };

  // Archivar y eliminar salen de la misma ventana (EliminarEntidadModal). Archivar no borra nada y su carpeta de Drive queda
  // enlazada; se deshace con «Reactivar». Al terminar cualquiera de las dos se recarga la lista.
  const terminoQuitar = () => {
    setEliminando(null);
    load(true);
    if (canEdit) sincronizar(false);
  };

  const reactivar = async (e: CPEntidadPublica) => {
    setError('');
    try {
      await reactivarEntidadPublica(e.id);
      load(true);
      if (canEdit) sincronizar(false);
    } catch (err) {
      setError(mensaje(err, 'No se pudo reactivar la entidad.'));
    }
  };

  const hayAvisosDeSync =
    !!sync &&
    (sync.carpetasSinEntidad.length > 0 ||
      sync.entidadesSinCarpeta.length > 0 ||
      sync.renombradas.length > 0 ||
      sync.ausentes.length > 0 ||
      sync.avisos.length > 0);
  const totalAvisosSync = sync
    ? sync.carpetasSinEntidad.length + sync.entidadesSinCarpeta.length + sync.renombradas.length + sync.ausentes.length + sync.avisos.length
    : 0;

  return (
    <div className="page-container">
      {enOperaciones ? (
        <OperacionesPageHeader
          pantalla="entidades"
          title="Entidades"
          description="Los clientes e instituciones de los contratos de seguridad. Aquí las ves, creas, corriges y archivas (con la misma ventana de edición de Contratación Pública)."
          actions={
            canCreate && (
              <button className="auth-btn" onClick={() => setModal({ entidad: null })}>
                <Plus size={16} /> Nueva Entidad
              </button>
            )
          }
        />
      ) : (
        <CPPageHeader
          pantalla="entidades"
          title="Entidades"
          description="Clientes públicos y privados. Abre uno para ver su resumen."
          actions={
            canEdit && (
              <>
                <div className="ent-sync">
                  <button className="btn-secondary" onClick={() => sincronizar(true)} disabled={sincronizando || !carpeta} title="Revisa la carpeta de Drive y te muestra qué falta en cada lado">
                    <RefreshCw size={16} className={sincronizando ? 'spin' : undefined} /> Sincronizar
                  </button>
                  {sync?.configurada && sync.sincronizadoAt && <small title={`Última sincronización con Drive: ${formatFechaHoraSync(sync.sincronizadoAt)}`}>Sinc. {new Date(sync.sincronizadoAt).toLocaleString('es-EC', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</small>}
                </div>
                <button className="auth-btn" onClick={() => setModal({ entidad: null })}>
                  <Plus size={16} /> Nueva Entidad
                </button>
              </>
            )
          }
        />
      )}
      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      {syncError && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{syncError}</div>
      )}

      {avisoNueva && (
        <div role="status" data-testid="aviso-entidad-nueva" style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#22543d', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: '0.88rem' }}>
          {avisoNueva}{' '}
          <button className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }} onClick={() => setAvisoNueva('')}>Entendido</button>
        </div>
      )}

      {avisoDrive && (
        <div style={cajaAmarilla}>
          {avisoDrive}{' '}
          <button className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.78rem' }} onClick={() => setAvisoDrive('')}>Entendido</button>
        </div>
      )}

      {canEdit && carpetaCargada && !carpeta && (
        <div style={cajaAmarilla}>
          Falta elegir la <strong>carpeta de Google Drive</strong> de Contratación Pública. Una sola carpeta para todo: dentro de ella cada entidad tiene su propia subcarpeta.{' '}
          <button className="auth-btn" style={{ padding: '4px 12px', fontSize: '0.8rem' }} onClick={() => navigate('/contratacion-publica/configuracion?pestana=drive')}>Elegir carpeta</button>
        </div>
      )}

      {canEdit && sync?.configurada && sync.warning && (
        <div style={cajaAmarilla} className="ent-aviso-drive">
          <span>{sync.warning}</span>
          <button type="button" className="btn-secondary" style={{ padding: '4px 12px', fontSize: '0.8rem' }} onClick={() => sincronizar(true)} disabled={sincronizando}>
            <RefreshCw size={14} className={sincronizando ? 'spin' : undefined} /> Reintentar
          </button>
        </div>
      )}

      {canEdit && sync && hayAvisosDeSync && (
        <div style={{ ...cajaAmarilla, padding: avisosSyncAbiertos ? '12px 14px' : '8px 14px' }}>
          <button
            type="button"
            onClick={() => setAvisosSyncAbiertos((v) => !v)}
            aria-expanded={avisosSyncAbiertos}
            style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', color: 'inherit', fontWeight: 700, textAlign: 'left', marginBottom: avisosSyncAbiertos ? 10 : 0 }}
          >
            {avisosSyncAbiertos ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            ⚠ {totalAvisosSync} {totalAvisosSync === 1 ? 'aviso' : 'avisos'} de carpetas en Drive
          </button>
          {avisosSyncAbiertos && (<>
          {sync.carpetasSinEntidad.length > 0 && (
            <div style={{ marginBottom: 6 }}>
              <div style={{ ...filaAviso, marginBottom: 6 }}>
                <strong>Carpetas en Drive que no son una entidad</strong>
                {sync.carpetasSinEntidad.length > 1 && (
                  <button
                    className="btn-secondary"
                    style={botonAviso}
                    onClick={() =>
                      resolverAviso(async () => {
                        for (const c of sync.carpetasSinEntidad) await crearEntidadDesdeCarpeta(c.carpetaId);
                      }, 'No se pudieron crear todas las entidades.')
                    }
                  >
                    Crear todas
                  </button>
                )}
              </div>
              {sync.carpetasSinEntidad.map((c) => (
                <div key={`cs-${c.carpetaId}`} style={filaAviso}>
                  <span>La carpeta <strong>{c.nombre}</strong> no tiene entidad.</span>
                  <button className="auth-btn" style={botonAviso} onClick={() => resolverAviso(() => crearEntidadDesdeCarpeta(c.carpetaId), 'No se pudo crear la entidad.')}>
                    Crear entidad
                  </button>
                </div>
              ))}
            </div>
          )}
          {sync.entidadesSinCarpeta.length > 0 && (
            <div style={{ marginBottom: 6 }}>
              <div style={{ ...filaAviso, marginBottom: 6 }}>
                <strong>Entidades sin carpeta en Drive</strong>
                {sync.entidadesSinCarpeta.length > 1 && (
                  <button
                    className="btn-secondary"
                    style={botonAviso}
                    onClick={() =>
                      resolverAviso(async () => {
                        for (const e of sync.entidadesSinCarpeta) await crearCarpetaEntidad(e.entidadId);
                      }, 'No se pudieron crear todas las carpetas.')
                    }
                  >
                    Crear todas
                  </button>
                )}
              </div>
              {sync.entidadesSinCarpeta.map((e) => (
                <div key={`sc-${e.entidadId}`} style={filaAviso}>
                  <span><strong>{e.nombre}</strong> no tiene carpeta en Drive.</span>
                  <button className="auth-btn" style={botonAviso} onClick={() => resolverAviso(() => crearCarpetaEntidad(e.entidadId), 'No se pudo crear la carpeta.')}>
                    Crear carpeta
                  </button>
                </div>
              ))}
            </div>
          )}
          {sync.renombradas.map((r) => (
            <div key={`r-${r.entidadId}`} style={filaAviso}>
              <span>La carpeta de <strong>{r.nombreSistema}</strong> ahora se llama <strong>{r.nombreDrive}</strong> en Drive.</span>
              <button className="auth-btn" style={botonAviso} onClick={() => resolverAviso(() => usarNombreDeDrive(r.entidadId), 'No se pudo actualizar el nombre.')}>
                Actualizar nombre
              </button>
              <button className="btn-secondary" style={botonAviso} title="Devuelve la carpeta de Drive al nombre que tiene en el sistema" onClick={() => resolverAviso(() => usarNombreDelSistema(r.entidadId), 'No se pudo cambiar el nombre de la carpeta.')}>
                Mantener el del sistema
              </button>
            </div>
          ))}
          {sync.ausentes.map((a) => (
            <div key={`a-${a.entidadId}`} style={filaAviso}>
              <span>La carpeta de <strong>{a.nombre}</strong> ya no está en la carpeta de Contratación Pública en Drive.</span>
              <button className="auth-btn" style={botonAviso} onClick={() => resolverAviso(() => recrearCarpetaEntidad(a.entidadId), 'No se pudo crear la carpeta.')}>
                Volver a crearla
              </button>
            </div>
          ))}
          {sync.avisos.map((t) => (
            <div key={t} style={{ marginBottom: 4 }}>⚠ {t}</div>
          ))}
          </>)}
        </div>
      )}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o RUC..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={columnasElegibles}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} visibles={filtered.length} extra={delDashboard ? [{ id: 'dashboard', etiqueta: 'Del Dashboard', texto: delDashboard.que, onQuitar: quitarDelDashboard }] : []} />

      {ocultasPorFiltro.length > 0 && (
        <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 10, padding: '8px 14px', margin: '0 0 12px', fontSize: '0.85rem', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Con esa búsqueda hay además <strong>{textoOcultas}</strong>: los filtros de la tabla la{ocultasPorFiltro.length === 1 ? '' : 's'} esconden.</span>
          <button type="button" className="btn-secondary" style={{ padding: '4px 12px' }} onClick={() => cf.limpiar()}>Ver también</button>
        </div>
      )}

      {conDinero && !loading && (falloCifras ? (
        <p role="alert" className="ent-total">No se pudieron calcular las cifras del mes. Recarga la página para intentar de nuevo.</p>
      ) : delMes?.mes === mes && (
        <p className="ent-total" data-testid="ent-total">
          Lo que ves suma <b>{dinero(sumaValor)}</b> y <b>{sumaPuestos}</b> {sumaPuestos === 1 ? 'puesto' : 'puestos'} en {textoMes(mes)} (órdenes con servicio en el mes, igual que el Dashboard).
        </p>
      ))}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando entidades...</div>
        ) : entidades.length === 0 ? (
          <div className="empty-state">
            No hay entidades creadas: son los clientes (públicos o privados) a los que les prestamos servicio, y de ellas cuelgan los contratos y los documentos. {canCreate ? <>Haz clic en <strong>"+ Nueva Entidad"</strong> para registrar la primera.</> : 'Quien tiene permiso de escritura puede crear la primera.'}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className={`tasks-table resizable-table tabla-entidades tabla-entidades--cp${conCifras ? ' tabla-entidades--cifras' : ''}`} ref={tablaRef} data-fijas={columnPrefs.fijas} style={anchoMinimo ? { minWidth: anchoMinimo } : undefined}>
              <thead>
                <tr>
                  <th {...thProps('nombre')} style={conCifras ? { width: 184 } : undefined}>Nombre <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  {columnasVisibles.map((c) => (
                    <th key={c.key} {...thProps(c.key)} style={{ width: anchoDe(c.key) }}>{c.label} <ColumnFilter cf={cf} col={c.key} orden={ordenDe(c.key)} /></th>
                  ))}
                  {(!enOperaciones || puedeEscribir) && <th className="col-acciones col-acciones--iconos"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados
                    columnas={columnasVisibles.length + (!enOperaciones || puedeEscribir ? 2 : 1)}
                    mensaje="No hay entidades que coincidan con los filtros."
                    onLimpiar={hayFiltros ? limpiarTodo : undefined}
                  />
                )}
                {filas.map((e) => (
                  <tr key={e.id} onClick={enOperaciones ? undefined : () => navigate(`/contratacion-publica/entidades/${e.id}`)} style={enOperaciones ? undefined : { cursor: 'pointer' }}>
                    <td style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span className="truncate entidad-nombre-completo" style={{ minWidth: 0, opacity: e.archivada ? 0.6 : 1 }}>
                          <Building2 size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                          {/* El nombre abre la ficha (igual que la entidad en Contratos); no dispara el clic de la fila. */}
                          <EnlaceEntidad enLinea entidadId={e.id} nombre={e.nombre} />
                        </span>
                      </div>
                    </td>
                    {columnasVisibles.map((c) => (
                      c.key === COL_ESTADO ? (
                          <td key={c.key}>
                            {e.archivada ? (
                              <span className="ent-pastilla ent-pastilla--inactiva">Archivada</span>
                            ) : (
                              <span
                                className={`ent-pastilla ${e.estadoCalculado === 'ACTIVA' ? 'ent-pastilla--activa' : 'ent-pastilla--inactiva'}`}
                                title={e.estadoCalculado === 'ACTIVA' ? 'Tiene una orden o contrato vigente hoy (o activo por completar)' : 'Hoy no tiene ninguna orden ni contrato vigente'}
                              >
                                {e.estadoCalculado === 'ACTIVA' ? 'Activa' : 'Inactiva'}
                              </span>
                            )}
                          </td>
                      ) : c.key === COL_TIPO ? (
                          <td key={c.key} style={{ opacity: e.archivada ? 0.6 : 1 }}>
                            <ChipTipoEntidad tipo={e.tipo} />
                          </td>
                      ) : c.key === COL_VALOR_MES || c.key === COL_PUESTOS ? (
                          <td key={c.key} style={{ opacity: e.archivada ? 0.6 : 1, fontVariantNumeric: 'tabular-nums' }}>
                            {(() => { const v = cifraDe(e, c.key); return v === null ? <span title="Sin órdenes con servicio en el mes">—</span> : c.key === COL_VALOR_MES ? dinero(v) : v; })()}
                          </td>
                      ) : (
                        <td key={c.key} style={{ opacity: e.archivada ? 0.6 : 1 }}>{c.key === COL_RUC ? <span className="ent-celda-ruc">{problemaRuc(e) && <span title={problemaRuc(e)!} aria-label={problemaRuc(e)!} data-testid="ruc-con-problema" style={{ color: '#b7791f', marginRight: 5, verticalAlign: 'middle', display: 'inline-flex' }}><AlertTriangle size={14} /></span>}{valorDeColumna(e, c.key) || '—'}</span> : c.key === COL_SECTOR || c.key === COL_PROVINCIA ? <span className="ent-celda-nowrap">{valorDeColumna(e, c.key) || '—'}</span> : <span className="truncate">{valorDeColumna(e, c.key) || '—'}</span>}</td>
                      )
                    ))}
                    {(!enOperaciones || puedeEscribir) && <td className="col-acciones col-acciones--iconos" onClick={(ev) => ev.stopPropagation()}>
                      <div className="acciones-iconos">
                        {enOperaciones ? null : e.driveFolderId ? (
                          <a
                            className="btn-secondary icon-btn"
                            href={`https://drive.google.com/drive/folders/${e.driveFolderId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir carpeta en Drive"
                            aria-label="Abrir carpeta en Drive"
                          >
                            <FolderOpen size={16} />
                          </a>
                        ) : (
                          <button type="button" className="btn-secondary icon-btn" disabled title="Esta entidad no tiene carpeta en Drive" aria-label="Sin carpeta en Drive">
                            <FolderOpen size={16} />
                          </button>
                        )}
                        {puedeEscribir && (
                          <>
                            <button type="button" className="btn-secondary icon-btn" title="Editar" aria-label="Editar" onClick={() => setModal({ entidad: e })}>
                              <Pencil size={16} />
                            </button>
                            {e.archivada && (
                              <button type="button" className="btn-secondary icon-btn" title="Reactivar (volver a mostrarla)" aria-label="Reactivar" onClick={() => reactivar(e)}>
                                <ArchiveRestore size={16} />
                              </button>
                            )}
                            <button type="button" className="btn-secondary icon-btn icon-btn--eliminar" title="Eliminar (o archivar)" aria-label="Eliminar" onClick={() => setEliminando(e)}>
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {eliminando && (
        <EliminarEntidadModal
          entidadId={eliminando.id}
          nombre={eliminando.nombre}
          archivada={eliminando.archivada}
          puedeEliminar={!enOperaciones}
          onClose={() => setEliminando(null)}
          onArchivada={terminoQuitar}
          onEliminada={terminoQuitar}
        />
      )}

      {modal && <EntidadFormModal entidad={modal.entidad} onClose={() => setModal(null)} onSaved={guardada} />}
    </div>
  );
}
