import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen, CalendarDays, Camera, ChevronDown, CircleCheck, Clock, Hourglass, MapPin, Minus, SlidersHorizontal, UserCheck, UserX, Users,
} from 'lucide-react';
import SelectorPropio from '../../components/common/SelectorPropio';
import { HojaFiltrarOrdenar } from '../../components/common/FiltrarOrdenarMovil';
import type { ColumnFilters } from '../../hooks/useColumnFilters';
import SelectorDia from '../../components/bitacora/SelectorDia';
import TabsDeslizables from '../../components/common/TabsDeslizables';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import { MOTIVO_AUSENCIA_LABEL, type GuardiaDelDia, type PuestoDelDia } from '../../types/bitacoras';
import type { GuardiaEnPuestoHoy } from '../../types/guardia';
import type { FilaPuesto, GrupoContrato, Tono } from './PuestosHoy';
import '../../styles/operaciones-hoy-movil.css';

/**
 * «Hoy en los puestos» en el celular (≤ 768 px), 2026-12-23. Mismos datos que la tabla de escritorio, contados en lenguaje
 * claro: arriba la fecha y los contadores, después cada entidad como título y cada puesto en su propia tarjeta con su estado
 * («Falta 1 guardia», «En orden»), su horario escrito («Día 07:00–19:00») y quién está con lo que se sabe de su llegada.
 * No calcula nada: recibe las filas ya armadas por PuestosHoy.
 */

const aMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** «Día», «Tarde» o «Noche» según la hora de entrada; «24 horas» si el turno dura todo el día. */
function nombreDeTurno(ini: string, fin: string): string {
  let dur = aMin(fin) - aMin(ini);
  if (dur <= 0) dur += 1440;
  if (dur >= 1380) return '24 horas';
  const h = aMin(ini) / 60;
  return h >= 5 && h < 12 ? 'Día' : h >= 12 && h < 19 ? 'Tarde' : 'Noche';
}

const textoTurno = (g: GuardiaDelDia) => (g.horaInicio && g.horaFin ? `${nombreDeTurno(g.horaInicio, g.horaFin)} ${g.horaInicio}–${g.horaFin}` : `Turno ${g.codigo}`);

/** Turnos distintos del puesto, en el orden en que aparecen. */
function turnosDelPuesto(p: PuestoDelDia): string[] {
  const lista: string[] = [];
  for (const g of p.trabajando) {
    const t = textoTurno(g);
    if (!lista.includes(t)) lista.push(t);
  }
  return lista;
}

/** Cuántos guardias faltan en el puesto: los pedidos menos los que están o ya tienen reemplazo. */
function guardiasQueFaltan(p: PuestoDelDia): number {
  const cubiertos = p.trabajando.filter((g) => !g.ausencia || g.ausencia.estado === 'CUBIERTA').length;
  return Math.max(p.minimo - cubiertos, p.ausentesSinCubrir, 1);
}

/** El estado del puesto dicho como lo diría una persona (la insignia de escritorio, con más detalle). */
function textoEstado(f: FilaPuesto): string {
  switch (f.estado.clave) {
    case 'cobertura': {
      const n = guardiasQueFaltan(f.p);
      return n === 1 ? 'Falta 1 guardia' : `Faltan ${n} guardias`;
    }
    case 'nollego': return 'Un guardia no llegó';
    case 'sinmarcar': return 'Aún no marca llegada';
    case 'tarde': return 'Un guardia llegó tarde';
    case 'sinhorario': return 'Sin horario hoy';
    default: return f.estado.texto;
  }
}

/** Lo que se sabe de la llegada de un guardia, en una frase y con su color. */
function frasesLlegada(g: GuardiaDelDia, e: GuardiaEnPuestoHoy | undefined, puestoUsaApp: boolean): { texto: string; tono: Tono } {
  if (e?.llegadaHora) {
    if (e.estadoLlegada === 'TARDE') {
      let tarde: number | null = null;
      if (e.horaInicio) {
        let d = aMin(e.llegadaHora) - aMin(e.horaInicio);
        if (d < -720) d += 1440;
        tarde = d > 0 ? d : null;
      }
      return { texto: `Llegó tarde${tarde != null ? `, ${tarde} min` : ''} · ${e.llegadaHora}`, tono: 'ambar' };
    }
    return { texto: `Llegó a las ${e.llegadaHora}`, tono: 'verde' };
  }
  if (e?.estadoLlegada === 'NO_LLEGO') return { texto: 'No llegó', tono: 'rojo' };
  if (e?.estadoLlegada === 'SIN_MARCAR') return { texto: 'Aún no marca llegada', tono: 'rojo' };
  if (e?.estadoLlegada === 'PENDIENTE') return { texto: g.horaInicio ? `Entra a las ${g.horaInicio}` : 'Aún no es su hora', tono: 'gris' };
  return puestoUsaApp ? { texto: 'Aún no marca llegada', tono: 'gris' } : { texto: 'Este puesto no marca en la app', tono: 'gris' };
}

const ICONO_TONO = { rojo: UserX, ambar: Clock, verde: CircleCheck, gris: Hourglass } as const;
const ICONO_SIN_APP = Minus;

export interface ChipMovil { clave: string; texto: string; tono: 'rojo' | 'ambar' | 'gris'; n: number }

export interface PuestosHoyMovilProps {
  esHoy: boolean;
  fecha: string;
  onFecha: (f: string) => void;
  cargando: boolean;
  chips: ChipMovil[];
  chip: string;
  onChip: (clave: string) => void;
  tipo: '' | 'PUBLICA' | 'PRIVADA';
  onTipo: (t: '' | 'PUBLICA' | 'PRIVADA') => void;
  buscar: string;
  onBuscar: (q: string) => void;
  nLibres: number | null;
  onLibres: () => void;
  selectorColumnas: ReactNode;
  limpiador: ReactNode;
  chipsFiltros: ReactNode;
  /** Filtros de columna (Estado, Contrato, Quién está): en el celular se eligen en la hoja «Filtrar». */
  cf: ColumnFilters<FilaPuesto>;
  /** Cuántos puestos quedan a la vista. */
  nPuestos: number;
  puedeFaltas: boolean;
  onCubrir: () => void;
  grupos: GrupoContrato[];
  verNovedad: boolean;
  verQuien: boolean;
  verEstado: boolean;
  novedad: (f: FilaPuesto) => ReactNode;
  tonoNovedad: (f: FilaPuesto) => 'gris' | 'ambar' | 'rojo';
  acciones: (f: FilaPuesto, principal: 'bitacora' | 'subir' | 'horarios') => RowAction[];
  puedeEscribir: boolean;
  onBitacora: (p: PuestoDelDia) => void;
  onSubir: (puestoId: number) => void;
  onHorarios: (contratoId: number) => void;
  onRegistrarFalta: (p: PuestoDelDia, g: GuardiaDelDia) => void;
  onBuscarReemplazo: (p: PuestoDelDia, g: GuardiaDelDia) => void;
  onLimpiar: () => void;
}

function Tarjeta({ f, props }: { f: FilaPuesto; props: PuestosHoyMovilProps }) {
  const { p, app, estado } = f;
  const turnos = turnosDelPuesto(p);
  const principal: 'bitacora' | 'subir' | 'horarios' = app ? 'bitacora' : props.puedeEscribir && p.cobertura !== 'SIN_HORARIO' ? 'subir' : 'horarios';
  const puedeFaltas = props.puedeFaltas && p.cobertura !== 'SIN_HORARIO';
  const Icono = estado.Icon;
  // Solo si el puesto usa la app del guardia: sin ella, «faltan bitácoras» ya sale en el estado.
  const conNovedad = props.verNovedad && !!app && props.tonoNovedad(f) !== 'gris';
  return (
    <article className={`phm-tarjeta phm-tarjeta--${estado.tono}`} data-testid="puesto-hoy-tarjeta">
      <header className="phm-tarjeta-cab">
        {props.verEstado ? (
          <span className={`status-badge phm-estado ph-tono--${estado.tono}`}><Icono size={14} aria-hidden />{textoEstado(f)}</span>
        ) : <span />}
        <RowActionsMenu actions={props.acciones(f, principal)} label={`Más acciones de ${p.puestoNombre}`} />
      </header>
      <h4 className="phm-puesto">{p.puestoNombre}</h4>
      {turnos.length > 0 && (
        <p className="phm-horario">
          <CalendarDays size={13} aria-hidden />
          <span>{turnos.map((t, i) => <span key={t} className="phm-turno">{i > 0 ? ' · ' : ''}{t}</span>)}</span>
        </p>
      )}

      {props.verQuien && (
        <div className="phm-quien">
          {p.cobertura === 'SIN_HORARIO' ? (
            <p className="phm-sin-dato">No hay horario que cubra {props.esHoy ? 'hoy' : 'este día'}.</p>
          ) : p.trabajando.length === 0 ? (
            <p className="phm-sin-dato phm-sin-dato--rojo">Nadie programado.</p>
          ) : (
            <ul className="phm-guardias">
              {p.trabajando.map((g) => {
                const a = g.ausencia;
                const e = app?.guardias.find((x) => x.cedula === g.cedula);
                const ll = frasesLlegada(g, e, !!app);
                const IconoLl = !app && !e?.llegadaHora ? ICONO_SIN_APP : ICONO_TONO[ll.tono];
                const sinFalta = !a && puedeFaltas && e?.estadoLlegada === 'NO_LLEGO' && !e.llegadaHora;
                const fuera = !a && !!e?.llegadaHora && (e.sinUbicacion || e.dentroDelRadio === false);
                return (
                  <li className="phm-guardia" key={g.cedula} data-testid="guardia-hoy-linea">
                    <span className="phm-g-nombre">{g.nombre}</span>
                    {turnos.length > 1 && <span className="phm-g-turno">{textoTurno(g)}</span>}
                    {a ? (
                      <span className="phm-g-estado phm-g-estado--rojo"><UserX size={13} aria-hidden />No llegó · {MOTIVO_AUSENCIA_LABEL[a.motivo]}{a.hora ? ` · ${a.hora}` : ''}</span>
                    ) : (
                      <span className={`phm-g-estado phm-g-estado--${ll.tono}`}><IconoLl size={13} aria-hidden />{ll.texto}</span>
                    )}
                    {a && (
                      a.estado === 'CUBIERTA' ? (
                        <span className="phm-g-estado phm-g-estado--verde"><UserCheck size={13} aria-hidden />Lo cubre {a.reemplazoNombre}</span>
                      ) : (
                        <span className="phm-g-estado phm-g-estado--rojo"><Users size={13} aria-hidden />Sin reemplazo</span>
                      )
                    )}
                    {fuera && (
                      <span className="phm-g-estado phm-g-estado--ambar"><MapPin size={13} aria-hidden />{e?.sinUbicacion ? 'Marcó sin ubicación' : 'Marcó fuera del radio del puesto'}</span>
                    )}
                    {(e?.salidaHora || e?.entregoTurno) && !a && (
                      <span className="phm-g-sub">{e.salidaHora ? `Salió a las ${e.salidaHora}` : ''}{e.salidaHora && e.entregoTurno ? ' · ' : ''}{e.entregoTurno ? 'Entregó el turno' : ''}</span>
                    )}
                    {((a && a.estado !== 'CUBIERTA' && puedeFaltas) || sinFalta) && (
                      <span className="phm-g-botones">
                        {sinFalta && <button type="button" className="btn-secondary phm-btn-chico" onClick={() => props.onRegistrarFalta(p, g)}>Registrar falta</button>}
                        <button type="button" className="btn-secondary phm-btn-chico" onClick={() => props.onBuscarReemplazo(p, g)}>Buscar reemplazo</button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {conNovedad && <div className="phm-novedad">{props.novedad(f)}</div>}

      <div className="phm-pie">
        {principal === 'bitacora' && (
          <button type="button" className="btn-secondary phm-btn-principal" onClick={() => props.onBitacora(p)} data-testid="bitacora-dia-btn">
            <BookOpen size={15} aria-hidden />Bitácora del día
          </button>
        )}
        {principal === 'subir' && (
          <button type="button" className="btn-secondary phm-btn-principal" onClick={() => props.onSubir(p.puestoId)}>
            <Camera size={15} aria-hidden />Subir bitácora
          </button>
        )}
        {principal === 'horarios' && (
          <button type="button" className="btn-secondary phm-btn-principal" onClick={() => props.onHorarios(p.contratoId)}>
            <CalendarDays size={15} aria-hidden />Ver horarios
          </button>
        )}
      </div>
    </article>
  );
}

/** «Todos en orden», «Ningún puesto en orden» o «2 de 5 puestos en orden»: sin cifras sueltas. */
function resumenOrden(enOrden: number, total: number): { texto: string; tono: Tono } {
  if (enOrden === total) return { texto: total === 1 ? 'El puesto está en orden' : `Los ${total} puestos están en orden`, tono: 'verde' };
  if (enOrden === 0) return { texto: total === 1 ? 'El puesto necesita atención' : `Ninguno de los ${total} puestos está en orden`, tono: 'rojo' };
  return { texto: `${enOrden} de ${total} puestos en orden`, tono: 'ambar' };
}

export default function PuestosHoyMovil(props: PuestosHoyMovilProps) {
  const [filtros, setFiltros] = useState(false);
  const [hoja, setHoja] = useState(false);
  const nFiltros = (props.tipo ? 1 : 0) + (props.buscar.trim() ? 1 : 0) + props.cf.chips.length;
  return (
    <div className="phm" style={{ opacity: props.cargando ? 0.6 : 1 }}>
      <div className="phm-cab">
        <h3 className="phm-titulo">{props.esHoy ? 'Hoy en los puestos' : 'En los puestos'}</h3>
        {props.puedeFaltas && (
          <button type="button" className="auth-btn phm-cubrir" onClick={props.onCubrir} title="Elige a quién hay que cubrir y mira quién está libre" data-testid="cubrir-falta-btn">
            <Users size={15} aria-hidden />Cubrir una falta
          </button>
        )}
      </div>

      <div className="phm-fecha"><SelectorDia fecha={props.fecha} onChange={props.onFecha} permitirFuturos compacto /></div>

      <TabsDeslizables>
        <div className="phm-chips" role="group" aria-label="Filtrar los puestos por situación">
          {props.chips.map((c) => {
            const tono = c.clave !== 'todos' && c.n > 0 ? c.tono : 'gris';
            return (
              <button key={c.clave} type="button" className={`ph-chip ph-chip--${tono}`} aria-pressed={props.chip === c.clave}
                onClick={() => props.onChip(props.chip === c.clave ? 'todos' : c.clave)}>
                {c.texto} <strong>{c.n}</strong>
              </button>
            );
          })}
        </div>
      </TabsDeslizables>

      <div className="phm-herramientas">
        <button type="button" className={`btn-secondary phm-filtros-btn${nFiltros > 0 ? ' phm-filtros-btn--activo' : ''}`} aria-expanded={filtros} onClick={() => setFiltros((v) => !v)}>
          <SlidersHorizontal size={15} aria-hidden />Filtros{nFiltros > 0 && <span className="phm-filtros-n">{nFiltros}</span>}
          <ChevronDown size={14} aria-hidden className={filtros ? 'phm-giro' : undefined} />
        </button>
        <span className="phm-herramientas-der">{props.selectorColumnas}{props.limpiador}</span>
      </div>

      {filtros && (
        <div className="phm-panel-filtros">
          <label className="phm-campo">
            <span>Tipo de contrato</span>
            <SelectorPropio value={props.tipo} onChange={(v) => props.onTipo(v as '' | 'PUBLICA' | 'PRIVADA')} vacio="Públicos y privados" placeholder="Públicos y privados" options={[{ value: 'PUBLICA', label: 'Solo públicos' }, { value: 'PRIVADA', label: 'Solo privados' }]} />
          </label>
          <label className="phm-campo">
            <span>Buscar</span>
            <input type="text" className="admin-search" placeholder="Puesto, guardia o entidad" aria-label="Buscar puesto, guardia o entidad" value={props.buscar} onChange={(e) => props.onBuscar(e.target.value)} />
          </label>
          <button type="button" className="btn-secondary phm-libres" onClick={() => setHoja(true)} aria-haspopup="dialog">
            <SlidersHorizontal size={15} aria-hidden />Estado, contrato y quién está{props.cf.chips.length > 0 ? ` · ${props.cf.chips.length}` : ''}
          </button>
          {props.nLibres !== null && (
            <button type="button" className="btn-secondary phm-libres" onClick={props.onLibres} data-testid="libres-hoy-btn">
              <UserCheck size={15} aria-hidden />{props.esHoy ? 'Ver guardias libres hoy' : 'Ver guardias libres ese día'} ({props.nLibres})
            </button>
          )}
        </div>
      )}
      {hoja && <HojaFiltrarOrdenar cf={props.cf} soloFiltros resultados={props.nPuestos} onCerrar={() => setHoja(false)} />}
      {props.chipsFiltros}

      {props.grupos.length === 0 && (
        <div className="empty-state">
          No hay puestos que coincidan con los filtros. <button type="button" className="enlace-tabla ph-g-link" onClick={props.onLimpiar}>Quitar los filtros</button>
        </div>
      )}
      {props.grupos.map((g) => {
        // Un puesto «con reemplazo» también está atendido: cuenta como en orden.
        const enOrden = g.filas.filter((f) => f.estado.tono === 'verde' || f.estado.clave === 'cubierta').length;
        const r = resumenOrden(enOrden, g.filas.length);
        return (
          <section className="phm-grupo" key={g.contratoId}>
            <h4 className="phm-entidad"><Link to={`/operaciones/contratos/${g.contratoId}`}>{g.entidadNombre}</Link></h4>
            <p className="phm-contrato">
              Contrato n.º {g.contratoNumero} · {g.tipo === 'PUBLICA' ? 'Pública' : 'Privada'}
              <span className={`phm-orden phm-orden--${r.tono}`}>{r.texto}</span>
            </p>
            {g.filas.map((f) => <Tarjeta key={f.p.puestoId} f={f} props={props} />)}
          </section>
        );
      })}
    </div>
  );
}
