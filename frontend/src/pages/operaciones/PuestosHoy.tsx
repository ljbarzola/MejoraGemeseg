import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookOpen, Camera, CalendarClock, CalendarDays, CalendarOff, CircleCheck, Clock, Hourglass, MapPin, RefreshCw,
  Minus, ShieldAlert, Siren, Undo2, UserCheck, UserX, Users, ClipboardList, type LucideIcon,
} from 'lucide-react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { getPuestosHoy } from '../../services/bitacoras.service';
import { getGuardiaHoy } from '../../services/guardiaOficina.service';
import type { GuardiaEnPuestoHoy, PuestoAppHoy } from '../../types/guardia';
import BitacoraDiaModal from '../../components/operaciones/guardia/BitacoraDiaModal';
import { anularAusencia, getLibresDelDia } from '../../services/ausencias.service';
import { MOTIVO_AUSENCIA_LABEL, type GuardiaDelDia, type PuestoDelDia, type PuestosDelDia } from '../../types/bitacoras';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import NoLlegoModal from './NoLlegoModal';
import LibresPanel, { type FaltaParaReemplazo } from './LibresPanel';
import CubrirFaltaModal from './CubrirFaltaModal';
import { usePerm } from '../../contexts/PermissionsContext';
import { diaMes, fechaConDia } from '../../utils/bitacoras';
import { hoyEcuador, sumarDias } from '../../utils/bitacoraFechas';
import SelectorDia from '../../components/bitacora/SelectorDia';
import FiltroTipoEntidad from '../../components/common/FiltroTipoEntidad';
import { useTipoEntidad } from '../../hooks/useTipoEntidad';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { normalizar } from '../../utils/columnFilters';
import { mensajeError } from '../../utils/entregasCp';
import SubirBitacoraModal from './bitacoras/SubirBitacoraModal';
import NovedadGlobo, { type TonoNovedad } from './NovedadGlobo';
import { useEsMovil } from '../../hooks/useEsMovil';
import PuestosHoyMovil from './PuestosHoyMovil';
import '../../styles/operaciones-hoy.css';

/* ───────────────────────── Estado único de cada puesto ───────────────────────── */

export type Tono = 'rojo' | 'ambar' | 'verde' | 'gris';

interface EstadoPuesto {
  clave: string;
  texto: string;
  tono: Tono;
  Icon: LucideIcon;
}

/** Del más grave al menos grave: el orden de esta lista es el orden de las filas y de las casillas del filtro «Estado». */
const ESTADOS: EstadoPuesto[] = [
  { clave: 'alerta', texto: 'Alerta abierta', tono: 'rojo', Icon: Siren },
  { clave: 'urgente', texto: 'Novedad urgente', tono: 'rojo', Icon: ShieldAlert },
  { clave: 'cobertura', texto: 'Falta cobertura', tono: 'rojo', Icon: Users },
  { clave: 'nollego', texto: 'No llegó', tono: 'rojo', Icon: UserX },
  { clave: 'sinmarcar', texto: 'Sin marcar llegada', tono: 'rojo', Icon: Clock },
  { clave: 'tarde', texto: 'Llegó tarde', tono: 'ambar', Icon: Clock },
  { clave: 'cubierta', texto: 'Con reemplazo', tono: 'ambar', Icon: UserX },
  { clave: 'ronda', texto: 'Ronda atrasada', tono: 'ambar', Icon: RefreshCw },
  { clave: 'horario', texto: 'Horario sin aprobar', tono: 'ambar', Icon: CalendarClock },
  { clave: 'bitacoras', texto: 'Faltan bitácoras', tono: 'ambar', Icon: ClipboardList },
  { clave: 'sinhorario', texto: 'Sin horario', tono: 'gris', Icon: CalendarOff },
  { clave: 'aun', texto: 'Aún no empieza', tono: 'gris', Icon: Hourglass },
  { clave: 'orden', texto: 'En orden', tono: 'verde', Icon: CircleCheck },
];
const ESTADO_POR_CLAVE = new Map(ESTADOS.map((e, i) => [e.clave, { estado: e, rango: i }]));
const ESTADO_ORDEN = ESTADOS.map((e) => e.clave);

export interface FilaPuesto {
  p: PuestoDelDia;
  app?: PuestoAppHoy;
  estado: EstadoPuesto;
  /** Posición del estado en `ESTADOS` (0 = lo más grave). */
  rango: number;
  conAlerta: boolean;
  faltaCobertura: boolean;
  noLlego: boolean;
  llegoTarde: boolean;
  bitacoras: boolean;
  /** Texto en minúsculas y sin tildes para el buscador. */
  texto: string;
  /** Nombres de los guardias del puesto, para el filtro de la columna «Quién está». */
  guardias: string;
}

const llegadaDe = (app: PuestoAppHoy | undefined, cedula: string) => app?.guardias.find((x) => x.cedula === cedula);

function armarFila(p: PuestoDelDia, app: PuestoAppHoy | undefined): FilaPuesto {
  const marcas = p.trabajando.map((g) => ({ g, a: g.ausencia, e: llegadaDe(app, g.cedula) }));
  const conAlerta = !!app && (app.alertasAbiertas > 0 || (app.ultimo?.urgente ?? false));
  const faltaCobertura = p.cobertura === 'SIN_CUBRIR' || p.ausentesSinCubrir > 0;
  const ausenteApp = marcas.some((m) => !m.a && !m.e?.llegadaHora && m.e?.estadoLlegada === 'NO_LLEGO');
  const sinMarcar = marcas.some((m) => !m.a && !m.e?.llegadaHora && m.e?.estadoLlegada === 'SIN_MARCAR');
  const conFalta = marcas.some((m) => !!m.a);
  const faltaCubierta = marcas.some((m) => m.a?.estado === 'CUBIERTA');
  const llegoTarde = marcas.some((m) => !m.a && !!m.e?.llegadaHora && m.e.estadoLlegada === 'TARDE');
  const bitacoras = p.bitacorasSinSubir.length > 0;
  const aunNoEmpieza =
    !!app && marcas.length > 0 && marcas.every((m) => !m.a && !m.e?.llegadaHora && m.e?.estadoLlegada === 'PENDIENTE');

  let clave: string;
  if (app && app.alertasAbiertas > 0) clave = 'alerta';
  else if (app?.ultimo?.urgente) clave = 'urgente';
  else if (faltaCobertura) clave = 'cobertura';
  else if (ausenteApp) clave = 'nollego';
  else if (sinMarcar) clave = 'sinmarcar';
  else if (llegoTarde) clave = 'tarde';
  else if (faltaCubierta) clave = 'cubierta';
  else if (app?.rondaAtrasada) clave = 'ronda';
  else if (p.cobertura === 'HORARIO_NO_APROBADO') clave = 'horario';
  else if (bitacoras) clave = 'bitacoras';
  else if (p.cobertura === 'SIN_HORARIO') clave = 'sinhorario';
  else if (aunNoEmpieza) clave = 'aun';
  else clave = 'orden';
  const { estado, rango } = ESTADO_POR_CLAVE.get(clave)!;

  const guardias = p.trabajando.map((g) => g.nombre).join(', ');
  return {
    p,
    app,
    estado,
    rango,
    conAlerta,
    faltaCobertura,
    noLlego: conFalta || ausenteApp || sinMarcar,
    llegoTarde,
    bitacoras,
    guardias,
    texto: normalizar(`${p.puestoNombre} ${p.entidadNombre} ${p.contratoNumero} ${guardias}`),
  };
}

/* ───────────────────────── Chips-contador que también filtran ───────────────────────── */

type ChipClave = 'todos' | 'alerta' | 'cobertura' | 'nollego' | 'tarde' | 'bitacoras';

const CHIPS: { clave: ChipClave; texto: string; tono: 'rojo' | 'ambar' | 'gris'; cumple: (f: FilaPuesto) => boolean }[] = [
  { clave: 'alerta', texto: 'Con alerta', tono: 'rojo', cumple: (f) => f.conAlerta },
  { clave: 'cobertura', texto: 'Falta cobertura', tono: 'rojo', cumple: (f) => f.faltaCobertura },
  { clave: 'nollego', texto: 'No llegó', tono: 'rojo', cumple: (f) => f.noLlego },
  { clave: 'tarde', texto: 'Llegó tarde', tono: 'ambar', cumple: (f) => f.llegoTarde },
  { clave: 'bitacoras', texto: 'Bitácoras por subir', tono: 'ambar', cumple: (f) => f.bitacoras },
  { clave: 'todos', texto: 'Todos', tono: 'gris', cumple: () => true },
];

/* ───────────────────────── Piezas de cada celda ───────────────────────── */

const aMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** «A tiempo · 06:58», «Tarde 24 min · 16:03», «No llegó», «Aún no es su hora»… como insignia alineada en su columna. */
function insigniaLlegada(g: GuardiaEnPuestoHoy): { texto: string; tono: Tono; Icon: LucideIcon } {
  if (g.llegadaHora) {
    if (g.estadoLlegada === 'TARDE') {
      let tarde: number | null = null;
      if (g.horaInicio) {
        let d = aMin(g.llegadaHora) - aMin(g.horaInicio);
        if (d < -720) d += 1440;
        tarde = d > 0 ? d : null;
      }
      return { texto: `Tarde${tarde != null ? ` ${tarde} min` : ''} · ${g.llegadaHora}`, tono: 'ambar', Icon: Clock };
    }
    return { texto: `${g.estadoLlegada === 'A_TIEMPO' ? 'A tiempo' : 'Llegó'} · ${g.llegadaHora}`, tono: 'verde', Icon: CircleCheck };
  }
  if (g.estadoLlegada === 'NO_LLEGO') return { texto: 'No llegó', tono: 'rojo', Icon: UserX };
  if (g.estadoLlegada === 'SIN_MARCAR') return { texto: 'Sin marcar', tono: 'rojo', Icon: Clock };
  if (g.estadoLlegada === 'PENDIENTE') return { texto: 'Aún no es su hora', tono: 'gris', Icon: Hourglass };
  return { texto: 'Turno sin hora', tono: 'gris', Icon: Clock };
}

function Insignia({ tono, Icon, texto, grande }: { tono: Tono; Icon: LucideIcon; texto: string; grande?: boolean }) {
  return (
    <span className={`status-badge ${grande ? 'ph-estado' : 'ph-ins'} ph-tono--${tono}`}>
      <Icon size={grande ? 14 : 12} aria-hidden />
      <span>{texto}</span>
    </span>
  );
}

/** «Quién está»: una sub-fila por guardia (nombre | turno | llegada) y debajo quién descansa. */
function QuienEsta({ f, esHoy, onRegistrar, onBuscar }: { f: FilaPuesto; esHoy: boolean; onRegistrar?: (g: GuardiaDelDia) => void; onBuscar?: (g: GuardiaDelDia) => void }) {
  const { p, app } = f;
  return (
    <>
      {p.cobertura === 'SIN_HORARIO' ? (
        <span className="ph-sin-dato">No hay horario que cubra {esHoy ? 'hoy' : 'este día'}</span>
      ) : p.trabajando.length === 0 ? (
        <span className="ph-sin-dato ph-sin-dato--rojo">Nadie programado{p.horarioEstado && p.horarioEstado !== 'APROBADO' ? ' · el horario está sin aprobar' : ''}</span>
      ) : (
        <div className="ph-guardias">
          {p.trabajando.map((g) => {
            const a = g.ausencia;
            const e = llegadaDe(app, g.cedula);
            const turno = g.horaInicio && g.horaFin ? `${g.horaInicio}–${g.horaFin}` : g.codigo;
            const ins = a ? null : e ? insigniaLlegada(e) : { texto: 'Sin marcación', tono: 'gris' as Tono, Icon: Minus };
            // La app dice «no llegó» pero nadie registró la falta: atajo de texto, solo si puede escribir.
            const sinFalta = !a && !!onRegistrar && e?.estadoLlegada === 'NO_LLEGO' && !e.llegadaHora;
            const fuera = !a && !!e?.llegadaHora && (e.sinUbicacion || e.dentroDelRadio === false);
            return (
              <div className="ph-guardia" key={g.cedula} data-testid="guardia-hoy-linea">
                <span className={`ph-clamp2 ph-g-nombre${a ? ' ph-g-nombre--falta' : ''}`} title={g.nombre}>{g.nombre}</span>
                <span className="ph-g-turno" title={`Turno ${g.codigo}`}>{turno}</span>
                <span className="ph-g-llegada">
                  {a && <Insignia tono="rojo" Icon={UserX} texto="No llegó" />}
                  {ins && <Insignia {...ins} />}
                </span>
                {a && (
                  <span className="ph-g-detalle">
                    {MOTIVO_AUSENCIA_LABEL[a.motivo]}{a.hora ? ` · ${a.hora}` : ''} ·{' '}
                    {a.estado === 'CUBIERTA' ? (
                      <span className="ph-g-detalle--verde">Lo cubre <strong>{a.reemplazoNombre}</strong></span>
                    ) : (
                      <>
                        <span className="ph-g-detalle--rojo"><strong>Sin reemplazo</strong></span>
                        {onBuscar && (
                          <> <button type="button" className="btn-secondary ph-g-btn" onClick={() => onBuscar(g)} title="Ver quién está libre para cubrir este turno">Buscar reemplazo</button></>
                        )}
                      </>
                    )}
                  </span>
                )}
                {sinFalta && (
                  <span className="ph-g-detalle">
                    Falta sin registrar ·{' '}
                    <button type="button" className="btn-secondary ph-g-btn" onClick={() => onRegistrar?.(g)} title="Registrar que este guardia no llegó">Registrar falta</button>
                    {onBuscar && (
                      <> · <button type="button" className="enlace-tabla ph-g-link" onClick={() => onBuscar(g)} title="Ver quién está libre para cubrir este turno">Buscar reemplazo</button></>
                    )}
                  </span>
                )}
                {!a && e && (fuera || e.salidaHora || e.entregoTurno) && (
                  <span className="ph-g-detalle">
                    {fuera && (
                      <span className="ph-g-fuera" role="img" aria-label={e.sinUbicacion ? 'Marcó sin ubicación' : 'Marcó fuera del radio del puesto'}>
                        <MapPin size={12} aria-hidden />{e.sinUbicacion ? 'Marcó sin ubicación' : 'Marcó fuera del radio'}
                      </span>
                    )}
                    {fuera && (e.salidaHora || e.entregoTurno) ? ' · ' : ''}
                    {e.salidaHora ? `Salió ${e.salidaHora}` : ''}{e.salidaHora && e.entregoTurno ? ' · ' : ''}{e.entregoTurno ? 'entregó el turno' : ''}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/** «Fechas de las bitácoras que faltan»: «1, 2 y 5 dic» (agrupa el mes si es el mismo). */
function diasFaltantes(dias: string[]): string {
  const partes = dias.map(diaMes); // «5 dic»
  if (partes.length === 0) return '';
  const mesDe = (s: string) => s.split(' ')[1];
  if (partes.every((x) => mesDe(x) === mesDe(partes[0]))) {
    const nums = partes.map((x) => x.split(' ')[0]);
    const lista = nums.length > 1 ? `${nums.slice(0, -1).join(', ')} y ${nums[nums.length - 1]}` : nums[0];
    return `${lista} ${mesDe(partes[0])}`;
  }
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0];
}

/**
 * «Novedad»: un solo ícono por puesto. Rojo solo con alerta de pánico abierta (o novedad urgente), ámbar si hay algo que
 * mirar (novedades, ronda atrasada, consignas sin leer, bitácoras que faltan) y gris si no hay nada nuevo. El detalle va
 * en el globo: última novedad (hora y texto), contadores y avisos.
 */
function tonoDeNovedad(f: FilaPuesto): TonoNovedad {
  const { app: a, p } = f;
  const rojo = !!a && ((a.ultimo?.urgente ?? false) || a.alertasAbiertas > 0);
  const ambar = p.bitacorasSinSubir.length > 0 || (!!a && (a.novedadesHoy > 0 || a.rondaAtrasada || a.consignasSinLeer > 0));
  return rojo ? 'rojo' : ambar ? 'ambar' : 'gris';
}

function Novedad({ f }: { f: FilaPuesto }) {
  const { app: a, p } = f;
  const faltan = p.bitacorasSinSubir.length > 0;
  const tono = tonoDeNovedad(f);
  const rojo = tono === 'rojo';
  const ambar = tono !== 'gris';
  const resumen = rojo
    ? a && a.alertasAbiertas > 0 ? `${a.alertasAbiertas} ${a.alertasAbiertas === 1 ? 'alerta abierta' : 'alertas abiertas'}` : 'novedad urgente'
    : ambar ? (a && a.novedadesHoy > 0 ? `${a.novedadesHoy} ${a.novedadesHoy === 1 ? 'novedad' : 'novedades'}` : 'hay avisos') : a ? 'sin novedades' : 'no usa la app';
  const guardias = a ? p.trabajando.filter((g) => !g.ausencia).map((g) => g.nombre).join(', ') : '';
  return (
    <NovedadGlobo
      tono={tono}
      ariaLabel={`Novedad en ${p.puestoNombre}: ${resumen}. Ver detalle`}
      textoMovil={rojo ? 'Alerta' : ambar ? 'Hay novedad' : 'Sin novedades'}
    >
      <div className="ph-globo-titulo">Novedad · {p.puestoNombre}</div>
      {a ? (
        <>
          {a.ultimo ? (
            <div className={`ph-globo-texto${rojo ? ' ph-globo-texto--rojo' : ''}`}>
              <strong>{a.ultimo.hora}</strong> · {a.ultimo.resumen}
            </div>
          ) : (
            <div className="ph-globo-vacio">Nada registrado en la app este día.</div>
          )}
          {guardias && <div className="ph-globo-sub">Guardias del puesto: {guardias}</div>}
          <div className="ph-globo-sub">
            {a.novedadesHoy} {a.novedadesHoy === 1 ? 'novedad' : 'novedades'} · {a.rondasHoy} {a.rondasHoy === 1 ? 'ronda' : 'rondas'}
          </div>
          {a.alertasAbiertas > 0 && (
            <div className="ph-globo-aviso ph-globo-aviso--rojo"><Siren size={12} aria-hidden />{a.alertasAbiertas} {a.alertasAbiertas === 1 ? 'alerta abierta' : 'alertas abiertas'}</div>
          )}
          {a.rondaAtrasada && <div className="ph-globo-aviso ph-globo-aviso--ambar"><RefreshCw size={12} aria-hidden />Ronda atrasada</div>}
          {a.consignasSinLeer > 0 && (
            <div className="ph-globo-aviso ph-globo-aviso--ambar"><BookOpen size={12} aria-hidden />{a.consignasSinLeer} {a.consignasSinLeer === 1 ? 'consigna sin leer' : 'consignas sin leer'}</div>
          )}
        </>
      ) : (
        <div className="ph-globo-vacio">Este puesto no usa la app del guardia.</div>
      )}
      {faltan && (
        <div className="ph-globo-aviso ph-globo-aviso--ambar">
          <ClipboardList size={12} aria-hidden />Faltan bitácoras: {diasFaltantes(p.bitacorasSinSubir)}
        </div>
      )}
    </NovedadGlobo>
  );
}

/** Horarios de turno del puesto («06:00–14:00 · 14:00–22:00») si se conocen. */
function horarioDelPuesto(p: PuestoDelDia): string[] {
  const turnos: string[] = [];
  for (const g of p.trabajando) {
    if (g.horaInicio && g.horaFin) {
      const t = `${g.horaInicio}–${g.horaFin}`;
      if (!turnos.includes(t)) turnos.push(t);
    }
  }
  return turnos;
}

export interface GrupoContrato {
  contratoId: number;
  entidadNombre: string;
  contratoNumero: string;
  tipo: 'PUBLICA' | 'PRIVADA';
  filas: FilaPuesto[];
  rango: number;
}

/**
 * «Hoy en los puestos»: lo primero que mira un supervisor al empezar el turno y el jefe de supervisores
 * durante el día. Con el selector de día se puede mirar cualquier otra fecha (pasada o futura) para revisar un
 * horario; las faltas «No llegó» solo se registran de hoy y de los 7 días anteriores.
 *
 * Rediseño 2026-12-07 (solo presentación): cada puesto tiene UN estado (el más grave, con icono y texto), las filas se
 * agrupan por contrato con lo urgente arriba, y la tira de contadores de arriba filtra al hacer clic. No guarda nada:
 * se calcula con el horario y las bitácoras que ya existen.
 */
export default function PuestosHoy() {
  const navigate = useNavigate();
  const movil = useEsMovil(768);
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('OPERACIONES');
  // «Columnas»: el puesto va siempre; el resto lo elige cada persona.
  const columnasHoy = [{ key: 'estado', label: 'Estado' }, { key: 'quien', label: 'Quién está' }, { key: 'novedad', label: 'Novedad' }];
  const prefsHoy = useColumnPreferences('op-hoy-v1', ['estado', 'quien', 'novedad']);
  const ver = (k: string) => prefsHoy.visible.includes(k);
  const nColsHoy = 2 + prefsHoy.visible.filter((k) => columnasHoy.some((c) => c.key === k)).length;
  const tablaRef = useResizableColumns('op-hoy-v1');
  const [datos, setDatos] = useState<PuestosDelDia | null>(null);
  // El día elegido vive en la dirección (?dia=): al ir a Horarios o al contrato y volver, sigue puesto.
  const [params, setParams] = useSearchParams();
  const [fecha, setFecha] = useState(() => { const d = params.get('dia'); return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : hoyEcuador(); });
  // Públicos, privados o todos. Se filtra aquí con lo que ya llegó: las cifras de arriba se recalculan con lo que se ve.
  // El mismo «Tipo» de CP y Operaciones: se recuerda en la cuenta de cada persona.
  const [tipo, setTipo] = useTipoEntidad();
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [subiendoPuesto, setSubiendoPuesto] = useState<number | null>(null);
  // «No llegó» (falta nueva) o «Quién cubre» (falta ya registrada, con su id).
  const [falta, setFalta] = useState<{ puesto: PuestoDelDia; guardia: GuardiaDelDia; cubrirId?: number } | null>(null);
  const [deshaciendo, setDeshaciendo] = useState<GuardiaDelDia | null>(null);
  // Puestos que usan la app del guardia: llegada/salida, última novedad y rondas. Si falla, la tabla sigue sin esa parte.
  const [app, setApp] = useState<Map<number, PuestoAppHoy>>(new Map());
  const [bitacoraDe, setBitacoraDe] = useState<PuestoDelDia | null>(null);
  // La casilla se recuerda al volver; un enlace «?ver=bitacoras» la abre ya elegida.
  const [chip, setChip] = useEstadoRecordado<ChipClave>('chip', () => CHIPS.find((c) => c.clave === params.get('ver'))?.clave ?? 'todos');
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (fecha === hoyEcuador()) next.delete('dia'); else next.set('dia', fecha);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [fecha, params, setParams]);
  const [buscar, setBuscar] = useEstadoRecordado('buscar', '');
  // Panel lateral de libres: sin `falta` solo consulta («Libres hoy»); con `falta` busca reemplazo y deja asignar la cobertura.
  const [panelLibres, setPanelLibres] = useState<{ falta?: FaltaParaReemplazo } | null>(null);
  const [nLibres, setNLibres] = useState<number | null>(null);
  // «Cubrir una falta»: lista de faltas para elegir (el camino visible; las mismas acciones están en cada fila).
  const [cubriendo, setCubriendo] = useState(false);

  // Si se cambia de día mientras llega la respuesta anterior, esa respuesta se descarta.
  const pedido = useRef(0);
  const cargar = () => {
    const mio = ++pedido.current;
    setCargando(true);
    getPuestosHoy(fecha)
      .then((d) => { if (mio === pedido.current) { setDatos(d); setError(''); } })
      .catch((err) => { if (mio === pedido.current) setError(mensajeError(err, 'No se pudo cargar el estado de los puestos.')); })
      .finally(() => { if (mio === pedido.current) setCargando(false); });
    getGuardiaHoy(fecha)
      .then((g) => { if (mio === pedido.current) setApp(new Map(g.puestos.map((x) => [x.puestoId, x]))); })
      .catch(() => { if (mio === pedido.current) setApp(new Map()); });
    // Solo el número del botón «Libres hoy»; si falla, el botón no se muestra y «Hoy» sigue igual.
    getLibresDelDia(fecha)
      .then((r) => { if (mio === pedido.current) setNLibres(r.guardias.filter((g) => g.tipo === 'LIBRE').length); })
      .catch(() => { if (mio === pedido.current) setNLibres(null); });
  };
  useEffect(cargar, [fecha]);
  // Hoy se refresca solo cada 60 s (con la pestaña a la vista): llegan marcas y novedades de la app del guardia.
  useEffect(() => {
    if (fecha !== hoyEcuador()) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, 60_000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fecha]);

  const confirmarDeshacer = async () => {
    const g = deshaciendo;
    setDeshaciendo(null);
    if (!g?.ausencia) return;
    try {
      await anularAusencia(g.ausencia.id);
      cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo deshacer la falta.'));
    }
  };

  // Todas las filas del tipo elegido, con su estado único calculado.
  const base = useMemo(() => {
    const lista = datos ? (tipo ? datos.puestos.filter((p) => p.entidadTipo === tipo) : datos.puestos) : [];
    return lista.map((p) => armarFila(p, app.get(p.puestoId)));
  }, [datos, tipo, app]);

  // Chip elegido → buscador → filtros de las cabeceras.
  const porChip = useMemo(() => {
    const def = CHIPS.find((c) => c.clave === chip);
    return def && chip !== 'todos' ? base.filter(def.cumple) : base;
  }, [base, chip]);
  const q = normalizar(buscar.trim());
  const porBusqueda = useMemo(() => (q ? porChip.filter((f) => f.texto.includes(q)) : porChip), [porChip, q]);
  const cf = useColumnFilters<FilaPuesto>(porBusqueda, [
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ESTADO_ORDEN, getValues: (f) => ({ valor: f.estado.clave, etiqueta: f.estado.texto }) },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'valores', getValues: (f) => ({ valor: String(f.p.contratoId), etiqueta: `${f.p.entidadNombre} · ${f.p.contratoNumero}` }) },
    { key: 'quien', etiqueta: 'Quién está', tipo: 'texto', getValue: (f) => f.guardias },
  ]);

  // Agrupa por contrato: los grupos con algo grave primero y, dentro, las filas por gravedad.
  const grupos = useMemo(() => {
    const mapa = new Map<number, GrupoContrato>();
    for (const f of cf.filas) {
      let g = mapa.get(f.p.contratoId);
      if (!g) {
        g = { contratoId: f.p.contratoId, entidadNombre: f.p.entidadNombre, contratoNumero: f.p.contratoNumero, tipo: f.p.entidadTipo, filas: [], rango: f.rango };
        mapa.set(f.p.contratoId, g);
      }
      g.filas.push(f);
      g.rango = Math.min(g.rango, f.rango);
    }
    const lista = [...mapa.values()];
    for (const g of lista) g.filas.sort((a, b) => a.rango - b.rango || a.p.puestoNombre.localeCompare(b.p.puestoNombre, 'es'));
    return lista.sort((a, b) => a.rango - b.rango || `${a.entidadNombre} ${a.contratoNumero}`.localeCompare(`${b.entidadNombre} ${b.contratoNumero}`, 'es'));
  }, [cf.filas]);

  if (error) return <div className="form-error">{error}</div>;
  if (!datos) return <div className="loading-state">Cargando los puestos de hoy…</div>;

  const hoy = hoyEcuador();
  const esHoy = datos.resumen.fecha === hoy;
  // «No llegó» solo acepta hoy y hasta 7 días atrás (misma regla del servidor).
  const puedeMarcarFalta = datos.resumen.fecha <= hoy && datos.resumen.fecha >= sumarDias(hoy, -7);
  const puedeFaltas = puedeEscribir && puedeMarcarFalta;
  const hayFiltros = chip !== 'todos' || buscar.trim() !== '' || cf.hayFiltros;
  const limpiarTodo = () => { setChip('todos'); setBuscar(''); cf.limpiar(); };

  /** Menú «⋯» de la fila: todo lo que no es el siguiente paso. */
  const accionesDe = (f: FilaPuesto, principal: 'bitacora' | 'subir' | 'horarios'): RowAction[] => {
    const { p, app: enApp } = f;
    const lista: RowAction[] = [];
    if (principal !== 'subir' && puedeEscribir && p.cobertura !== 'SIN_HORARIO') {
      lista.push({ label: 'Subir bitácora', icon: <Camera size={14} />, hint: 'Subir la foto de la bitácora de este puesto', onClick: () => setSubiendoPuesto(p.puestoId) });
    }
    if (principal !== 'horarios') {
      lista.push({ label: 'Ver horarios', icon: <CalendarDays size={14} />, onClick: () => navigate(`/operaciones/horarios?contratoId=${p.contratoId}`) });
    }
    if (puedeFaltas && p.cobertura !== 'SIN_HORARIO') {
      for (const g of p.trabajando) {
        const a = g.ausencia;
        if (a) {
          lista.push({ label: `${a.estado === 'CUBIERTA' ? 'Cambiar quién cubre' : 'Elegir quién cubre'}: ${g.nombre}`, icon: <Users size={14} />, onClick: () => setFalta({ puesto: p, guardia: g, cubrirId: a.id }) });
          lista.push({ label: `Deshacer falta de ${g.nombre}`, icon: <Undo2 size={14} />, hint: 'Úsalo si se registró por error', onClick: () => setDeshaciendo(g) });
        } else if (!llegadaDe(enApp, g.cedula)?.llegadaHora) {
          // Si ya marcó la llegada en la app no se ofrece registrar la falta (misma regla que la pestaña Puntualidad).
          lista.push({ label: `Registrar que no llegó: ${g.nombre}`, icon: <UserX size={14} />, onClick: () => setFalta({ puesto: p, guardia: g }) });
        }
      }
    }
    return lista;
  };

  const modales = (
    <>
      {falta && (
        <NoLlegoModal
          puestoId={falta.puesto.puestoId}
          puestoNombre={falta.puesto.puestoNombre}
          guardia={{ cedula: falta.guardia.cedula, nombre: falta.guardia.nombre }}
          fecha={datos.resumen.fecha}
          cubrirId={falta.cubrirId}
          onClose={() => setFalta(null)}
          onSaved={() => { setFalta(null); cargar(); }}
        />
      )}
      {cubriendo && (
        <CubrirFaltaModal
          fecha={datos.resumen.fecha}
          puestos={datos.puestos}
          yaLlego={(g) => [...app.values()].some((a) => a.guardias.some((x) => x.cedula === g.cedula && !!x.llegadaHora))}
          onBuscarReemplazo={(x) => { setCubriendo(false); setPanelLibres({ falta: { puestoId: x.puesto.puestoId, puestoNombre: x.puesto.puestoNombre, guardia: { cedula: x.guardia.cedula, nombre: x.guardia.nombre }, ausenciaId: x.guardia.ausencia?.id } }); }}
          onCambiarReemplazo={(x) => { setCubriendo(false); setFalta({ puesto: x.puesto, guardia: x.guardia, cubrirId: x.guardia.ausencia?.id }); }}
          onRegistrar={(x) => { setCubriendo(false); setFalta({ puesto: x.puesto, guardia: x.guardia }); }}
          onClose={() => setCubriendo(false)}
        />
      )}
      {panelLibres && (
        <LibresPanel
          fecha={datos.resumen.fecha}
          esHoy={esHoy}
          falta={panelLibres.falta}
          onClose={() => setPanelLibres(null)}
          onAsignado={() => { setPanelLibres(null); cargar(); }}
        />
      )}
      {deshaciendo && (
        <ConfirmDialog
          title="Deshacer la falta"
          message={`¿Quitar la falta de ${deshaciendo.nombre}? Úsalo si se registró por error.`}
          confirmLabel="Quitar falta"
          onConfirm={confirmarDeshacer}
          onCancel={() => setDeshaciendo(null)}
        />
      )}

      {bitacoraDe && (
        <BitacoraDiaModal
          puestoId={bitacoraDe.puestoId}
          puestoNombre={bitacoraDe.puestoNombre}
          entidadNombre={bitacoraDe.entidadNombre}
          fecha={datos.resumen.fecha}
          onClose={() => setBitacoraDe(null)}
        />
      )}

      {subiendoPuesto !== null && (
        <SubirBitacoraModal
          puestoInicial={subiendoPuesto}
          onClose={() => setSubiendoPuesto(null)}
          onSubida={(id) => {
            setSubiendoPuesto(null);
            navigate(`/operaciones/bitacoras/${id}`);
          }}
        />
      )}
    </>
  );

  if (movil) {
    return (
      <div className="phm-raiz">
        <PuestosHoyMovil
          esHoy={esHoy}
          fecha={fecha}
          onFecha={setFecha}
          cargando={cargando}
          chips={CHIPS.map((c) => ({ clave: c.clave, texto: c.texto, tono: c.tono, n: c.clave === 'todos' ? base.length : base.filter(c.cumple).length }))}
          chip={chip}
          onChip={(c) => setChip(c as ChipClave)}
          tipo={tipo}
          onTipo={setTipo}
          buscar={buscar}
          onBuscar={setBuscar}
          nLibres={nLibres}
          onLibres={() => setPanelLibres({})}
          selectorColumnas={
            <ColumnPickerMenu
              columns={columnasHoy}
              visible={prefsHoy.visible.filter((k) => columnasHoy.some((c) => c.key === k))}
              fixedLabel="Puesto"
              onApply={async (keys) => { await prefsHoy.set(keys); }}
            />
          }
          limpiador={<ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />}
          chipsFiltros={<ChipsFiltros cf={cf} />}
          cf={cf}
          nPuestos={cf.filas.length}
          puedeFaltas={puedeFaltas}
          onCubrir={() => setCubriendo(true)}
          grupos={grupos}
          verNovedad={ver('novedad')}
          verQuien={ver('quien')}
          verEstado={ver('estado')}
          novedad={(f) => <Novedad f={f} />}
          tonoNovedad={tonoDeNovedad}
          acciones={accionesDe}
          puedeEscribir={puedeEscribir}
          onBitacora={setBitacoraDe}
          onSubir={setSubiendoPuesto}
          onHorarios={(id) => navigate(`/operaciones/horarios?contratoId=${id}`)}
          onRegistrarFalta={(puesto, guardia) => setFalta({ puesto, guardia })}
          onBuscarReemplazo={(p, g) => setPanelLibres({ falta: { puestoId: p.puestoId, puestoNombre: p.puestoNombre, guardia: { cedula: g.cedula, nombre: g.nombre }, ausenciaId: g.ausencia?.id } })}
          onLimpiar={limpiarTodo}
        />
        {base.length === 0 && (
          <div className="empty-state">{tipo && datos.puestos.length > 0 ? 'No hay puestos de ese tipo en esta fecha.' : <>{esHoy ? 'No hay contratos activos con puestos hoy.' : 'No hay contratos activos con puestos en esta fecha.'} Crea un contrato y sus puestos en Contratos.</>}</div>
        )}
        {modales}
      </div>
    );
  }

  return (
    <div className="admin-section" style={{ marginBottom: 20 }}>
      {/* Cabecera en tres filas (2026-12-24, Leidy): título y día; situación y tipo; buscador junto a la tabla. */}
      <div className="ph-barra">
        <h3 className="ph-titulo">
          {esHoy ? `Hoy en los puestos · ${fechaConDia(datos.resumen.fecha)}` : `En los puestos · ${fechaConDia(datos.resumen.fecha)}`}
        </h3>
        <div className="ph-controles">
          {nLibres !== null && (
            <button
              type="button"
              className="btn-secondary ph-btn-libres"
              onClick={() => setPanelLibres({})}
              title={`Guardias activos del listado de Operaciones que ${esHoy ? 'hoy' : 'ese día'} no tienen turno de trabajo en ningún horario: descansan o todavía no están en un horario. Incluye a todo el personal, no solo a quien está en un puesto.`}
              data-testid="libres-hoy-btn"
            >
              <UserCheck size={14} aria-hidden />{esHoy ? 'Libres hoy' : 'Libres ese día'} ({nLibres})
            </button>
          )}
          {puedeFaltas && (
            <button type="button" className="auth-btn ph-btn-libres" onClick={() => setCubriendo(true)} title="Elige a quién hay que cubrir y mira quién está libre" data-testid="cubrir-falta-btn">
              <Users size={14} aria-hidden />Cubrir una falta
            </button>
          )}
          <SelectorDia fecha={fecha} onChange={setFecha} permitirFuturos compacto />
        </div>
      </div>

      <div className="ph-filtros" style={{ opacity: cargando ? 0.6 : 1 }}>
        <div className="ph-chips" role="group" aria-label="Filtrar los puestos por situación">
          {base.length > 0 && CHIPS.map((c) => {
            const n = c.clave === 'todos' ? base.length : base.filter(c.cumple).length;
            const tono = c.clave !== 'todos' && n > 0 ? c.tono : 'gris';
            return (
              <button
                key={c.clave}
                type="button"
                className={`ph-chip ph-chip--${tono}`}
                aria-pressed={chip === c.clave}
                onClick={() => setChip(chip === c.clave ? 'todos' : c.clave)}
                title={chip === c.clave && c.clave !== 'todos' ? 'Quitar este filtro' : c.clave === 'cobertura' ? 'Puestos con menos guardias de los pedidos: por una falta sin reemplazo o porque el horario programó menos gente. Pulsa para verlos.' : `Mostrar solo: ${c.texto.toLowerCase()}`}
              >
                {c.texto} <strong>{n}</strong>
              </button>
            );
          })}
        </div>
        <div className="ph-lado">
          <FiltroTipoEntidad value={tipo} onChange={setTipo} />
        </div>
      </div>

      {base.length > 0 && (
        <>
          <div style={{ opacity: cargando ? 0.6 : 1 }}>
            <div className="ph-buscar-wrap">
              <input
                type="text"
                className="admin-search ph-buscar"
                placeholder="Buscar puesto, guardia o entidad"
                aria-label="Buscar puesto, guardia o entidad"
                value={buscar}
                onChange={(e) => setBuscar(e.target.value)}
              />
              <ColumnPickerMenu
                columns={columnasHoy}
                visible={prefsHoy.visible.filter((k) => columnasHoy.some((c) => c.key === k))}
                fixedLabel="Puesto"
                onApply={async (keys) => { await prefsHoy.set(keys); }}
              />
              <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
            </div>
          </div>
          <ChipsFiltros cf={cf} />
        </>
      )}

      {base.length === 0 ? (
        <div className="empty-state">{tipo && datos.puestos.length > 0 ? 'No hay puestos de ese tipo en esta fecha.' : <>{esHoy ? 'No hay contratos activos con puestos hoy.' : 'No hay contratos activos con puestos en esta fecha.'} Crea un contrato y sus puestos en Contratos.</>}</div>
      ) : (
        <div className="tasks-table-wrapper" style={{ opacity: cargando ? 0.6 : 1 }}>
          <table className="tasks-table resizable-table ph-tabla" ref={tablaRef} data-fijas="0">
            <thead>
              <tr>
                {ver('estado') && <th style={{ width: '13%' }}>Estado <ColumnFilter cf={cf} col="estado" /></th>}
                <th style={{ width: '22%' }}>Puesto <ColumnFilter cf={cf} col="contrato" /></th>
                {ver('quien') && <th style={{ minWidth: 400 }}>Quién está <ColumnFilter cf={cf} col="quien" /></th>}
                {ver('novedad') && <th className="ph-th-novedad" style={{ width: 96 }}>Novedad</th>}
                <th className="col-acciones col-acciones--ancha" title="Acciones"><span className="visually-hidden">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {grupos.length === 0 && (
                <FilaSinResultados columnas={nColsHoy} mensaje="No hay puestos que coincidan con los filtros." onLimpiar={limpiarTodo} />
              )}
              {grupos.map((g) => {
                // Un puesto «con reemplazo» también está atendido: cuenta como en orden (el color sigue siendo ámbar para que se vea que hubo una falta).
                const enOrden = g.filas.filter((f) => f.estado.tono === 'verde' || f.estado.clave === 'cubierta').length;
                return [
                  <tr className="ph-grupo" key={`g${g.contratoId}`}>
                    <td colSpan={nColsHoy}>
                      <div className="ph-grupo-linea">
                        <span className="ph-grupo-nombre">
                          <Link to={`/operaciones/contratos/${g.contratoId}`} className="enlace-tabla">{g.entidadNombre} · Contrato n.º {g.contratoNumero}</Link>
                        </span>
                        <span className={`status-badge ph-tipo ${g.tipo === 'PUBLICA' ? 'ph-tipo--publica' : 'ph-tipo--privada'}`}>{g.tipo === 'PUBLICA' ? 'Pública' : 'Privada'}</span>
                        <span className="ph-grupo-orden"><strong>{enOrden} de {g.filas.length}</strong> {g.filas.length === 1 ? 'puesto en orden' : 'puestos en orden'}</span>
                      </div>
                    </td>
                  </tr>,
                  ...g.filas.map((f) => {
                    const { p, app: enApp, estado } = f;
                    const principal: 'bitacora' | 'subir' | 'horarios' = enApp ? 'bitacora' : puedeEscribir && p.cobertura !== 'SIN_HORARIO' ? 'subir' : 'horarios';
                    const horario = horarioDelPuesto(p);
                    const horarioTexto = horario.join(' · ');
                    return (
                      <tr key={p.puestoId} className="ph-fila">
                        {ver('estado') && (
                          <td className={`ph-estado-td ph-fila--${estado.tono}`}>
                            <Insignia tono={estado.tono} Icon={estado.Icon} texto={estado.texto} grande />
                            {/* Qué días faltan se ve en la fila, no solo dentro del globo de «Novedad». */}
                            {p.bitacorasSinSubir.length > 0 && (estado.clave === 'bitacoras' || chip === 'bitacoras') && (
                              <div className="ph-puesto-sub">Sin subir: {diasFaltantes(p.bitacorasSinSubir)}</div>
                            )}
                          </td>
                        )}
                        <td className={ver('estado') ? undefined : `ph-estado-td ph-fila--${estado.tono}`}>
                          <div className="ph-clamp2 ph-puesto-nombre" title={p.puestoNombre}>{p.puestoNombre}</div>
                          {horario.length > 0 && (
                            <div className="ph-puesto-sub ph-horario" title={horarioTexto}>
                              {horario.map((t, i) => (
                                <span key={t}>{i > 0 ? ' · ' : ''}<span className="ph-rango">{t}</span></span>
                              ))}
                            </div>
                          )}
                        </td>
                        {ver('quien') && <td data-label="Quién está"><QuienEsta f={f} esHoy={esHoy} onRegistrar={puedeFaltas && p.cobertura !== 'SIN_HORARIO' ? (g) => setFalta({ puesto: p, guardia: g }) : undefined} onBuscar={puedeFaltas && p.cobertura !== 'SIN_HORARIO' ? (g) => setPanelLibres({ falta: { puestoId: p.puestoId, puestoNombre: p.puestoNombre, guardia: { cedula: g.cedula, nombre: g.nombre }, ausenciaId: g.ausencia?.id } }) : undefined} /></td>}
                        {ver('novedad') && <td className="ph-novedad-td" data-label="Novedad"><Novedad f={f} /></td>}
                        <td className="col-acciones col-acciones--ancha">
                          <div className="ph-acciones">
                            {principal === 'bitacora' && (
                              <button type="button" className="btn-secondary ph-btn-principal" onClick={() => setBitacoraDe(p)} title="Lo que registraron los guardias en la app este día" data-testid="bitacora-dia-btn">
                                <BookOpen size={14} aria-hidden />Bitácora del día
                              </button>
                            )}
                            {principal === 'subir' && (
                              <button type="button" className="btn-secondary ph-btn-principal" onClick={() => setSubiendoPuesto(p.puestoId)} title="Subir la foto de la bitácora de este puesto">
                                <Camera size={14} aria-hidden />Subir bitácora
                              </button>
                            )}
                            {principal === 'horarios' && (
                              <button type="button" className="btn-secondary ph-btn-principal" onClick={() => navigate(`/operaciones/horarios?contratoId=${p.contratoId}`)}>
                                <CalendarDays size={14} aria-hidden />Ver horarios
                              </button>
                            )}
                            <RowActionsMenu actions={accionesDe(f, principal)} label={`Más acciones de ${p.puestoNombre}`} />
                          </div>
                        </td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}

      {modales}
    </div>
  );
}
