import { useEffect, useState, type CSSProperties } from 'react';
import { SinDatos, Tarjeta } from '../../../components/ventas/dashboard/DashboardBits';
import { type ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import TablaFiltrableColumnas from '../../../components/contratacion-publica/TablaFiltrableColumnas';
import { SeccionCP } from '../../../components/contratacion-publica/GraficosCP';
import { getInventarioCP } from '../../../services/inventario.service';
import type { InventarioCP, InventarioCPContrato } from '../../../types/inventario';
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

export function TabInventario({ nav }: { nav: NavCP }) {
  const [datos, setDatos] = useState<InventarioCP | null>(null);
  const [error, setError] = useState(false);
  const [intento, setIntento] = useState(0);
  // Las mismas fichas y columnas, vistas por tipo (revólver, pistola, escopeta) o por clase (letal, fogueo, traumática…).
  // Primero «Por clase» y abierta por defecto (Leidy, 2026-12-21).
  const [vista, setVista] = useState<Vista>('clase');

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
  // Una sola regla explicada: «Entregadas» son TODAS las armas que hay en puestos de cualquier contrato; el Dashboard solo cuenta las de
  // órdenes vigentes hoy. La diferencia son las de contratos terminados, por iniciar o sin fechas (2026-12-22).
  const armasDe = (f: (c: InventarioCPContrato) => boolean) => datos.contratos.filter(f).reduce((n, c) => n + c.total, 0);
  const enVigentes = armasDe((c) => !c.terminado && !c.porIniciar && !c.sinFechas);
  const enTerminados = armasDe((c) => c.terminado);
  const enPorIniciar = armasDe((c) => !c.terminado && !!c.porIniciar);
  const enSinFechas = armasDe((c) => !c.terminado && !c.porIniciar && c.sinFechas);
  const sinClaseVigentes = datos.contratos.filter((c) => !c.terminado && !c.porIniciar && !c.sinFechas).reduce((n, c) => n + (c.porCategoria?.SIN_CLASE ?? 0), 0);
  const reglaCifras = `«Entregadas» (${t.entregadas}) son todas las armas que están en puestos de contratos: ${enVigentes} en contratos vigentes hoy${sinClaseVigentes ? ` (el Dashboard cuenta ${enVigentes - sinClaseVigentes}: no incluye ${sinClaseVigentes} sin clasificar)` : ""}`
    + `${enPorIniciar ? `, ${enPorIniciar} en contratos por iniciar` : ''}${enSinFechas ? `, ${enSinFechas} en órdenes sin fechas` : ''}${enTerminados ? ` y ${enTerminados} en contratos ya terminados (por retirar)` : ''}. `
    + 'El Dashboard solo cuenta las armas de los contratos vigentes hoy.';
  const claves = vista === 'tipo' ? ORDEN_TIPOS : ORDEN_CLASES;
  const fichas = claves
    .map((k) => {
      const x = vista === 'tipo' ? datos.tipos.find((y) => y.clase === k) : datos.categorias?.find((y) => y.categoria === k);
      return { k, entregadas: x?.entregadas ?? 0, libres: x?.libres ?? 0, fuera: x?.fuera ?? 0, sinPuesto: x?.sinPuesto ?? 0 };
    })
    // «Otra» y «Sin clasificar» solo salen si tienen armas; así las fichas siempre suman el total de «Todas».
    .filter((x) => !['OTRA', 'SIN_CLASE'].includes(x.k) || x.entregadas + x.libres + x.fuera + x.sinPuesto > 0);

  const numCol = (k: string): ColumnaTabla<InventarioCPContrato> => {
    const g = (c: InventarioCPContrato) => (vista === 'tipo' ? c.porClase[k] : c.porCategoria?.[k]) ?? 0;
    return {
      key: `${vista}-${k.toLowerCase()}`, etiqueta: tonoDe(vista, k).plural, derecha: true,
      // El ancho sigue al título (en mayúsculas más el ícono del filtro) para que no se corte: «Letales móviles» pide más que «De fogueo».
      envolverTitulo: true,
      ancho: Math.max(100, Math.ceil(Math.max(...tonoDe(vista, k).plural.split(' ').map((w) => w.length)) * 8 + 50)),
      filtro: { tipo: 'numero', getValue: g },
      celda: (c) => (g(c) > 0 ? g(c) : <span style={{ color: '#a0aec0' }}>—</span>),
    };
  };
  const columnas: ColumnaTabla<InventarioCPContrato>[] = [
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
    {
      key: 'total', etiqueta: 'Total', derecha: true, total: true, ancho: 100,
      filtro: { tipo: 'numero', getValue: (c) => c.total },
      celda: (c) => c.total,
    },
  ];

  return (
    <div className="dash-pila">
      <SeccionCP titulo="Armas" texto="Entregadas en contratos y libres en el rastrillo."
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
        {hayFiltros && <p className="cp3-pie">Con los filtros de arriba, «Entregadas» cuenta solo lo de esos contratos; las libres no cambian.</p>}
      </SeccionCP>

      <SeccionCP titulo="Por contrato" texto="Qué armas tiene cada contrato u orden.">
        <Tarjeta
          titulo="Armas entregadas por contrato u orden"
          hint="Abre un contrato con la flecha para ver sus armas. Arrastra el borde de una columna para cambiar su ancho."
          hoy
          accion={datos.contratos.length > 0 ? <BotonIr onClick={() => nav.ruta('/contratacion-publica/inventario')}>Ver el inventario completo</BotonIr> : undefined}
        >
          {datos.contratos.length === 0 ? (
            <SinDatos texto={hayFiltros ? 'No hay armas entregadas en contratos con estos filtros.' : 'Todavía no hay armas entregadas en contratos.'} />
          ) : (
            <TablaFiltrableColumnas
              claveColumnas="cp-informe-inventario"
              filas={datos.contratos}
              columnas={columnas}
              clave={(c) => c.contratoId}
              titulo="Armas por contrato"
              vacio="No hay armas entregadas en contratos."
              nombreDetalle="armas"
              cerradoAlInicio
              margenFlotante
              nombreFila={(c) => `${c.entidad} ${c.numero ?? ''}`.trim()}
              detalle={(c) => c.armas.map((a) => ({
                clave: a.id,
                celdas: {
                  entidad: <span><span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{a.serie}</span> · {TONO_TIPO[a.clase]?.etiqueta ?? a.clase} · {(TONO_CLASE[a.categoria] ?? TONO_CLASE.SIN_CLASE).etiqueta}{[a.marca, a.modelo].filter(Boolean).length ? ` · ${[a.marca, a.modelo].filter(Boolean).join(' ')}` : ''}</span>,
                  orden: <span style={{ color: '#4a5568' }}>{a.puestoNombre}</span>,
                },
              }))}
              pie={<p className="cp3-pie">Total: {plural(t.contratos, 'contrato', 'contratos')} con {plural(t.entregadas, 'arma entregada', 'armas entregadas')}.</p>}
            />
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
    { k: 'ent', n: entregadas, et: 'Entregadas', ayuda: 'Armas asignadas a un puesto de un contrato' },
    { k: 'lib', n: libres, et: 'Libres', ayuda: 'En el rastrillo, listas para asignar' },
    { k: 'fue', n: fuera, et: 'Fuera de servicio', ayuda: 'En el rastrillo pero no operativas (permiso, mantenimiento o inspección)' },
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
