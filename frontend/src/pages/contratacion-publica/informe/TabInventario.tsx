import { useEffect, useState, type CSSProperties } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { SinDatos, Tarjeta } from '../../../components/ventas/dashboard/DashboardBits';
import { type ColumnaTabla, type FilaDetalle } from '../../../components/contratacion-publica/TablaFiltrable';
import TablaFiltrableColumnas from '../../../components/contratacion-publica/TablaFiltrableColumnas';
import { SeccionCP } from '../../../components/contratacion-publica/GraficosCP';
import { getInventarioCP } from '../../../services/inventario.service';
import type { DotacionDePuesto, FilaDotacion, InventarioCP, InventarioCPContrato } from '../../../types/inventario';
import { InsigniaMantenimiento, InsigniaPermiso } from '../../operaciones/inventario/EstadoArmaInsignias';
import DotacionContratoModal, { ARTICULO_LABEL, textoClase, textoTipo } from '../../../components/operaciones/DotacionContrato';
import { ESTADO_PERMISO_LABEL, SITUACION_MANTENIMIENTO_LABEL } from '../../../types/inventario';
import { resumenMaterial } from '../../operaciones/inventario/PuestosTab';
import '../../operaciones/inventario/inventario-contratos.css';
import { esSinNumero } from '../../../utils/textoNombre';
import { ORDEN_CLASES, ORDEN_TIPOS, TONO_CLASE, TONO_TIPO, type TonoArma } from '../../../utils/coloresArmas';
import { BotonIr, ETQ_REGION, plural, type NavCP } from './informeComun';

// Inventario dentro del Dashboard de Contratación Pública (2026-12-17): qué armas tiene cada contrato, de qué tipo y cuántas
// quedan libres. Solo lectura. Las cuentas las hace el servidor con las mismas lecturas del inventario de Operaciones
// (InventarioService.armasPorContratoCP). Responde al tipo de entidad y a la región de la barra; no depende del mes: es lo de hoy.

type Vista = 'tipo' | 'clase';
const tonoDe = (vista: Vista, k: string): TonoArma => (vista === 'tipo' ? TONO_TIPO : TONO_CLASE)[k] ?? TONO_TIPO.OTRA;
const sufijo = (c: InventarioCPContrato) => (c.terminado
  ? <span className="status-badge cp3-etiqueta-gris" title="El contrato ya terminó y aún tiene armas por retirar">Terminado</span>
  : c.porIniciar ? <span className="status-badge" style={{ background: '#ebf8ff', color: '#2c5282' }} title="Su fecha de inicio todavía no llega">Por iniciar</span>
  : c.sinFechas ? <span className="status-badge" style={{ background: '#fffbeb', color: '#92400e' }} title="Orden sin fechas reales, por completar">Sin fechas</span> : null);

const vigenciaDe = (c: InventarioCPContrato) => (c.terminado ? 'Terminado' : c.porIniciar ? 'Por iniciar' : c.sinFechas ? 'Sin fechas' : 'Vigente');
const CLASE_VIGENCIA: Record<string, string> = { Vigente: 'vigente', Terminado: 'terminado', 'Por iniciar': 'pendiente', 'Sin fechas': 'pendiente' };
const raya = <span style={{ color: '#a0aec0' }}>—</span>;

/** Suma la dotación de uno o varios puestos en la frase de siempre («2 chalecos · 5 uniformes»). */
function textoDotacion(puestos: DotacionDePuesto[]) {
  const suma = { chalecos: 0, uniformes: 0, municion: 0, otroEquipo: 0 };
  for (const p of puestos) for (const e of p.equipo) suma[e.categoria === 'CHALECO' ? 'chalecos' : e.categoria === 'UNIFORME' ? 'uniformes' : e.categoria === 'MUNICION' ? 'municion' : 'otroEquipo'] += e.cantidad;
  return resumenMaterial(suma);
}
/** El permiso que primero caduca de las armas del contrato. */
const primeraEnCaducar = (c: InventarioCPContrato) => c.armas.filter((a) => a.permisoVence).sort((a, b) => a.permisoVence!.localeCompare(b.permisoVence!))[0];
/** Las situaciones de mantenimiento de las armas del contrato, con cuántas hay en cada una. */
const situacionesDe = (c: InventarioCPContrato) =>
  (['NO_APTA', 'VENCIDO', 'EN_MANTENIMIENTO', 'AL_DIA', 'SIN_DATO'] as const).map((s) => ({ s, n: c.armas.filter((a) => a.situacionMantenimiento === s).length })).filter((x) => x.n > 0);
const municionesDe = (c: InventarioCPContrato) => c.armas.reduce((n, a) => n + (a.municiones ?? 0), 0) + c.filas.filter((f) => f.articulo === 'MUNICION').reduce((n, f) => n + f.cantidad, 0);
/** Chalecos (filas del listado) y lo demás que tienen los puestos (uniformes y otro equipo). */
function dotacionDeContrato(c: InventarioCPContrato) {
  const chalecos = c.filas.filter((f) => f.articulo === 'CHALECO').length;
  const otros = c.dotacion.flatMap((d) => d.equipo).filter((e) => e.categoria !== 'CHALECO' && e.categoria !== 'MUNICION');
  return resumenMaterial({ chalecos, municion: 0, uniformes: otros.filter((e) => e.categoria === 'UNIFORME').reduce((n, e) => n + e.cantidad, 0), otroEquipo: otros.filter((e) => e.categoria !== 'UNIFORME').reduce((n, e) => n + e.cantidad, 0) });
}
const sinSerie = <span style={{ color: '#718096', fontStyle: 'italic' }}>Sin serie</span>;

/** `completo` (Inventario de CP): además de las armas por clase o tipo, la vigencia, la dotación, la caducidad y las municiones. */
export function TabInventario({ nav, completo = false }: { nav: NavCP; completo?: boolean }) {
  const [datos, setDatos] = useState<InventarioCP | null>(null);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  const [dotacion, setDotacion] = useState<number | null>(null);
  // Las mismas fichas y columnas, vistas por tipo (revólver, pistola, escopeta) o por clase (letal, fogueo, traumática…).
  // Primero «Por clase» y abierta por defecto (Leidy, 2026-12-21).
  const [vista, setVista] = useEstadoRecordado<Vista>('vista', 'clase');

  useEffect(() => {
    let vigente = true;
    setDatos(null);
    setError(false);
    getInventarioCP({ tipo: nav.tipo, region: nav.region })
      .then((d) => { if (vigente) setDatos(d); })
      .catch((err) => { console.error(err); if (vigente) setError(true); });
    return () => { vigente = false; };
  }, [nav.tipo, nav.region, intento]);

  if (error) {
    return (
      <div className="admin-section" style={{ marginTop: 16 }}>
        <p style={{ margin: 0, color: '#718096' }}>No se pudo cargar el inventario.</p>
        <button type="button" className="btn-secondary" onClick={() => setIntento((n) => n + 1)} style={{ marginTop: 10, padding: '8px 16px', fontSize: '0.9rem' }}>Reintentar</button>
      </div>
    );
  }
  if (!datos) return <div className="loading-state">Cargando...</div>;

  const hayFiltros = !!(nav.tipo || nav.region);
  const t = datos.totales;
  // Una sola regla explicada: «En contratos» son TODAS las armas de la dotación de cualquier contrato; el Dashboard solo cuenta las de
  // órdenes vigentes hoy. La diferencia son las de contratos terminados, por iniciar o sin fechas (2026-12-22).
  const armasDe = (f: (c: InventarioCPContrato) => boolean) => datos.contratos.filter(f).reduce((n, c) => n + c.total, 0);
  const enVigentes = armasDe((c) => !c.terminado && !c.porIniciar && !c.sinFechas);
  const enTerminados = armasDe((c) => c.terminado);
  const enPorIniciar = armasDe((c) => !c.terminado && !!c.porIniciar);
  const enSinFechas = armasDe((c) => !c.terminado && !c.porIniciar && c.sinFechas);
  const sinClaseVigentes = datos.contratos.filter((c) => !c.terminado && !c.porIniciar && !c.sinFechas).reduce((n, c) => n + (c.porCategoria?.SIN_CLASE ?? 0), 0);
  const reglaCifras = `«En contratos» (${t.entregadas}) son las armas de la dotación de todos los contratos${t.sinSerie ? `, incluidas ${t.sinSerie} sin serie` : ''}: ${enVigentes} en contratos vigentes hoy${sinClaseVigentes ? ` (el Dashboard cuenta ${enVigentes - sinClaseVigentes}: no incluye ${sinClaseVigentes} sin clasificar)` : ""}`
    + `${enPorIniciar ? `, ${enPorIniciar} en contratos por iniciar` : ''}${enSinFechas ? `, ${enSinFechas} en órdenes sin fechas` : ''}${enTerminados ? ` y ${enTerminados} en contratos ya terminados (por retirar)` : ''}. `
    + 'El Dashboard solo cuenta las armas de los contratos vigentes hoy.';
  const claves = vista === 'tipo' ? ORDEN_TIPOS : ORDEN_CLASES;
  const fichas = claves
    .map((k) => {
      const x = vista === 'tipo' ? datos.tipos.find((y) => y.clase === k) : datos.categorias?.find((y) => y.categoria === k);
      return { k, entregadas: x?.entregadas ?? 0, libres: x?.libres ?? 0, fuera: x?.fuera ?? 0, sinPuesto: x?.sinPuesto ?? 0 };
    })
    // «Otra» y «Sin clasificar» solo salen si tienen armas; así las fichas siempre suman el total de «Todas».
    .filter((x) => !['OTRA', 'SIN_CLASE', 'SIN_TIPO', 'NO_LETAL'].includes(x.k) || x.entregadas + x.libres + x.fuera + x.sinPuesto > 0);

  const cuantas = (c: InventarioCPContrato, k: string) => (vista === 'tipo' ? c.porClase[k] : c.porCategoria?.[k]) ?? 0;
  const numCol = (k: string): ColumnaTabla<InventarioCPContrato> => {
    const g = (c: InventarioCPContrato) => cuantas(c, k);
    return {
      key: `${vista}-${k.toLowerCase()}`, etiqueta: tonoDe(vista, k).plural, derecha: true,
      // El ancho sigue al título (en mayúsculas más el ícono del filtro) para que no se corte: «Letales móviles» pide más que «De fogueo».
      envolverTitulo: true,
      ancho: Math.max(100, Math.ceil(Math.max(...tonoDe(vista, k).plural.split(' ').map((w) => w.length)) * 8 + 50)),
      filtro: { tipo: 'numero', getValue: g },
      celda: (c) => (g(c) > 0 ? g(c) : <span style={{ color: '#a0aec0' }}>—</span>),
    };
  };
  const filasTabla = completo ? datos.contratos : datos.contratos.filter((c) => c.total > 0);
  const total: ColumnaTabla<InventarioCPContrato> = {
    key: 'total', etiqueta: 'Total', derecha: true, total: true, ancho: 100,
    filtro: { tipo: 'numero', getValue: (c) => c.total },
    celda: (c) => c.total,
  };
  const linkContrato = (c: InventarioCPContrato) => (
    <button type="button" className={`cp3-link${esSinNumero(c.numero) ? ' cp3-sin-numero' : ''}`} style={{ textAlign: 'left' }} title="Abrir el contrato" onClick={() => nav.ruta(`/contratacion-publica/contratos/${c.contratoId}`)}>{esSinNumero(c.numero) ? 'Sin número' : c.numero}</button>
  );
  const columnasCompletas: ColumnaTabla<InventarioCPContrato>[] = [
    {
      key: 'contrato', etiqueta: 'Contrato', ancho: 175, envolverTitulo: true,
      filtro: { tipo: 'texto', getValue: (c) => `${c.numero ?? ''} ${c.entidad} ${ETQ_REGION[c.region] ?? c.region}` },
      celda: (c) => <span>{linkContrato(c)}<span style={{ display: 'block', fontSize: '0.78rem', color: '#718096' }}>{c.entidad} · {ETQ_REGION[c.region] ?? c.region}</span></span>,
    },
    {
      key: 'vigencia', etiqueta: 'Vigencia', ancho: 112,
      filtro: { tipo: 'valores', getValues: (c) => ({ valor: vigenciaDe(c), etiqueta: vigenciaDe(c) }) },
      celda: (c) => <span className={`status-badge inv-vigencia inv-vigencia--${CLASE_VIGENCIA[vigenciaDe(c)]}`}>{vigenciaDe(c)}</span>,
    },
    // Las clases (o tipos) en una sola columna: cinco columnas más no caben junto a la dotación, la caducidad y las municiones.
    {
      key: `por-${vista}`, etiqueta: vista === 'clase' ? 'Por clase' : 'Por tipo', ancho: 145,
      filtro: { tipo: 'valores', getValues: (c) => fichas.filter((x) => cuantas(c, x.k) > 0).map((x) => ({ valor: x.k, etiqueta: tonoDe(vista, x.k).plural })) },
      celda: (c) => {
        const partes = fichas.filter((x) => cuantas(c, x.k) > 0);
        return partes.length ? <span>{partes.map((x) => <span key={x.k} style={{ display: 'block' }}>{cuantas(c, x.k)} {(cuantas(c, x.k) === 1 ? tonoDe(vista, x.k).etiqueta : tonoDe(vista, x.k).plural).toLowerCase()}</span>)}</span> : raya;
      },
    },
    total,
    {
      key: 'dotacion', etiqueta: 'Dotación', ancho: 170,
      filtro: { tipo: 'valores', getValues: (c) => (dotacionDeContrato(c) ? { valor: 'CON', etiqueta: 'Con dotación' } : { valor: 'SIN', etiqueta: 'Sin dotación' }) },
      celda: (c) => (
        <span>
          {dotacionDeContrato(c) && <span style={{ display: 'block' }}>{dotacionDeContrato(c)}</span>}
          <button type="button" className="cp3-link" style={{ textAlign: 'left' }} title="Ver y completar la dotación del contrato" onClick={() => setDotacion(c.contratoId)}>Ver listado</button>
        </span>
      ),
    },
    {
      key: 'permiso', etiqueta: 'Permiso', ancho: 130,
      filtro: {
        tipo: 'valores',
        vacio: 'Sin armas',
        getValues: (c) => c.armas.map((a) => ({ valor: a.permiso, etiqueta: ESTADO_PERMISO_LABEL[a.permiso] })),
      },
      // El de la fila es el que caduca primero; cada arma, al abrir.
      celda: (c) => { const a = primeraEnCaducar(c); return a ? <InsigniaPermiso permiso={a.permiso} dias={a.diasParaVencer} vence={a.permisoVence} /> : c.armas.length ? <InsigniaPermiso permiso="SIN_PERMISO" dias={null} /> : raya; },
    },
    {
      key: 'mantenimiento', etiqueta: 'Mantenimiento', ancho: 150, envolverTitulo: true,
      filtro: { tipo: 'valores', vacio: 'Sin armas', getValues: (c) => c.armas.map((a) => ({ valor: a.situacionMantenimiento, etiqueta: SITUACION_MANTENIMIENTO_LABEL[a.situacionMantenimiento] })) },
      celda: (c) => (c.armas.length ? <span>{situacionesDe(c).map((x) => <span key={x.s} style={{ display: 'block' }}>{x.n} {SITUACION_MANTENIMIENTO_LABEL[x.s].toLowerCase()}</span>)}</span> : raya),
    },
    {
      key: 'municiones', etiqueta: 'Municiones', derecha: true, ancho: 118,
      filtro: { tipo: 'numero', getValue: municionesDe },
      celda: (c) => municionesDe(c) || raya,
    },
  ];
  // Al abrir un contrato se ve su listado, una fila por artículo.
  const nombreArticulo = (f: FilaDotacion) => `${ARTICULO_LABEL[f.articulo]}${f.articulo === 'ARMA' ? ` · ${textoTipo(f.clase)} · ${textoClase(f.categoria)}` : ''}`;
  const detalleCompleto = (c: InventarioCPContrato): FilaDetalle[] => c.filas.map((f) => ({
    clave: f.id,
    celdas: {
      contrato: (
        <span>
          {f.articulo === 'MUNICION' ? null : <><span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{f.serie ?? sinSerie}</span> · </>}{nombreArticulo(f)}
          {[f.marca, f.arma?.modelo, f.arma?.calibre].filter(Boolean).length ? ` · ${[f.marca, f.arma?.modelo, f.arma?.calibre].filter(Boolean).join(' ')}` : ''}
          <span style={{ display: 'block', color: '#4a5568' }}>{f.puestoNombre ?? 'Todo el contrato'}{f.arma?.ciudad ? ` · ${f.arma.ciudad}` : ''}</span>
        </span>
      ),
      permiso: f.arma ? <InsigniaPermiso permiso={f.arma.permiso} dias={f.arma.diasParaVencer} vence={f.arma.permisoVence} /> : null,
      mantenimiento: f.arma ? <InsigniaMantenimiento situacion={f.arma.situacionMantenimiento} /> : null,
      municiones: f.articulo === 'MUNICION' ? f.cantidad : (f.arma?.municiones ?? null),
    },
  }));
  const columnas: ColumnaTabla<InventarioCPContrato>[] = completo ? columnasCompletas : [
    {
      key: 'entidad', etiqueta: 'Entidad', ancho: 130,
      filtro: { tipo: 'valores', getValues: (c) => ({ valor: c.entidad, etiqueta: c.entidad }) },
      celda: (c) => c.entidad,
    },
    {
      key: 'orden', etiqueta: 'Contrato', ancho: 135,
      filtro: { tipo: 'texto', getValue: (c) => c.numero ?? '' },
      celda: (c) => (
        <>
          <button type="button" className={`cp3-link${esSinNumero(c.numero) ? ' cp3-sin-numero' : ''}`} style={{ textAlign: 'left' }} title="Abrir el contrato" onClick={() => nav.ruta(`/contratacion-publica/contratos/${c.contratoId}`)}>{esSinNumero(c.numero) ? 'Sin número' : c.numero}</button> {sufijo(c)}
        </>
      ),
    },
    {
      key: 'region', etiqueta: 'Región', ancho: 94, nowrap: true,
      filtro: { tipo: 'valores', getValues: (c) => ({ valor: c.region, etiqueta: ETQ_REGION[c.region] ?? c.region }) },
      celda: (c) => ETQ_REGION[c.region] ?? c.region,
    },
    ...fichas.map((x) => numCol(x.k)),
    total,
  ];

  return (
    <div className="dash-pila">
      <SeccionCP titulo="Armas" texto="En la dotación de los contratos y libres en el rastrillo."
        accion={(
          <div className="cp3-seg" role="group" aria-label="Ver las armas por">
            <button type="button" aria-pressed={vista === 'clase'} onClick={() => setVista('clase')}>Por clase</button>
            <button type="button" aria-pressed={vista === 'tipo'} onClick={() => setVista('tipo')}>Por tipo</button>
          </div>
        )}>
        <div className="cp3-fichas">
          <Ficha titulo="Todas" total entregadas={t.entregadas} libres={t.libres} fuera={t.fuera ?? 0} sinPuesto={t.sinPuesto} />
          {fichas.map((x) => <Ficha key={x.k} titulo={tonoDe(vista, x.k).plural} tono={tonoDe(vista, x.k)} entregadas={x.entregadas} libres={x.libres} fuera={x.fuera} sinPuesto={x.sinPuesto} />)}
        </div>
        <p className="cp3-pie" data-testid="inventario-regla-cifras">{reglaCifras}</p>
        {hayFiltros && <p className="cp3-pie">Con los filtros de arriba, «En contratos» cuenta solo lo de esos contratos; las libres no cambian.</p>}
      </SeccionCP>

      <SeccionCP titulo="Por contrato" texto={completo ? 'Qué armas y dotación tiene cada contrato u orden.' : 'Qué armas tiene cada contrato u orden.'}>
        <Tarjeta
          titulo={completo ? 'Armas y dotación por contrato u orden' : 'Armas por contrato u orden'}
          hint="Abre un contrato con la flecha para ver sus armas. Arrastra el borde de una columna para cambiar su ancho."
          hoy
          accion={!completo && filasTabla.length > 0 ? <BotonIr onClick={() => nav.ruta('/contratacion-publica/inventario')}>Ver el inventario completo</BotonIr> : undefined}
        >
          {filasTabla.length === 0 ? (
            <SinDatos texto={hayFiltros ? 'No hay armas en contratos con estos filtros.' : 'Todavía no hay armas en contratos.'} />
          ) : (
            <TablaFiltrableColumnas
              claveColumnas={completo ? 'cp-inventario-armas' : 'cp-informe-inventario'}
              filas={filasTabla}
              columnas={columnas}
              clave={(c) => c.contratoId}
              titulo={completo ? 'Armas y dotación por contrato' : 'Armas por contrato'}
              vacio="No hay armas en contratos."
              nombreDetalle="armas"
              cerradoAlInicio
              margenFlotante
              nombreFila={(c) => `${c.entidad} ${c.numero ?? ''}`.trim()}
              detalle={completo ? detalleCompleto : (c) => c.filas.filter((f) => f.articulo === 'ARMA').map((f) => ({
                clave: f.id,
                celdas: {
                  entidad: <span><span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{f.serie ?? sinSerie}</span> · {textoTipo(f.clase)} · {textoClase(f.categoria)}{[f.marca, f.arma?.modelo].filter(Boolean).length ? ` · ${[f.marca, f.arma?.modelo].filter(Boolean).join(' ')}` : ''}</span>,
                  orden: <span style={{ color: '#4a5568' }}>{f.puestoNombre ?? 'Todo el contrato'}</span>,
                },
              }))}
              pie={<p className="cp3-pie">Total: {plural(t.contratos, 'contrato', 'contratos')} con {plural(t.entregadas, 'arma', 'armas')}.</p>}
            />
          )}
          {dotacion !== null && <DotacionContratoModal contratoId={dotacion} onClose={(cambio) => { setDotacion(null); if (cambio) setIntento((n) => n + 1); }} />}
          {completo && !!datos.dotacionSinContrato?.length && (
            <p className="cp3-pie">Además hay dotación anotada en lugares que no son un puesto de la aplicación: {datos.dotacionSinContrato.map((d) => `${d.puestoNombre} (${textoDotacion([d])})`).join(', ')}.</p>
          )}
        </Tarjeta>
      </SeccionCP>
    </div>
  );
}

/**
 * Ficha de un tipo o clase de arma: el total grande y una barra con lo que está entregado, libre en el rastrillo, fuera de servicio o sin puesto.
 * Todo arma cae en una sola parte de la barra, así que las fichas siempre suman la de «Todas las armas».
 */
function Ficha({ titulo, tono, total: esTotal, entregadas, libres, fuera, sinPuesto }: { titulo: string; tono?: TonoArma; total?: boolean; entregadas: number; libres: number; fuera: number; sinPuesto: number }) {
  const suma = entregadas + libres + fuera + sinPuesto;
  const pct = (n: number) => (suma > 0 ? `${(n / suma) * 100}%` : '0%');
  const estilo = (tono ? { '--ficha-fuerte': tono.fuerte, '--ficha-suave': tono.suave, '--ficha-borde': tono.borde } : undefined) as CSSProperties | undefined;
  const partes = [
    { k: 'ent', n: entregadas, et: 'En contratos', ayuda: 'Armas de la dotación de los contratos' },
    { k: 'lib', n: libres, et: 'Libres', ayuda: 'En el rastrillo, listas para asignar' },
    { k: 'fue', n: fuera, et: 'Fuera de servicio', ayuda: 'En el rastrillo, pero no se pueden entregar (permiso, mantenimiento o inspección)' },
    { k: 'sin', n: sinPuesto, et: 'Sin puesto', ayuda: 'Entregadas a un cliente pero sin puesto en la aplicación' },
  ];
  return (
    <div className={`cp3-ficha${esTotal ? ' cp3-ficha--total' : ''}`} style={estilo}>
      <div className="cp3-ficha-cab">
        <h3>{titulo}</h3>
        <span className="cp3-ficha-num">{suma}</span>
      </div>
      <div className="cp3-ficha-barra" role="img" aria-label={partes.filter((p) => p.n > 0).map((p) => `${p.n} ${p.et.toLowerCase()}`).join(', ') || 'Sin armas'}>
        {partes.map((p) => p.n > 0 && <span key={p.k} className={`cp3-ficha-seg cp3-ficha-seg--${p.k}`} style={{ width: pct(p.n) }} />)}
      </div>
      <ul className="cp3-ficha-leyenda">
        {partes.filter((p) => p.k === 'ent' || p.k === 'lib' || p.n > 0).map((p) => (
          <li key={p.k} title={p.ayuda}><i className={`cp3-ficha-punto cp3-ficha-seg--${p.k}`} aria-hidden /><strong>{p.n}</strong> {p.et.toLowerCase()}</li>
        ))}
      </ul>
    </div>
  );
}
