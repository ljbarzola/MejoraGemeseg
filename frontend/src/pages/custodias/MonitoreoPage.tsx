import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { Check, Copy, Phone, Play, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import SoloAdminDialog from '../../components/common/SoloAdminDialog';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import CustodiaDetalleModal from '../../components/custodias/CustodiaDetalleModal';
import AtenderGrupoModal from '../../components/custodias/monitoreo/AtenderGrupoModal';
import { agruparAlertas, type GrupoAlerta } from '../../components/custodias/monitoreo/agruparAlertas';
import MapaMonitoreo from '../../components/custodias/MapaMonitoreo';
import { getCustodia, updateCustodiaEstado } from '../../services/custodia.service';
import { getPorSalir, type PorSalirRespuesta, type ViajePorSalir } from '../../services/custodiaCobro.service';
import { mensajeDeError } from '../../components/custodias/ClienteSelect';
import { ahoraServidor, alarmasAbiertas, reactivarAlarma, refrescarMonitoreo, registrarLecturaMonitoreo, useMonitoreo } from '../../services/monitoreo.store';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { usePermissions } from '../../hooks/usePermissions';
import { useConsolaCustodias } from '../../hooks/useConsolaCustodias';
import { desbloquearSonido, probarSonido, useEstadoSonido } from '../../utils/alertaSonora';
import { fechaHoraEC, horaEC, telefonoLlamable } from '../../utils/formatoCampo';
import {
  COLOR_ESTADO_MARCACION, ETIQUETA_ESTADO_MARCACION, avisoPermiso, duracionCorta, estadoDeMarcacion, haceDeIso, minutosSegundos,
  type EstadoMarcacion,
} from '../../utils/monitoreoCustodias';
import { ETIQUETA_ALERTA, type ViajeMonitoreo } from '../../types/custodiaSeguimiento';
import '../../styles/custodiaMonitoreo.css';
import '../../components/custodias/listas/listas.css';
import CustodiasComoFunciona from '../../components/custodias/CustodiasComoFunciona';

interface FilaMonitoreo extends ViajeMonitoreo {
  estadoMarcacion: EstadoMarcacion;
  segundos: number | null;
}

/**
 * Fase 2 (2026-12-15): UNA sola tabla con dos grupos, «Por salir» y «En camino» (pedido de Leidy: no una tabla aparte).
 * Por salir = «Listo para salir» con la salida programada en los próximos N min o ya pasada sin iniciar.
 */
type EstadoSalida = 'POR_SALIR' | 'HORA_PASADA' | 'SIN_INICIAR';
type EstadoVista = EstadoMarcacion | EstadoSalida;
interface FilaVista {
  etapa: 'POR_SALIR' | 'EN_CAMINO';
  custodiaId: number;
  numeroGuia: string;
  cliente: string;
  custodioNombre: string | null;
  custodioTelefono: string | null;
  placa: string;
  patrulla: string;
  estado: EstadoVista;
  /** Para ordenar: segundos a la próxima marcación (en camino) o a la salida (por salir). */
  segundos: number | null;
  camino?: FilaMonitoreo;
  salir?: ViajePorSalir & { minutosParaSalir: number };
}
const ETIQUETA_ESTADO: Record<EstadoVista, string> = {
  ...ETIQUETA_ESTADO_MARCACION,
  POR_SALIR: 'Por salir',
  HORA_PASADA: 'Hora pasada',
  SIN_INICIAR: 'Sin iniciar',
};
const COLOR_SALIDA: Record<EstadoSalida, { color: string; fondo: string }> = {
  POR_SALIR: { color: '#975a16', fondo: '#fefcbf' },
  HORA_PASADA: { color: '#9c4221', fondo: '#feebc8' },
  SIN_INICIAR: { color: '#ffffff', fondo: '#c53030' },
};
function estadoSalida(v: ViajePorSalir & { minutosParaSalir: number }): EstadoSalida {
  if (v.alertaAbierta) return 'SIN_INICIAR';
  return v.minutosParaSalir > 0 ? 'POR_SALIR' : 'HORA_PASADA';
}
const textoTiempo = (m: number) => (m > 0 ? `en ${duracionCorta(m)}` : m === 0 ? 'es ahora' : `hace ${duracionCorta(-m)}`);

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'cliente', label: 'Cliente' },
  { key: 'custodio', label: 'Custodio' },
  { key: 'ultima', label: 'Última marcación' },
  { key: 'proxima', label: 'Próxima marcación' },
  { key: 'estado', label: 'Estado' },
  { key: 'ubicacion', label: 'Ubicación' },
  { key: 'llamar', label: 'Llamar' },
];
/** Títulos cortos de la cabecera (el nombre completo va en el selector «Columnas» y en los filtros). */
const TITULO_CORTO: Record<string, string> = { ultima: 'Última', proxima: 'Próxima' };
// «Ubicación» va oculta de entrada (se activa en «Columnas»): con todas la tabla medía ~1170 px y a 1440 px se cortaba «Llamar» (2026-12-22).
const COLUMNAS_POR_DEFECTO = COLUMNAS.map((c) => c.key).filter((k) => k !== 'ubicacion');
const ANCHO: Record<string, number> = { cliente: 150, custodio: 160, ultima: 150, proxima: 165, estado: 135, ubicacion: 140, llamar: 120 };
const ORDEN_ESTADO: Record<EstadoVista, number> = { SIN_INICIAR: 0, ALARMA: 0, HORA_PASADA: 1, ATRASADO: 1, POR_SALIR: 2, AL_DIA: 2 };

/** Teléfono del custodio: «Llamar» abre la llamada (`tel:`) y el número se puede copiar. */
function LlamarCustodio({ telefono }: { telefono: string | null }) {
  const [copiado, setCopiado] = useState(false);
  const temporizador = useRef<number | null>(null);
  useEffect(() => () => { if (temporizador.current !== null) window.clearTimeout(temporizador.current); }, []);
  if (!telefono) return <span style={{ color: '#a0aec0', fontSize: '0.8rem' }}>Sin teléfono</span>;

  async function copiar() {
    try {
      await navigator.clipboard.writeText(telefono!);
    } catch {
      // Sin permiso del portapapeles: se deja el número seleccionado para copiarlo a mano.
      const sel = window.getSelection();
      const el = document.getElementById(`tel-${telefonoLlamable(telefono!)}`);
      if (sel && el) { const r = document.createRange(); r.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(r); }
      return;
    }
    setCopiado(true);
    if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => setCopiado(false), 1800);
  }

  return (
    <div className="monitoreo-llamar" onClick={(e) => e.stopPropagation()}>
      <div className="monitoreo-llamar-fila">
        <a className="btn-secondary monitoreo-llamar-btn" href={`tel:${telefonoLlamable(telefono)}`} title="Llamar al custodio" aria-label={`Llamar al custodio al ${telefono}`}>
          <Phone size={13} aria-hidden="true" /> Llamar
        </a>
        <button type="button" className="btn-secondary icon-btn monitoreo-copiar" onClick={copiar} title={copiado ? 'Copiado' : 'Copiar el número'} aria-label="Copiar el número">
          {copiado ? <Check size={13} color="#2f855a" /> : <Copy size={13} />}
        </button>
      </div>
      <span id={`tel-${telefonoLlamable(telefono)}`} className="monitoreo-telefono">{telefono}</span>
    </div>
  );
}

function EtiquetaEstado({ estado }: { estado: EstadoVista }) {
  const c = estado in COLOR_SALIDA ? COLOR_SALIDA[estado as EstadoSalida] : COLOR_ESTADO_MARCACION[estado as EstadoMarcacion];
  return (
    <span className={`status-badge${estado === 'ALARMA' || estado === 'SIN_INICIAR' ? ' monitoreo-chip-alarma' : ''}`} style={{ background: c.fondo, color: c.color }}>
      {ETIQUETA_ESTADO[estado]}
    </span>
  );
}

/**
 * Custodias › Monitoreo (`/custodias/monitoreo`): en UNA tabla, los viajes «Por salir» (con «Iniciar ahora») y los «En camino» con
 * su cuenta regresiva a la próxima marcación,
 * el mapa de su última ubicación y las alertas abiertas. Se actualiza solo cada 15 s mientras la pestaña está a la
 * vista; la cuenta regresiva corre cada segundo contra la hora del servidor. La alarma sonora la pone
 * `MonitoreoGlobal` (en cualquier pantalla), no esta página.
 */
export default function MonitoreoPage() {
  const { canWrite, canView } = usePermissions();
  const puedeEscribir = canWrite('CUSTODIAS');
  // M-086: la consola (Ver + perfil «Consola») atiende alertas aunque no pueda editar viajes.
  const esConsola = useConsolaCustodias(canView('CUSTODIAS') && !puedeEscribir);
  const { datos, recibidoEn, error, cargando, silenciadaHasta } = useMonitoreo();
  const sonido = useEstadoSonido();
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  // La tabla se desplaza por dentro (ventana con altura propia): se avisa cuando quedan viajes por ver más abajo.
  const envolturaRef = useRef<HTMLDivElement>(null);
  const [hayMasAbajo, setHayMasAbajo] = useState(false);
  useEffect(() => {
    const el = envolturaRef.current;
    if (!el) { setHayMasAbajo(false); return; }
    const medir = () => setHayMasAbajo(el.scrollHeight > el.clientHeight + 6 && el.scrollTop + el.clientHeight < el.scrollHeight - 6);
    medir();
    el.addEventListener('scroll', medir);
    const t = window.setInterval(medir, 1500);
    return () => { el.removeEventListener('scroll', medir); window.clearInterval(t); };
  });
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<Parameters<typeof CustodiaDetalleModal>[0]['custodia']>(null);
  const [errorDetalle, setErrorDetalle] = useState('');
  const [atendiendo, setAtendiendo] = useState<GrupoAlerta | null>(null);
  const [sinPermiso, setSinPermiso] = useState(false);
  const [sonidoAviso, setSonidoAviso] = useState('');
  const [actualizando, setActualizando] = useState(false);
  // «Por salir» (Fase 2): se lee con el mismo ritmo que el monitoreo, solo con la pestaña a la vista.
  const [porSalir, setPorSalir] = useState<PorSalirRespuesta | null>(null);
  const [errorPorSalir, setErrorPorSalir] = useState(false);
  const [aIniciar, setAIniciar] = useState<ViajePorSalir | null>(null);
  const [iniciando, setIniciando] = useState(false);
  const [errorInicio, setErrorInicio] = useState('');
  const cargarPorSalir = useCallback(() => {
    getPorSalir().then((d) => { setPorSalir(d); setErrorPorSalir(false); }).catch(() => setErrorPorSalir(true));
  }, []);
  useEffect(() => {
    cargarPorSalir();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') cargarPorSalir(); }, 15_000);
    return () => window.clearInterval(t);
  }, [cargarPorSalir]);

  // Lectura cada 15 s (la alarma global pide cada 30 s; mientras esta pantalla está abierta manda la más rápida).
  useEffect(() => registrarLecturaMonitoreo(15_000), []);

  // La cuenta regresiva corre cada segundo.
  const [, setSegundo] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setSegundo((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const ahoraMs = ahoraServidor();
  // Para el mapa: la hora del servidor en el momento de la lectura (no cambia cada segundo, así el mapa no se redibuja).
  const ahoraLectura = datos ? Date.parse(datos.ahora) : 0;

  const filas = useMemo<FilaVista[]>(() => {
    const enCamino: FilaVista[] = (datos?.viajes ?? []).map((v) => {
      const e = estadoDeMarcacion(v, ahoraMs);
      const camino = { ...v, estadoMarcacion: e.estado, segundos: e.segundos };
      return {
        etapa: 'EN_CAMINO', custodiaId: v.custodiaId, numeroGuia: v.numeroGuia, cliente: v.cliente, custodioNombre: v.custodioNombre,
        custodioTelefono: v.custodioTelefono, placa: v.placa, patrulla: v.patrulla, estado: e.estado, segundos: e.segundos, camino,
      };
    });
    // Los minutos para salir se cuentan con la hora del servidor (no con el reloj de la oficina).
    const porSalirFilas: FilaVista[] = (porSalir?.viajes ?? [])
      .filter((v) => !enCamino.some((c) => c.custodiaId === v.custodiaId))
      .map((v) => {
        const minutosParaSalir = Math.round((Date.parse(v.programadaEn) - ahoraMs) / 60_000);
        const salir = { ...v, minutosParaSalir };
        return {
          etapa: 'POR_SALIR', custodiaId: v.custodiaId, numeroGuia: v.numeroGuia, cliente: v.cliente, custodioNombre: v.custodioNombre ?? null,
          custodioTelefono: v.custodioTelefono ?? null, placa: v.placa, patrulla: '', estado: estadoSalida(salir), segundos: minutosParaSalir * 60, salir,
        };
      });
    // Lo urgente primero: alarma / sin iniciar, atrasado / hora pasada y, dentro de cada uno, lo que antes vence.
    return [...porSalirFilas, ...enCamino].sort((a, b) =>
      ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado] || (a.segundos ?? Infinity) - (b.segundos ?? Infinity));
    // `ahoraMs` cambia cada segundo a propósito: es lo que hace correr la cuenta regresiva.
  }, [datos, porSalir, ahoraMs]);

  const columnPrefs = useColumnPreferences('custodias-monitoreo', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('custodias-monitoreo', ['guia', ...visibles]);

  const cf = useColumnFilters<FilaVista>(filas, [
    { key: 'guia', etiqueta: 'Guía', tipo: 'texto', getValue: (v) => v.numeroGuia },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', vacio: 'Sin cliente', getValues: (v) => v.cliente },
    { key: 'custodio', etiqueta: 'Custodio', tipo: 'valores', vacio: 'Sin custodio a cargo', getValues: (v) => v.custodioNombre },
    { key: 'ultima', etiqueta: 'Última marcación', tipo: 'fecha', getValue: (v) => v.camino?.ultimaMarcacion?.ocurridoEn },
    { key: 'proxima', etiqueta: 'Próxima marcación o salida', tipo: 'fecha', getValue: (v) => v.camino?.proximaMarcacionEn ?? v.salir?.programadaEn },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['SIN_INICIAR', 'HORA_PASADA', 'POR_SALIR', 'ALARMA', 'ATRASADO', 'AL_DIA'],
      getValues: (v) => ({ valor: v.estado, etiqueta: ETIQUETA_ESTADO[v.estado] }),
    },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  const filasVisibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return cf.filas;
    return cf.filas.filter((v) => [v.numeroGuia, v.cliente, v.custodioNombre, v.placa, v.patrulla].filter(Boolean).join(' ').toLowerCase().includes(q));
  }, [cf.filas, busqueda]);

  async function abrirDetalle(id: number) {
    setErrorDetalle('');
    try {
      setDetalle(await getCustodia(id));
    } catch {
      setErrorDetalle('No se pudo abrir el viaje. Inténtalo de nuevo.');
    }
  }

  async function actualizar() {
    setActualizando(true);
    cargarPorSalir();
    await refrescarMonitoreo();
    setActualizando(false);
  }

  async function iniciar() {
    if (!aIniciar) return;
    setIniciando(true);
    setErrorInicio('');
    try {
      await updateCustodiaEstado(aIniciar.custodiaId, 'EN_CAMINO');
      setAIniciar(null);
      await actualizar();
    } catch (e) {
      setAIniciar(null);
      setErrorInicio(mensajeDeError(e, 'No se pudo iniciar el viaje. Inténtalo de nuevo.'));
    } finally {
      setIniciando(false);
    }
  }

  async function probar() {
    setSonidoAviso('');
    const ok = await probarSonido();
    if (!ok) setSonidoAviso('El navegador no deja sonar todavía. Haz clic en cualquier parte de la página e inténtalo de nuevo.');
  }

  const atender = (a: GrupoAlerta) => (puedeEscribir || esConsola ? setAtendiendo(a) : setSinPermiso(true));
  const alertas = datos?.alertas ?? [];
  // Los reavisos de la misma marcación perdida salen en UNA fila (ver `agruparAlertas`).
  const grupos = useMemo(() => agruparAlertas(datos?.alertas ?? []), [datos]);
  // En esta pantalla no hay aviso rojo (las alarmas ya están aquí), pero el estado de la sirena sí se explica.
  const hayAlarmas = alarmasAbiertas(datos).length > 0;
  const silenciada = silenciadaHasta > Date.now();
  const sinDatos = !datos;

  /** Celdas de un viaje POR SALIR (aún no tiene marcaciones ni ubicación). */
  const celdaPorSalir = (k: string, f: FilaVista) => {
    const v = f.salir!;
    switch (k) {
      case 'cliente': return <span className="monitoreo-envuelve" title={v.cliente || undefined}>{v.cliente || '—'}</span>;
      case 'custodio': return <span className="monitoreo-envuelve" title={f.custodioNombre ?? undefined}>{f.custodioNombre ?? '—'}</span>;
      case 'ultima': return <span style={{ color: '#a0aec0' }}>Aún no sale</span>;
      case 'proxima':
        return (
          <div className="monitoreo-celda-doble">
            <span><strong>Sale {horaEC(v.programadaEn)}</strong></span>
            <span style={{ color: v.minutosParaSalir < 0 ? '#c53030' : '#718096', fontWeight: v.minutosParaSalir < 0 ? 600 : 400 }}>{textoTiempo(v.minutosParaSalir)}</span>
          </div>
        );
      case 'estado':
        return (
          <div className="monitoreo-estado-salir">
            <EtiquetaEstado estado={f.estado} />
            {puedeEscribir && (
              <button type="button" className="btn-secondary monitoreo-iniciar" onClick={(e) => { e.stopPropagation(); setAIniciar(v); }}
                title="Marca el viaje «En camino» ahora y empieza su seguimiento">
                <Play size={12} aria-hidden="true" /> Iniciar ahora
              </button>
            )}
          </div>
        );
      case 'ubicacion':
        return v.conFoto
          ? <span style={{ color: '#276749' }}>Foto de salida subida: arranca sola a la hora</span>
          : <span style={{ color: '#a0aec0' }}>Sin foto de salida</span>;
      case 'llamar': return <LlamarCustodio telefono={f.custodioTelefono} />;
      default: return null;
    }
  };

  const celda = (k: string, f: FilaVista) => {
    if (f.etapa === 'POR_SALIR') return celdaPorSalir(k, f);
    const v = f.camino!;
    switch (k) {
      case 'cliente': return <span className="monitoreo-envuelve" title={v.cliente || undefined}>{v.cliente || '—'}</span>;
      case 'custodio': return <span className="monitoreo-envuelve" title={v.custodioNombre ?? undefined}>{v.custodioNombre ?? '—'}</span>;
      case 'ultima':
        return v.ultimaMarcacion ? (
          <div className="monitoreo-celda-doble">
            <span><strong>{horaEC(v.ultimaMarcacion.ocurridoEn)}</strong> · {haceDeIso(v.ultimaMarcacion.ocurridoEn, ahoraMs)}</span>
            <span style={{ color: v.ultimaMarcacion.intacta ? '#276749' : '#c53030', fontWeight: v.ultimaMarcacion.intacta ? 400 : 700 }}>
              {v.ultimaMarcacion.intacta ? 'Carga intacta' : 'Carga NO intacta'}
            </span>
          </div>
        ) : <span style={{ color: '#a0aec0' }}>Aún no marcó</span>;
      case 'proxima':
        if (v.segundos === null) return <span style={{ color: '#a0aec0' }}>—</span>;
        return (
          <div className="monitoreo-celda-doble">
            <span className="monitoreo-cuenta">{v.segundos >= 0 ? minutosSegundos(v.segundos) : `-${minutosSegundos(v.segundos)}`}</span>
            <span style={{ color: '#718096' }}>{v.segundos >= 0 ? 'Próxima en' : 'Atrasada'} · cada {v.intervaloMin} min</span>
            {v.segundos < 0 && v.proximaMarcacionEn && (
              <span className="monitoreo-tolerancia">
                {v.estadoMarcacion === 'ALARMA'
                  ? `Alerta desde ${horaEC(new Date(Date.parse(v.proximaMarcacionEn) + v.toleranciaMin * 60_000).toISOString())}`
                  : `Alerta a las ${horaEC(new Date(Date.parse(v.proximaMarcacionEn) + v.toleranciaMin * 60_000).toISOString())} (${v.toleranciaMin} min de tolerancia)`}
              </span>
            )}
          </div>
        );
      case 'estado': return <EtiquetaEstado estado={v.estadoMarcacion} />;
      case 'ubicacion': {
        const permiso = avisoPermiso(v.permisoUbicacion);
        const sena = v.ultimaSenalEn ? Date.parse(v.ultimaSenalEn) : NaN;
        const viejaSenal = !Number.isNaN(sena) && ahoraMs - sena > 10 * 60_000;
        return (
          <div className="monitoreo-celda-doble">
            {v.ultimaUbicacion
              ? <span>Ubicación {haceDeIso(v.ultimaUbicacion.tomadaEn, ahoraMs)}</span>
              : <span style={{ color: '#a0aec0' }}>Sin ubicación todavía</span>}
            <span style={{ color: viejaSenal ? '#b7791f' : '#718096' }}>
              {v.ultimaSenalEn ? `Señal ${haceDeIso(v.ultimaSenalEn, ahoraMs)}` : 'Sin señal del celular'}
              {typeof v.bateria === 'number' ? ` · batería ${Math.round(v.bateria)} %` : ''}
            </span>
            {permiso && <span style={{ color: '#c53030', fontWeight: 600 }}>{permiso}</span>}
          </div>
        );
      }
      case 'llamar': return <LlamarCustodio telefono={v.custodioTelefono} />;
      default: return null;
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Custodias"
        title="Monitoreo"
        description="Los viajes por salir (inícialos aquí) y los que van en camino: cuánto falta para su próxima marcación, dónde fue su última ubicación y las alertas abiertas. Se actualiza solo."
        actions={(
          <>
            <CustodiasComoFunciona pantalla="monitoreo" />
            <button type="button" className="btn-secondary" onClick={probar} title="Hace sonar la sirena un momento, para comprobar que se oye">
              <Volume2 size={16} /> Probar sonido
            </button>
            <button type="button" className="btn-secondary" onClick={actualizar} disabled={actualizando}>
              <RefreshCw size={16} className={actualizando ? 'spin' : undefined} /> Actualizar
            </button>
          </>
        )}
      />

      <ErrorBanner mensaje={sinDatos && error ? 'No se pudo cargar el monitoreo. Se reintenta solo; también puedes pulsar «Actualizar».' : errorInicio || errorDetalle} />
      {hayAlarmas && sonido === 'bloqueada' && !silenciada && (
        <p className="monitoreo-nota-sonido" role="status">
          El navegador tiene bloqueada la sirena de las alarmas.{' '}
          <button type="button" className="monitoreo-enlace-btn" onClick={desbloquearSonido}>Activar el sonido</button>
        </p>
      )}
      {hayAlarmas && silenciada && (
        <p className="monitoreo-nota-sonido" role="status">
          <VolumeX size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> Sirena silenciada hasta las {horaEC(new Date(silenciadaHasta).toISOString())}.{' '}
          <button type="button" className="monitoreo-enlace-btn" onClick={reactivarAlarma}>Reactivar</button>
        </p>
      )}
      {sonidoAviso && <p className="monitoreo-nota-sonido" role="status">{sonidoAviso}</p>}
      {!sinDatos && error && (
        <p className="monitoreo-nota-sonido" role="status">
          No se pudo actualizar: se muestra lo último que llegó a las {horaEC(new Date(recibidoEn).toISOString())}.
        </p>
      )}

      {errorPorSalir && (
        <p className="monitoreo-nota-sonido" role="status">No se pudo leer qué viajes están por salir. Se reintenta solo.</p>
      )}

      <div className="filter-bar cus-barra" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Ej: GEM-0042, Bananera del Sur o Juan Pérez"
            aria-label="Buscar viaje"
            style={{ flex: '1 1 200px', minWidth: 160, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem', boxSizing: 'border-box' }}
          />
        </div>
        <div className="filter-bar-actions">
          <span className="monitoreo-actualizado" title="Última lectura del servidor">
            {datos ? `Actualizado ${horaEC(datos.ahora)}` : 'Cargando…'}
          </span>
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Guía"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <FiltrarOrdenarMovil cf={cf} resultados={filasVisibles.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {hayMasAbajo && (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center', padding: '6px 10px', marginBottom: 8, background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 8, fontSize: '0.82rem', color: '#2c5282' }}>
            Hay más viajes abajo: la tabla se desplaza por dentro.
            <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: '0.78rem' }} onClick={() => envolturaRef.current?.scrollTo({ top: envolturaRef.current.scrollHeight, behavior: 'smooth' })}>Ver el final</button>
          </div>
        )}
        {sinDatos && cargando ? (
          <div className="loading-state">Cargando el monitoreo...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">
            <div>No hay viajes por salir ni en camino ahora mismo. Un viaje aparece aquí {porSalir?.porSalirMin ?? 30} min antes de su hora de salida.</div>
          </div>
        ) : (
          <div className="tasks-table-wrapper" ref={envolturaRef}>
            <table className="tasks-table resizable-table monitoreo-tabla cus-lista" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 105 }}>Guía <ColumnFilter cf={cf} col="guia" orden={cf.ordenDe('guia')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>
                      <span title={COLUMNAS.find((c) => c.key === k)!.label}>{TITULO_CORTO[k] ?? COLUMNAS.find((c) => c.key === k)!.label}</span> <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filasVisibles.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 1} mensaje="No hay viajes que coincidan con la búsqueda o los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {(['POR_SALIR', 'EN_CAMINO'] as const).map((etapa) => {
                  const grupo = filasVisibles.filter((v) => v.etapa === etapa);
                  return [
                    <tr key={`grupo-${etapa}`} className="monitoreo-grupo">
                      <td colSpan={visibles.length + 1}>
                        {etapa === 'POR_SALIR' ? 'Por salir' : 'En camino'} ({grupo.length})
                        <span className="monitoreo-grupo-ayuda">
                          {etapa === 'POR_SALIR'
                            ? (grupo.length
                              ? `Salen en los próximos ${porSalir?.porSalirMin ?? 30} min o ya pasaron su hora. Inícialos con «Iniciar ahora»; a los ${porSalir?.sinIniciarMin ?? 10} min sin inicio ni foto suena «Custodia sin iniciar».`
                              : `Ninguno sale en los próximos ${porSalir?.porSalirMin ?? 30} min.`)
                            : (grupo.length ? 'Cuenta regresiva a la próxima marcación de cada viaje.' : 'Ningún viaje va en camino ahora.')}
                        </span>
                      </td>
                    </tr>,
                    ...grupo.map((v) => (
                      <tr
                        key={v.custodiaId}
                        className={`monitoreo-fila monitoreo-fila--${v.estado.toLowerCase().replace('_', '-')}${seleccionado === v.custodiaId ? ' monitoreo-fila--elegida' : ''}`}
                        onClick={() => setSeleccionado(v.custodiaId)}
                      >
                        <td data-col="guia">
                          <a href="#detalle" className="enlace-tabla" style={{ fontFamily: 'monospace', fontWeight: 600 }}
                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setSeleccionado(v.custodiaId); void abrirDetalle(v.custodiaId); }}>
                            {v.numeroGuia}
                          </a>
                        </td>
                        {visibles.map((k) => <td key={k} data-col={k} data-etiqueta={COLUMNAS.find((c) => c.key === k)?.label}>{celda(k, v)}</td>)}
                      </tr>
                    )),
                  ];
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(datos?.sinFirma ?? []).length > 0 && (
        <section className="admin-section monitoreo-bloque" aria-label="Llegaron sin firma del cliente" style={{ marginTop: 28, marginBottom: 16 }}>
          <h3 className="monitoreo-bloque-titulo">Llegaron sin firma del cliente ({datos!.sinFirma!.length})</h3>
          <p style={{ margin: '0 0 8px', fontSize: 13, color: '#718096' }}>El custodio cerró la llegada con un motivo porque el cliente no firmó (últimas 48 h). Revísalo con el cliente si hace falta.</p>
          <ul className="monitoreo-alertas">
            {datos!.sinFirma!.map((f) => (
              <li key={f.custodiaId} className="monitoreo-alerta monitoreo-alerta--aviso">
                <div className="monitoreo-alerta-texto">
                  <div className="monitoreo-alerta-cab">
                    <a href="#detalle" className="enlace-tabla" style={{ fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}
                      onClick={(e) => { e.preventDefault(); void abrirDetalle(f.custodiaId); }}>{f.numeroGuia}</a>
                    <span>{f.cliente || 'Sin cliente'}</span>
                    <span style={{ color: '#718096' }}>llegó {horaEC(f.llegoEn)}</span>
                  </div>
                  <div style={{ fontSize: 13, overflowWrap: 'anywhere' }}>Motivo: {f.motivo}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="monitoreo-inferior">
        <section className="admin-section monitoreo-bloque" aria-label="Mapa de ubicaciones">
          <h3 className="monitoreo-bloque-titulo">Última ubicación de cada viaje</h3>
          <MapaMonitoreo
            viajes={datos?.viajes ?? []}
            alertas={alertas}
            ahoraMs={ahoraLectura || ahoraMs}
            seleccionado={seleccionado}
            alElegir={setSeleccionado}
          />
        </section>

        <section className="admin-section monitoreo-bloque" aria-label="Alertas abiertas">
          <h3 className="monitoreo-bloque-titulo">Alertas abiertas ({grupos.length})</h3>
          {grupos.length === 0 ? (
            <div className="empty-state"><div>No hay alertas abiertas. Todo en orden.</div></div>
          ) : (
            <ul className="monitoreo-alertas">
              {grupos.map((g) => {
                const a = g.principal;
                return (
                <li key={g.clave} className={`monitoreo-alerta monitoreo-alerta--${a.severidad.toLowerCase()}`}>
                  <div className="monitoreo-alerta-texto">
                    <div className="monitoreo-alerta-cab">
                      <strong style={{ fontFamily: 'monospace' }}>{a.numeroGuia}</strong>
                      <span className={`status-badge ${a.severidad === 'ALARMA' ? 'monitoreo-badge-alarma' : 'monitoreo-badge-aviso'}`}>
                        {a.severidad === 'ALARMA' ? 'Alarma' : 'Aviso'}
                      </span>
                    </div>
                    <div>{ETIQUETA_ALERTA[a.tipo]}: {a.texto}</div>
                    <small title={fechaHoraEC(a.creadaEn)}>
                      {g.cantidad > 1 ? `avisado ${g.cantidad} veces · último ${haceDeIso(a.creadaEn, ahoraMs)}` : haceDeIso(a.creadaEn, ahoraMs)}
                    </small>
                  </div>
                  <button type="button" className="btn-secondary" onClick={() => atender(g)}>Atendido</button>
                </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <CustodiaDetalleModal custodia={detalle} onClose={() => setDetalle(null)} puedeEnviar={puedeEscribir} />
      {atendiendo && <AtenderGrupoModal grupo={atendiendo} onClose={() => setAtendiendo(null)} />}
      {aIniciar && (
        <ConfirmDialog
          title="Iniciar el viaje"
          message={`¿Marcar ${aIniciar.numeroGuia} como «En camino» ahora? Empieza su seguimiento y la salida real queda a esta hora; la hora programada (${horaEC(aIniciar.programadaEn)}) se conserva para el cobro.`}
          confirmLabel={iniciando ? 'Iniciando…' : 'Iniciar ahora'}
          onConfirm={iniciar}
          onCancel={() => !iniciando && setAIniciar(null)}
        />
      )}
      {sinPermiso && <SoloAdminDialog accion="atienda esta alerta por ti (o te marque como consola en Custodias → Configuración)" onClose={() => setSinPermiso(false)} />}
    </div>
  );
}
