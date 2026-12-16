import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Phone, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import SoloAdminDialog from '../../components/common/SoloAdminDialog';
import CustodiaDetalleModal from '../../components/custodias/CustodiaDetalleModal';
import AtenderGrupoModal from '../../components/custodias/monitoreo/AtenderGrupoModal';
import { agruparAlertas, type GrupoAlerta } from '../../components/custodias/monitoreo/agruparAlertas';
import MapaMonitoreo from '../../components/custodias/MapaMonitoreo';
import { getCustodia } from '../../services/custodia.service';
import { ahoraServidor, alarmasAbiertas, reactivarAlarma, refrescarMonitoreo, registrarLecturaMonitoreo, useMonitoreo } from '../../services/monitoreo.store';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { usePermissions } from '../../hooks/usePermissions';
import { useConsolaCustodias } from '../../hooks/useConsolaCustodias';
import { desbloquearSonido, probarSonido, useEstadoSonido } from '../../utils/alertaSonora';
import { fechaHoraEC, horaEC, telefonoLlamable } from '../../utils/formatoCampo';
import {
  COLOR_ESTADO_MARCACION, ETIQUETA_ESTADO_MARCACION, avisoPermiso, estadoDeMarcacion, haceDeIso, minutosSegundos,
  type EstadoMarcacion,
} from '../../utils/monitoreoCustodias';
import { ETIQUETA_ALERTA, type ViajeMonitoreo } from '../../types/custodiaSeguimiento';
import '../../styles/custodiaMonitoreo.css';
import CustodiasComoFunciona from '../../components/custodias/CustodiasComoFunciona';

interface FilaMonitoreo extends ViajeMonitoreo {
  estadoMarcacion: EstadoMarcacion;
  segundos: number | null;
}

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
const COLUMNAS_POR_DEFECTO = COLUMNAS.map((c) => c.key);
const ANCHO: Record<string, number> = { cliente: 160, custodio: 170, ultima: 160, proxima: 175, estado: 135, ubicacion: 140, llamar: 120 };
const ORDEN_ESTADO: Record<EstadoMarcacion, number> = { ALARMA: 0, ATRASADO: 1, AL_DIA: 2 };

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

function EtiquetaEstado({ estado }: { estado: EstadoMarcacion }) {
  const c = COLOR_ESTADO_MARCACION[estado];
  return (
    <span className={`status-badge${estado === 'ALARMA' ? ' monitoreo-chip-alarma' : ''}`} style={{ background: c.fondo, color: c.color }}>
      {ETIQUETA_ESTADO_MARCACION[estado]}
    </span>
  );
}

/**
 * Custodias › Monitoreo (`/custodias/monitoreo`): los viajes en camino con su cuenta regresiva a la próxima marcación,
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
  const [busqueda, setBusqueda] = useState('');
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<Parameters<typeof CustodiaDetalleModal>[0]['custodia']>(null);
  const [errorDetalle, setErrorDetalle] = useState('');
  const [atendiendo, setAtendiendo] = useState<GrupoAlerta | null>(null);
  const [sinPermiso, setSinPermiso] = useState(false);
  const [sonidoAviso, setSonidoAviso] = useState('');
  const [actualizando, setActualizando] = useState(false);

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

  const filas = useMemo<FilaMonitoreo[]>(() => {
    const lista = (datos?.viajes ?? []).map((v) => {
      const e = estadoDeMarcacion(v, ahoraMs);
      return { ...v, estadoMarcacion: e.estado, segundos: e.segundos };
    });
    // Lo urgente primero: alarma, atrasado y, dentro de cada uno, lo que antes vence.
    return lista.sort((a, b) =>
      ORDEN_ESTADO[a.estadoMarcacion] - ORDEN_ESTADO[b.estadoMarcacion] || (a.segundos ?? Infinity) - (b.segundos ?? Infinity));
    // `ahoraMs` cambia cada segundo a propósito: es lo que hace correr la cuenta regresiva.
  }, [datos, ahoraMs]);

  const columnPrefs = useColumnPreferences('custodias-monitoreo', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('custodias-monitoreo', ['guia', ...visibles]);

  const cf = useColumnFilters<FilaMonitoreo>(filas, [
    { key: 'guia', etiqueta: 'Guía', tipo: 'texto', getValue: (v) => v.numeroGuia },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', vacio: 'Sin cliente', getValues: (v) => v.cliente },
    { key: 'custodio', etiqueta: 'Custodio', tipo: 'valores', vacio: 'Sin custodio a cargo', getValues: (v) => v.custodioNombre },
    { key: 'ultima', etiqueta: 'Última marcación', tipo: 'fecha', getValue: (v) => v.ultimaMarcacion?.ocurridoEn },
    { key: 'proxima', etiqueta: 'Próxima marcación', tipo: 'fecha', getValue: (v) => v.proximaMarcacionEn },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ALARMA', 'ATRASADO', 'AL_DIA'],
      getValues: (v) => ({ valor: v.estadoMarcacion, etiqueta: ETIQUETA_ESTADO_MARCACION[v.estadoMarcacion] }),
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
    await refrescarMonitoreo();
    setActualizando(false);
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

  const celda = (k: string, v: FilaMonitoreo) => {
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
        description="Los viajes que van en camino: cuánto falta para su próxima marcación, dónde fue su última ubicación y las alertas que siguen abiertas. Se actualiza solo."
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

      <ErrorBanner mensaje={sinDatos && error ? 'No se pudo cargar el monitoreo. Se reintenta solo; también puedes pulsar «Actualizar».' : errorDetalle} />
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

      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Ej: GEM-0042, Bananera del Sur o Juan Pérez"
            aria-label="Buscar viaje"
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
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
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {sinDatos && cargando ? (
          <div className="loading-state">Cargando el monitoreo...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">
            <div>No hay viajes en camino ahora mismo. Cuando uno salga aparecerá aquí con su cuenta regresiva.</div>
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table monitoreo-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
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
                {filasVisibles.map((v) => (
                  <tr
                    key={v.custodiaId}
                    className={`monitoreo-fila monitoreo-fila--${v.estadoMarcacion.toLowerCase()}${seleccionado === v.custodiaId ? ' monitoreo-fila--elegida' : ''}`}
                    onClick={() => setSeleccionado(v.custodiaId)}
                  >
                    <td>
                      <a href="#detalle" className="enlace-tabla" style={{ fontFamily: 'monospace', fontWeight: 600 }}
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setSeleccionado(v.custodiaId); void abrirDetalle(v.custodiaId); }}>
                        {v.numeroGuia}
                      </a>
                    </td>
                    {visibles.map((k) => <td key={k}>{celda(k, v)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
      {sinPermiso && <SoloAdminDialog accion="atienda esta alerta por ti (o te marque como consola en Custodias → Configuración)" onClose={() => setSinPermiso(false)} />}
    </div>
  );
}
