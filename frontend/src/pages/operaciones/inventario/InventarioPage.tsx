import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, CheckCircle2, ClipboardCheck, Plus } from 'lucide-react';
import { getArticulos, getCaducidad, getResumenInventario } from '../../../services/inventario.service';
import { getOpcionesBitacora } from '../../../services/bitacoras.service';
import type { Articulo, PlanCaducidad, ResumenInventario, TipoMovimiento } from '../../../types/inventario';
import { CLASE_ARMA_LABEL, ESTADO_PERMISO_LABEL, TIPO_ARTICULO_LABEL } from '../../../types/inventario';
import { usePerm } from '../../../contexts/PermissionsContext';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import PageTabs, { type PageTab } from '../../../components/common/PageTabs';
import { Tarjeta } from '../../../components/ventas/dashboard/DashboardBits';
import { CifraInv, FilaCifras, GrupoCifras } from './ResumenCifras';
import ExistenciasTab from './ExistenciasTab';
import PuestosTab from './PuestosTab';
import RastrilloFranja from './RastrilloFranja';
import InspeccionLoteModal from './InspeccionLoteModal';
import ArmasTab from './ArmasTab';
import TenenciasTab from './TenenciasTab';
import MovimientosTab from './MovimientosTab';
import MovimientoModal, { type PuestoOpcion } from './MovimientoModal';
import AvisoExito from './AvisoExito';
import Reparto, { PuntoSitio, type ParteReparto } from './Reparto';
import { COLOR_PERMISO, formatoFecha, haceCuanto, mensajeError, nombreArticulo, pluralUnidad } from './inventarioUi';

// Las claves de la URL se conservan («existencias», «contratos») porque hay avisos guardados que apuntan a ellas.
type Pestana = 'resumen' | 'contratos' | 'existencias' | 'armas' | 'tenencias' | 'movimientos';
const PESTANAS_BASE: PageTab<Pestana>[] = [
  { key: 'resumen', label: 'Resumen', title: 'Lo que pide atención hoy' },
  { key: 'contratos', label: 'Por contrato', title: 'Cada contrato con sus puestos y lo que tiene cada uno: enviar, retirar o mover armas y dotación' },
  { key: 'armas', label: 'Armas', title: 'Cada arma por serie: dónde está, permisos, inspección y mantenimiento' },
  { key: 'existencias', label: 'Dotación', title: 'Uniformes, chalecos, radios y munición: existencia y por reponer' },
  { key: 'tenencias', label: 'Asignaciones', title: 'Lo que tiene cada guardia o puesto y aún no ha devuelto' },
  { key: 'movimientos', label: 'Movimientos', title: 'Historial de la dotación: entradas, entregas, devoluciones, bajas y ajustes' },
];

// Una frase corta arriba de cada pestaña: qué se está viendo (Leidy, 2026-12-15: máximo ocho palabras).
const FRASE: Record<Pestana, React.ReactNode> = {
  resumen: 'Lo que pide atención hoy.',
  contratos: 'Qué tiene cada puesto de cada contrato.',
  armas: 'Todas las armas, una por fila.',
  existencias: (
    <>Toda la dotación: <PuntoSitio sitio="rastrillo" /> en el rastrillo y <PuntoSitio sitio="entregado" /> entregada.</>
  ),
  tenencias: 'Lo que tiene hoy cada guardia o puesto.',
  movimientos: 'Cada entrada, entrega, devolución y baja de dotación.',
};

const COLOR_CADUCIDAD = {
  VENCIDO: { bg: '#fed7d7', fg: '#c53030' },
  POR_VENCER_30: { bg: '#feebc8', fg: '#c05621' },
  POR_VENCER_90: { bg: '#fefcbf', fg: '#975a16' },
  VIGENTE: { bg: '#c6f6d5', fg: '#276749' },
} as const;

const ROJO = '#c53030';
const VERDE = '#276749';
const AZUL = '#2b6cb0';
const lista: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 };
const filaLista: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: '0.88rem', alignItems: 'center' };
const tranquilo: React.CSSProperties = { margin: 0, color: '#718096', fontSize: '0.88rem' };
// Botón de la cabecera de una tarjeta: más bajo que el de la página para no competir con el título.
const botonTarjeta: React.CSSProperties = { padding: '6px 12px', fontSize: '0.82rem', whiteSpace: 'nowrap' };
const enlaceMas: React.CSSProperties = { background: 'none', border: 0, padding: 0, marginTop: 10, cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, color: AZUL, alignSelf: 'flex-start' };

/** Dónde están las armas que no son de baja: en el rastrillo (se pueden entregar), entregadas y fuera de servicio. */
function repartoArmas(d: ResumenInventario): ParteReparto[] {
  const fuera = d.rastrillo.armasNoOperativas + d.rastrillo.armasEnMantenimiento;
  return [
    { n: d.rastrillo.armasOperativas, texto: 'en el rastrillo', sitio: 'rastrillo' },
    { n: d.armas.asignadas, texto: d.armas.asignadas === 1 ? 'entregada' : 'entregadas', sitio: 'entregado' },
    { n: fuera, texto: 'fuera de servicio', sitio: 'fuera' },
  ];
}

/** Resumen: cifras de hoy arriba (cada una abre su lista) y debajo una tarjeta por cada cosa que pide atención. Nada se escribe aquí. */
function ResumenTab({
  datos,
  error,
  recarga,
  puedeEscribir,
  onIr,
  onInspeccionar,
}: {
  datos: ResumenInventario | null;
  error: string;
  recarga: number;
  puedeEscribir: boolean;
  onIr: (p: Pestana, extra?: Record<string, string>) => void;
  onInspeccionar: () => void;
}) {
  const [plan, setPlan] = useState<PlanCaducidad | null>(null);

  useEffect(() => {
    // La caducidad es un extra: si falla, el resumen sigue sin ella.
    getCaducidad().then(setPlan).catch(() => setPlan(null));
  }, [recarga]);

  if (error) return <div className="form-error">{error}</div>;
  if (!datos) return <div className="loading-state">Cargando…</div>;

  const { articulos: a, armas: r, inspecciones: insp, caducidad: cad } = datos;
  if (a.total === 0 && r.total === 0) {
    return (
      <div className="admin-section">
        <div className="empty-state">
          El inventario está vacío. Registra cada arma por su serie en{' '}
          <button type="button" className="enlace-tabla" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => onIr('armas')}>Armas</button>{' '}
          y crea la dotación que manejas (uniformes por talla, chalecos, radios, munición) en{' '}
          <button type="button" className="enlace-tabla" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => onIr('existencias')}>Dotación</button>.
        </div>
      </div>
    );
  }

  const unidadesAReponer = datos.reposicion.reduce((n, x) => n + x.reponer, 0);
  const hayCaducidad = cad.vencidas + cad.vencen30 + cad.vencen90 + cad.vigentes > 0;
  const irAPermisos = () => document.getElementById('resumen-permisos')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const conPlan = plan && plan.articulos.length > 0;
  // Solo lleva tarjeta lo que pide hacer algo; lo que está al día va en una línea discreta al final (sin tarjetas vacías).
  const verNoOperativas = r.total > 0 && datos.noOperativas.length > 0;
  const verInspecciones = r.total > 0 && insp.pendientes > 0;
  const verPermisos = r.total > 0 && datos.permisos.length > 0;
  const verReponer = datos.reposicion.length > 0;
  const nTarjetas = [datos.contratosTerminados.length > 0, verNoOperativas, verInspecciones, verPermisos, verReponer, !!conPlan].filter(Boolean).length;
  // Dos columnas que se apilan solas (cada tarjeta mide lo que su lista): una tarjeta corta ya no se estira a la altura de su
  // vecina ni deja un hueco en blanco. Con una sola tarjeta, ancho completo.
  const claseRejilla = nTarjetas === 1 ? 'inv-tarjetas inv-tarjetas--una' : 'inv-tarjetas';
  const alDia: { clave: string; titulo: string; texto?: string; id?: string }[] = [];
  if (r.total > 0 && !verNoOperativas) alDia.push({ clave: 'armas', titulo: 'Armas', texto: 'ninguna en mantenimiento, con permiso vencido ni marcada «no apta» (la inspección se cuenta aparte)' });
  if (r.total > 0 && !verInspecciones) alDia.push({ clave: 'insp', titulo: 'Inspecciones', texto: `todas hechas en los últimos ${insp.plazoMeses} meses` });
  if (r.total > 0 && !verPermisos) alDia.push({ clave: 'permisos', id: 'resumen-permisos', titulo: 'Permisos', texto: `ninguno vence en 90 días${r.sinPermiso > 0 ? ` (${r.sinPermiso} ${r.sinPermiso === 1 ? 'arma sin permiso registrado' : 'armas sin permiso registrado'})` : ''}` });
  if (!verReponer) alDia.push({ clave: 'reponer', titulo: 'Dotación', texto: 'todo sobre su mínimo' });

  return (
    <div className="dash-pila">
      <FilaCifras soloMaterial={r.total === 0}>
        {r.total > 0 && (
          <GrupoCifras
            titulo="Armas"
            icono="armas"
            // La leyenda de la barra va a lo ancho del grupo: dentro de la celda se partía en tres renglones y dejaba en blanco
            // el resto de la franja.
            pie={
              <button type="button" className="inv-grupo-pie" onClick={() => onIr('armas')} title="Ver todas las armas">
                <span className="inv-leyenda">
                  {repartoArmas(datos).filter((p) => p.n > 0).map((p) => (
                    <span key={p.sitio}><PuntoSitio sitio={p.sitio} /> {p.n} {p.texto}</span>
                  ))}
                </span>
              </button>
            }
          >
            <CifraInv titulo="En total" valor={r.total} reparto={repartoArmas(datos)} onClick={() => onIr('armas')} />
            <CifraInv
              titulo="En mantenimiento"
              valor={r.mantenimiento}
              tono={r.mantenimiento > 0 ? 'ambar' : 'ok'}
              soloDetalle
              detalle={r.mantenimiento > 0 ? 'Fuera de servicio' : 'Ninguna'}
              onClick={() => onIr('armas', { filtro: 'enMantenimiento' })}
            />
          </GrupoCifras>
        )}
        {r.total > 0 && (
          <GrupoCifras titulo="Pendientes de armas" icono="atender">
            <CifraInv
              titulo="Por inspeccionar"
              valor={insp.pendientes}
              tono={insp.pendientes > 0 ? 'ambar' : 'ok'}
              detalle={insp.pendientes > 0 ? `Plazo: cada ${insp.plazoMeses} meses` : "Todas al día"}
              onClick={() => onIr('armas', { filtro: 'inspeccionPendiente' })}
            />
            <CifraInv
              titulo="Permiso vencido"
              valor={r.permisosVencidos}
              tono={r.permisosVencidos > 0 ? 'rojo' : 'ok'}
              detalle={r.permisosVencidos > 0 ? 'Por renovar' : 'Ninguno'}
              onClick={irAPermisos}
            />
            <CifraInv
              titulo="Vence en 90 días"
              valor={r.permisosPorVencer}
              tono={r.permisosPorVencer > 0 ? 'ambar' : 'ok'}
              detalle={r.permisosPorVencer > 0 ? 'Por renovar pronto' : 'Ninguno'}
              onClick={irAPermisos}
            />
          </GrupoCifras>
        )}
        <GrupoCifras titulo="Dotación" icono="material" una={!hayCaducidad}>
          <CifraInv
            titulo="Por reponer"
            valor={a.porReponer}
            tono={a.porReponer > 0 ? 'ambar' : 'ok'}
            detalle={a.porReponer > 0 ? `Faltan ${unidadesAReponer} ${unidadesAReponer === 1 ? 'unidad' : 'unidades'}` : 'Todo sobre el mínimo'}
            onClick={() => onIr('existencias', { filtro: 'reponer' })}
          />
          {hayCaducidad && (
            <CifraInv
              titulo="Unidades vencidas"
              valor={cad.vencidas}
              tono={cad.vencidas > 0 ? 'rojo' : cad.vencen30 > 0 ? 'ambar' : 'ok'}
              soloDetalle={cad.vencidas === 0}
              detalle={cad.vencen30 > 0 ? `${cad.vencen30} ${cad.vencen30 === 1 ? 'vence' : 'vencen'} en 30 días` : 'Nada vence en 30 días'}
              onClick={() => onIr('tenencias', { filtro: 'vencidos' })}
            />
          )}
        </GrupoCifras>
      </FilaCifras>

      {nTarjetas > 0 && <div className={`inv ${claseRejilla}`}>
        {datos.contratosTerminados.length > 0 && (
          <Tarjeta
            titulo="Contratos terminados sin retirar"
            hint="Sus puestos aún tienen armas o dotación: devuélvelo al rastrillo."
            accion={<button type="button" className="btn-secondary" style={botonTarjeta} onClick={() => onIr('contratos', { filtro: 'terminados' })}>Ver y retirar</button>}
          >
            <ul style={lista} data-testid="tarjeta-contratos-terminados">
              {datos.contratosTerminados.slice(0, 5).map((c, i) => (
                <li key={i} style={filaLista}>
                  <span><strong style={{ fontWeight: 600 }}>{c.entidad || c.puesto}</strong> <span style={{ color: '#718096' }}>· {c.contratoNumero ? `Contrato ${c.contratoNumero}` : 'sin contrato'}{c.entidad && c.puesto && c.puesto !== c.entidad ? ` · puesto ${c.puesto}` : ''}</span></span>
                  <span style={{ color: ROJO, whiteSpace: 'nowrap' }}>
                    {[c.armas > 0 && `${c.armas} ${c.armas === 1 ? 'arma' : 'armas'}`, c.equipo > 0 && `${c.equipo} de dotación`].filter(Boolean).join(' y ')}
                  </span>
                </li>
              ))}
              {datos.contratosTerminados.length > 5 && <li style={tranquilo}>y {datos.contratosTerminados.length - 5} más</li>}
            </ul>
          </Tarjeta>
        )}

        {verNoOperativas && (
          <Tarjeta
            titulo="Armas que no se pueden entregar"
            hint="Por qué cada una no se puede entregar."
            accion={<button type="button" className="btn-secondary" style={botonTarjeta} onClick={() => onIr('armas', { filtro: 'noOperativas' })}>Ver armas</button>}
          >
            {datos.noOperativas.length === 0 ? (
              <p style={tranquilo}>Todas las armas se pueden entregar.</p>
            ) : (
              <ul style={lista}>
                {datos.noOperativas.slice(0, 5).map((x) => (
                  <li key={x.id} style={{ ...filaLista, alignItems: 'flex-start' }}>
                    <span className="inv-serie">{x.serie}</span>
                    <span style={{ color: '#4a5568', textAlign: 'right' }}>{x.motivos.join(' · ')}</span>
                  </li>
                ))}
                {datos.noOperativas.length > 5 && <li style={tranquilo}>y {datos.noOperativas.length - 5} más</li>}
              </ul>
            )}
            {r.sinMantenimiento > 0 && (
              <p style={{ ...tranquilo, fontSize: '0.78rem', marginTop: 10 }}>{r.sinMantenimiento} {r.sinMantenimiento === 1 ? 'arma no tiene' : 'armas no tienen'} ningún mantenimiento registrado.</p>
            )}
          </Tarjeta>
        )}

        {verInspecciones && (
          <Tarjeta
            titulo="Inspecciones pendientes"
            hint={insp.pendientes > 0 ? `Nunca inspeccionadas o con más de ${insp.plazoMeses} meses sin inspección.` : undefined}
            accion={puedeEscribir && insp.pendientes > 0 ? (
              <button type="button" className="auth-btn" onClick={onInspeccionar} style={{ ...botonTarjeta, display: 'inline-flex', alignItems: 'center', gap: 6 }}><ClipboardCheck size={14} /> Registrar</button>
            ) : undefined}
          >
            <div data-testid="tarjeta-inspecciones" style={{ display: 'flex', flexDirection: 'column' }}>
              {insp.pendientes === 0 ? (
                <p style={tranquilo}>Todas las armas se inspeccionaron en los últimos {insp.plazoMeses} meses.</p>
              ) : (
                <>
                  <ul style={lista}>
                    {insp.lista.slice(0, 5).map((x) => (
                      <li key={x.id} style={filaLista}>
                        <span className="inv-arma"><span className="inv-serie">{x.serie}</span><small>{x.tiene}</small></span>
                        <span style={{ color: ROJO, whiteSpace: 'nowrap' }}>{x.ultima == null ? 'Nunca' : haceCuanto(x.dias)}</span>
                      </li>
                    ))}
                  </ul>
                  {insp.pendientes > 5 && <button type="button" style={enlaceMas} onClick={() => onIr('armas', { filtro: 'inspeccionPendiente' })}>Ver las {insp.pendientes}</button>}
                </>
              )}
            </div>
          </Tarjeta>
        )}

        {verPermisos && (
          <div id="resumen-permisos" style={{ display: 'grid' }}>
            <Tarjeta
              titulo="Permisos que vencen"
              hint="Tenencia y porte vencidos o que vencen en los próximos 90 días, y dónde está cada arma."
              accion={datos.permisos.length > 0 && datos.permisos.every((p) => p.tipo === 'TENENCIA') ? (
                <button type="button" className="btn-secondary" style={botonTarjeta} onClick={() => onIr('armas', { filtro: r.permisosVencidos > 0 && r.permisosPorVencer === 0 ? 'permisoVencido' : r.permisosVencidos === 0 ? 'permisoPorVencer' : 'permisoEnRiesgo' })}>Ver armas</button>
              ) : undefined}
            >
              {datos.permisos.length === 0 ? (
                <p style={tranquilo}>
                  Ningún permiso vence en los próximos 90 días.
                  {r.sinPermiso > 0 && ` ${r.sinPermiso} ${r.sinPermiso === 1 ? 'arma no tiene' : 'armas no tienen'} permiso registrado.`}
                </p>
              ) : (
                <ul style={lista}>
                  {datos.permisos.map((p) => (
                    <li key={`${p.id}-${p.tipo}`} style={filaLista}>
                      <span className="inv-arma">
                        <button type="button" className="inv-serie enlace-tabla" style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }} title="Ver esta arma" onClick={() => onIr('armas', { buscar: p.serie })}>{p.serie}</button>
                        <small>{p.tiene}</small>
                        <small>{CLASE_ARMA_LABEL[p.clase]}, {p.tipo === 'PORTE' ? 'permiso de porte' : 'permiso de tenencia'}</small>
                      </span>
                      <span className="status-badge" style={{ background: COLOR_PERMISO[p.permiso].bg, color: COLOR_PERMISO[p.permiso].fg, whiteSpace: 'nowrap' }}>
                        {ESTADO_PERMISO_LABEL[p.permiso]} · {formatoFecha(p.permisoVence)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
          </div>
        )}

        {verReponer && (<Tarjeta
          titulo="Dotación por reponer"
          hint={datos.reposicion.length > 0 ? 'Artículos agotados o por debajo de su mínimo.' : undefined}
          accion={datos.reposicion.length > 0 ? <button type="button" className="btn-secondary" style={botonTarjeta} onClick={() => onIr('existencias', { filtro: 'reponer' })}>Ver dotación</button> : undefined}
        >
          {datos.reposicion.length === 0 ? (
            <p style={tranquilo}>Toda la dotación está sobre su mínimo.</p>
          ) : (
            <ul style={lista}>
              {datos.reposicion.map((x) => (
                <li key={x.id} style={filaLista}>
                  <span className="inv-arma"><strong style={{ fontWeight: 600 }}>{nombreArticulo(x.nombre, x.variante)}</strong><small>{TIPO_ARTICULO_LABEL[x.tipo]}</small></span>
                  <span style={{ color: x.enBodega <= 0 ? ROJO : '#c05621', whiteSpace: 'nowrap' }}>
                    {x.enBodega <= 0 ? 'Agotado' : `Quedan ${x.enBodega}`}{x.reponer > 0 && ` · reponer ${x.reponer} ${pluralUnidad(x.unidad, x.reponer)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>)}

        {conPlan && (
          <Tarjeta
            titulo="Dotación que caduca"
            hint="Unidades por fecha de vencimiento."
            accion={plan!.totales.vencidas > 0 ? <button type="button" className="btn-secondary" style={botonTarjeta} onClick={() => onIr('tenencias', { filtro: 'vencidos' })} data-testid="ver-quien-vencidas">Quién los tiene</button> : undefined}
          >
            <ul style={{ ...lista, gap: 12 }}>
              {plan!.articulos.map((x) => (
                <li key={x.id} style={{ fontSize: '0.88rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <strong style={{ fontWeight: 600 }}>{nombreArticulo(x.nombre, x.variante)}</strong>
                    <span style={{ color: x.reponer > 0 ? '#c05621' : VERDE, fontWeight: 600, whiteSpace: 'nowrap' }}>{x.reponer > 0 ? `Reponer ${x.reponer}` : 'Al día'}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 5 }}>
                    {x.lotes.map((l, i) => (
                      <span key={i} className="status-badge" style={{ background: COLOR_CADUCIDAD[l.estado].bg, color: COLOR_CADUCIDAD[l.estado].fg }} title={`Entró el ${formatoFecha(l.entrada)}`}>
                        {l.cantidad} · {l.estado === 'VENCIDO' ? 'vencidas el' : 'vencen el'} {formatoFecha(l.vence)}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </Tarjeta>
        )}
      </div>}

      {alDia.length > 0 && (
        <ul className="inv inv-al-dia" aria-label="Lo que está al día">
          {alDia.map((x) => (
            <li key={x.clave} id={x.id}><CheckCircle2 size={15} aria-hidden="true" /> <span><strong>{x.titulo}</strong>{x.texto && `: ${x.texto}`}</span></li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Inventario de Operaciones: armas por serie y material (uniformes, chalecos, radios, munición) por cantidad, en el rastrillo y en
 * cada puesto. El saldo de la dotación se calcula siempre desde sus movimientos. Avisa por la campana cuando un artículo llega al
 * mínimo y marca los permisos de armas vencidos o por vencer.
 */
export default function InventarioPage() {
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('OPERACIONES');
  const [searchParams, setSearchParams] = useSearchParams();
  // «puestos» fue el nombre de «Por contrato» en la versión 2: se conserva el enlace.
  const pedidaCruda = searchParams.get('pestana');
  const pedida = (pedidaCruda === 'puestos' ? 'contratos' : pedidaCruda) as Pestana | null;
  const pestana: Pestana = PESTANAS_BASE.some((t) => t.key === pedida) ? (pedida as Pestana) : 'resumen';
  // `extra`: parámetros que viajan con el enlace (p. ej. filtro=enMantenimiento o buscar=<serie>); sin ellos se limpian los anteriores.
  const irA = useCallback(
    (p: Pestana, extra?: Record<string, string>) => {
      const next = new URLSearchParams(searchParams);
      next.delete('buscar'); // la búsqueda que traía el enlace solo valía para la pestaña de entonces
      next.delete('filtro');
      if (p === 'resumen') next.delete('pestana');
      else next.set('pestana', p);
      for (const [k, v] of Object.entries(extra ?? {})) next.set(k, v);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // Se suma cuando algo cambia en una pestaña para que las demás vuelvan a cargar.
  const [recarga, setRecarga] = useState(0);
  const cambio = () => setRecarga((n) => n + 1);

  const [articulos, setArticulos] = useState<Articulo[]>([]);
  const [puestosOpc, setPuestosOpc] = useState<PuestoOpcion[]>([]);
  const [crearArticulo, setCrearArticulo] = useState(false);
  const [crearArma, setCrearArma] = useState(false);
  const [inspeccionAbierta, setInspeccionAbierta] = useState(false);
  // Lo que se ve en la franja del rastrillo y en el Resumen: una sola lectura para toda la pantalla.
  const [resumen, setResumen] = useState<ResumenInventario | null>(null);
  const [errorResumen, setErrorResumen] = useState('');
  const [movimiento, setMovimiento] = useState<{ articuloId?: number; tipo?: TipoMovimiento; puestoId?: number } | null>(null);
  // Mensaje de éxito de lo último que se registró: se ve sobre cualquier pestaña, sin cambiar de pestaña.
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    getArticulos().then(setArticulos).catch(() => setArticulos([]));
    getResumenInventario()
      .then((d) => { setResumen(d); setErrorResumen(''); })
      .catch((err) => setErrorResumen(mensajeError(err, 'No se pudo cargar el resumen del inventario.')));
  }, [recarga]);
  useEffect(() => {
    getOpcionesBitacora()
      .then((o) => {
        // Un puesto puede salir en más de un contrato: se deja una sola vez. `grupo` es la entidad, para agrupar el selector.
        const vistos = new Set<number>();
        const lista: PuestoOpcion[] = [];
        for (const c of o) {
          for (const p of c.puestos) {
            if (vistos.has(p.id)) continue;
            vistos.add(p.id);
            lista.push({ id: p.id, texto: `${c.entidadNombre} — ${p.nombre}`, grupo: c.entidadNombre, nombre: p.nombre });
          }
        }
        setPuestosOpc(lista);
      })
      .catch(() => setPuestosOpc([]));
  }, []);

  const activos = useMemo(() => articulos.filter((a) => a.activo), [articulos]);

  // Cada pestaña tiene su acción arriba: en Armas, «Nueva arma»; en la dotación, registrar un movimiento (y en Dotación, crear un
  // artículo). Resumen y Por contrato no llevan botones arriba: sus acciones están en cada tarjeta o fila.
  const botonMovimiento = (
    <button className="btn-secondary" onClick={() => setMovimiento({})} style={{ display: 'flex', alignItems: 'center', gap: 6 }} title="Entrada, entrega, devolución, baja o ajuste de dotación">
      <ArrowLeftRight size={15} /> Registrar movimiento
    </button>
  );
  const acciones = !puedeEscribir ? undefined : pestana === 'armas' ? (
    <button className="auth-btn" onClick={() => setCrearArma(true)} title="Registrar un arma que entra por primera vez a la empresa"><Plus size={16} /> Nueva arma</button>
  ) : pestana === 'existencias' ? (
    <>
      {botonMovimiento}
      <button className="auth-btn" onClick={() => setCrearArticulo(true)} title="Crear un uniforme (una talla), chaleco, radio o munición"><Plus size={16} /> Nuevo artículo</button>
    </>
  ) : pestana === 'tenencias' || pestana === 'movimientos' ? botonMovimiento : undefined;

  return (
    <div className="page-container">
      <OperacionesPageHeader
        pantalla="inventario"
        title="Inventario"
        description="Armas y dotación: el rastrillo (la armería de Gemeseg, donde están las armas que no están en un puesto), los puestos y lo que toca revisar."
        actions={acciones}
      />
      <RastrilloFranja
        datos={resumen}
        onVerArmas={() => irA('armas', { filtro: 'rastrillo' })}
        onVerArmasNoOperativas={() => irA('armas', { filtro: 'rastrilloFuera' })}
        onVerMaterial={() => irA('existencias')}
      />
      <PageTabs tabs={PESTANAS_BASE} value={pestana} onChange={(p) => irA(p)} label="Secciones del inventario" />
      <div className="inv-frase" data-testid="frase-pestana">
        <span className="inv-frase-texto">{FRASE[pestana]}</span>
        {pestana === 'armas' && resumen && resumen.armas.total > 0 && <Reparto total={resumen.armas.total} unidad={resumen.armas.total === 1 ? 'arma' : 'armas'} partes={repartoArmas(resumen)} conPuntos />}
      </div>
      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}

      {pestana === 'resumen' && (
        <ResumenTab datos={resumen} error={errorResumen} recarga={recarga} puedeEscribir={puedeEscribir} onIr={irA} onInspeccionar={() => setInspeccionAbierta(true)} />
      )}
      {pestana === 'contratos' && (
        <PuestosTab
          puedeEscribir={puedeEscribir}
          recarga={recarga}
          buscarInicial={searchParams.get('buscar') ?? undefined}
          filtroInicial={searchParams.get('filtro') ?? undefined}
          onAviso={setAviso}
          onCambio={cambio}
          onMovimiento={(inicial) => setMovimiento(inicial)}
        />
      )}
      {pestana === 'existencias' && (
        <ExistenciasTab
          puedeEscribir={puedeEscribir}
          recarga={recarga}
          crearAbierto={crearArticulo}
          onCrearCerrado={() => setCrearArticulo(false)}
          onMovimiento={(articuloId, tipo) => setMovimiento({ articuloId, tipo })}
          onCambio={cambio}
          onAviso={setAviso}
        />
      )}
      {pestana === 'armas' && (
        <ArmasTab
          puedeEscribir={puedeEscribir}
          puestos={puestosOpc}
          recarga={recarga}
          crearAbierto={crearArma}
          onCrearCerrado={() => setCrearArma(false)}
          onAviso={setAviso}
          onCambio={cambio}
        />
      )}
      {pestana === 'tenencias' && (
        <TenenciasTab recarga={recarga} filtroInicial={searchParams.get('filtro') ?? undefined} onVerArma={(s) => irA('armas', { buscar: s })} />
      )}
      {pestana === 'movimientos' && <MovimientosTab recarga={recarga} />}

      {movimiento && (
        <MovimientoModal
          articulos={activos}
          puestos={puestosOpc}
          inicial={movimiento}
          onClose={() => setMovimiento(null)}
          onSaved={(texto) => { setMovimiento(null); setAviso(texto); cambio(); }}
        />
      )}
      {inspeccionAbierta && resumen && (
        <InspeccionLoteModal
          armas={resumen.inspecciones.lista.map((x) => ({ id: x.id, serie: x.serie, clase: x.clase, tiene: x.tiene, dias: x.dias, estado: x.ultima == null ? 'SIN_REGISTRO' : 'VENCIDO' }))}
          titulo="Registrar las inspecciones pendientes"
          onClose={() => setInspeccionAbierta(false)}
          onSaved={(texto) => { setInspeccionAbierta(false); setAviso(texto); cambio(); }}
        />
      )}
    </div>
  );
}
