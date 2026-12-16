import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import AvisoDatosPendientes from '../../components/datos-pendientes/AvisoDatosPendientes';
import FilterField from '../../components/common/FilterField';
import FiltroFecha from '../../components/common/FiltroFecha';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta, dinero, formatoDia } from '../../components/ventas/dashboard/DashboardBits';
import { Dona } from '../../components/ventas/dashboard/DashboardGraficos';
import PageTabs from '../../components/common/PageTabs';
import DashboardPivot, { type ConfigPivot } from '../../components/ventas/dashboard/DashboardPivot';
import MapaProvinciasCP from '../../components/contratacion-publica/MapaProvinciasCP';
import PuestosPorTurno from '../../components/contratacion-publica/PuestosPorTurno';
import { getDashboardCP, getTablaDinamicaCP, type DashboardCP } from '../../services/contratacion-publica.service';
import { getUser } from '../../services/auth.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { usePerm } from '../../contexts/PermissionsContext';

// Dashboard de Contratación Pública (2026-11-18): todas las entidades juntas, con un filtro por
// tipo y el mismo periodo que el Dashboard de Ventas. Las cuentas las hace el servidor
// (cp-dashboard.util.ts); aquí solo se pinta. Cada tarjeta vacía dice qué falta cargar y
// lleva al lugar donde se carga.

type Tipo = '' | 'PUBLICA' | 'PRIVADA';
const PERIODO_INICIAL: FiltroFechaValor = { atajo: 'mes', ...rangoDeAtajo('mes') };
const MAX_FILAS = 8;

// Lo que le falta a una entidad se completa en la entidad o en su contrato.
const DATOS_DE_CONTRATO = ['Número del contrato', 'Fechas del contrato', 'Valor del contrato', 'Administrador del contrato'];

// Tabla dinámica de contratos (2026-12-09): el mismo componente de Ventas con las dimensiones de Contratación Pública.
const CONFIG_PIVOT_CP: ConfigPivot = {
  llave: 'cp-tabla-dinamica',
  filaInicial: 'entidad',
  dimensiones: [
    { clave: 'entidad', etiqueta: 'Entidad' },
    { clave: 'tipo', etiqueta: 'Pública o privada' },
    { clave: 'sector', etiqueta: 'Sector' },
    { clave: 'provincia', etiqueta: 'Provincia' },
    { clave: 'estado', etiqueta: 'Estado del contrato' },
    { clave: 'mes', etiqueta: 'Mes de inicio' },
    { clave: 'proceso', etiqueta: 'Tipo de proceso' },
    { clave: 'turno', etiqueta: 'Tipo de turno' },
  ],
  medidas: [
    { clave: 'monto', etiqueta: 'Monto (USD)', ayuda: 'Valor total de los contratos (los que no tienen valor cargado cuentan como contrato pero no suman dólares)' },
    { clave: 'ventas', etiqueta: 'Contratos', ayuda: 'Cuántos contratos hay' },
    { clave: 'clientes', etiqueta: 'Entidades', ayuda: 'Cuántas entidades distintas' },
    { clave: 'ticket', etiqueta: 'Monto promedio', ayuda: 'Monto dividido entre los contratos' },
    { clave: 'puestos', etiqueta: 'Puestos', ayuda: 'Cuántos puestos de servicio tienen los contratos (se ve mejor con «Tipo de turno» en filas o columnas)' },
    { clave: 'guardias', etiqueta: 'Guardias requeridos', ayuda: 'Guardias que requieren los puestos' },
  ],
  medidasIniciales: ['monto', 'ventas'],
  cargar: (p) => getTablaDinamicaCP(p) as unknown as ReturnType<ConfigPivot['cargar']>,
  titulo: 'Tabla dinámica de contratos',
  hint: 'Ordena todos los contratos como necesites: elige qué va en las filas, qué en las columnas y qué datos mostrar. Con los filtros te quedas con una parte. Cuenta contratos de entidades no archivadas, sin importar el periodo de arriba; «Mes de inicio» es cuando empieza cada contrato. Con «Tipo de turno» un contrato con puestos de 8 y de 24 horas sale en las dos filas (cuenta como un contrato en el total y su monto se reparte en partes iguales); «Puestos» y «Guardias requeridos» se leen por turno.',
  tituloResultado: (filas, columna) => `Contratos por ${filas.toLowerCase()}${columna ? ` y ${columna.toLowerCase()}` : ''}`,
  hintResultado: (n, monto) => `${n === 1 ? '1 contrato' : `${n} contratos`}, ${monto} en total`,
  vacio: 'Todavía no hay contratos cargados. Se crean en Contratos.',
  vacioFiltros: 'No hay contratos con esos filtros.',
  sinMonto: (n) => `${n === 1 ? '1 contrato no tiene' : `${n} contratos no tienen`} valor cargado: cuenta como contrato, pero no suma dólares.`,
  notaServicios: false,
  plegadoFilas: 'contratos',
};

const COLOR_ESTADO: Record<DashboardCP['contratos']['porEstado'][number]['clave'], string> = {
  vigentes: '#2f855a',
  porCompletar: '#d97706',
  vencidosSinCerrar: '#c53030',
  porIniciar: '#2b6cb0',
  finalizados: '#a0aec0',
};

// Pestañas del Dashboard (2026-12-09), como las del Dashboard de Ventas: la pestaña queda en la URL (?tab=).
// «Resumen» es lo que se mira cada día; el resto agrupa por tema. La tabla dinámica es solo de ADMIN y MANAGER.
type Pestana = 'resumen' | 'entidades' | 'puestos' | 'entregas' | 'tabla';
const PESTANAS: { key: Pestana; label: string; title?: string; soloGerencia?: boolean }[] = [
  { key: 'resumen', label: 'Resumen', title: 'Las cifras clave, el estado de los contratos y lo que vence pronto' },
  { key: 'entidades', label: 'Entidades', title: 'Públicas y privadas, por sector y provincia, y los datos que faltan' },
  { key: 'puestos', label: 'Puestos y turnos', title: 'Puestos de 8, 12 y 24 horas y los guardias que requieren' },
  { key: 'entregas', label: 'Entregas', title: 'Documentos a tiempo y atrasados, bitácoras y faltas del periodo' },
  { key: 'tabla', label: 'Tabla dinámica', title: 'Cruza los contratos como quieras. Solo administradores y gerentes', soloGerencia: true },
];

const botonPeq = { padding: '4px 10px', fontSize: '0.78rem', whiteSpace: 'nowrap', flexShrink: 0 } as const;

export default function DashboardCPPage() {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const puedeEditar = canWrite('CONTRATACION_PUBLICA');
  // La tabla dinámica es solo de ADMIN y MANAGER (como la de Ventas).
  const rol = getUser()?.role;
  const esGerencia = rol === 'ADMIN' || rol === 'MANAGER';
  const [params, setParams] = useSearchParams();
  const pedida = params.get('tab');
  const pestana: Pestana = PESTANAS.some((p) => p.key === pedida && (!p.soloGerencia || esGerencia)) ? (pedida as Pestana) : 'resumen';
  const cambiarPestana = (p: Pestana) => setParams((prev) => { const n = new URLSearchParams(prev); n.set('tab', p); return n; }, { replace: true });
  const [tipo, setTipo] = useState<Tipo>('');
  const [periodo, setPeriodo] = useState<FiltroFechaValor>(PERIODO_INICIAL);
  const ultimoValido = useRef({ desde: PERIODO_INICIAL.desde, hasta: PERIODO_INICIAL.hasta });
  if (periodo.desde && periodo.hasta && periodo.desde <= periodo.hasta) {
    ultimoValido.current = { desde: periodo.desde, hasta: periodo.hasta };
  }
  const { desde, hasta } = ultimoValido.current;

  const [data, setData] = useState<DashboardCP | null>(null);
  const [error, setError] = useState(false);
  const [verTodas, setVerTodas] = useState(false);

  const cargar = useCallback(async () => {
    setError(false);
    try {
      setData(await getDashboardCP({ tipo: tipo || undefined, desde, hasta }));
    } catch {
      setError(true);
    }
  }, [tipo, desde, hasta]);
  useEffect(() => { setData(null); void cargar(); }, [cargar]);

  const irEntidad = (id: number) => navigate(`/contratacion-publica/entidades?editar=${id}`);
  const irContrato = (id: number) => navigate(`/contratacion-publica/contratos/${id}?editar=1`);

  return (
    <div className="page-container">
      <CPPageHeader
        pantalla="dashboard"
        title="Dashboard"
        description="Cómo va todo de un vistazo: entidades públicas y privadas, el valor y el estado de los contratos, lo que vence pronto, si los documentos llegan a tiempo y en qué provincias estamos."
      />

      <AvisoDatosPendientes area="CONTRATACION_PUBLICA" />

      <PageTabs
        label="Vistas del Dashboard"
        value={pestana}
        onChange={cambiarPestana}
        tabs={PESTANAS.filter((p) => !p.soloGerencia || esGerencia).map((p) => ({ key: p.key, label: p.label, title: p.title }))}
      />

      {pestana === 'tabla' ? (
        <DashboardPivot config={CONFIG_PIVOT_CP} />
      ) : (
        <>

      <div className="dash-barra">
        <FilterField label="Tipo">
          <select className="filter-select" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
            <option value="">Públicas y privadas</option>
            <option value="PUBLICA">Solo públicas</option>
            <option value="PRIVADA">Solo privadas</option>
          </select>
        </FilterField>
        {(pestana === 'resumen' || pestana === 'entregas') && (
          <>
          <FiltroFecha
            label="Periodo" valor={periodo} onChange={setPeriodo} sinVacio etiquetaPersonalizado="Personalizado"
            atajos={['semana', 'mes', 'mes_pasado', '90', 'anio']}
            title="Periodo de las entregas, bitácoras, faltas y visitas. Las cifras de contratos y datos por completar son de hoy"
          />
            <p className="dash-barra-rango"><strong>{formatoDia(desde)} – {formatoDia(hasta)}</strong></p>
          </>
        )}
      </div>

      {!data ? (
        <Cargando error={error} onReintentar={() => void cargar()} />
      ) : (
        <div className="dash-pila">
          {pestana === 'resumen' && (
            <>
              <KpiFila>
                <Contador titulo="Entidades" valor={data.kpis.entidades} color="#2b6cb0" detalle={`${data.kpis.publicas} públicas · ${data.kpis.privadas} privadas`} onClick={() => navigate('/contratacion-publica/entidades')} />
                <Contador titulo="Con contrato vigente" valor={data.kpis.conContratoVigente} color="#2f855a" detalle={`${data.kpis.contratosVigentes} contrato(s) vigente(s) hoy`} />
                <Contador titulo="Vencen en 30 días" valor={data.kpis.porVencer30} color={data.kpis.porVencer30 > 0 ? '#c53030' : '#718096'} detalle={`${data.kpis.porVencer60} en 60 · ${data.kpis.porVencer90} en 90 días`} />
                <Contador titulo="Valor contratado vigente" valor={dinero(data.kpis.valorVigente)} color="#6b46c1" detalle={data.kpis.vigentesSinValor ? `${data.kpis.vigentesSinValor} contrato(s) vigente(s) sin valor` : 'Suma de los contratos vigentes'} />
                <Contador
                  titulo="Entregas a tiempo"
                  valor={data.entregas.cumplimientoPct === null ? '—' : `${data.entregas.cumplimientoPct}%`}
                  color={data.entregas.cumplimientoPct === null ? '#718096' : data.entregas.cumplimientoPct >= 80 ? '#2f855a' : data.entregas.cumplimientoPct >= 50 ? '#b7791f' : '#c53030'}
                  detalle={data.entregas.cumplimientoPct === null ? 'Sin entregas con resultado aún' : `${data.entregas.aTiempo} de ${data.entregas.aTiempo + data.entregas.atrasadas + data.entregas.rechazadas} llegaron a tiempo (periodo)`}
                />
              </KpiFila>

              <div className="dash-grid dash-grid--2">
                <Tarjeta
                  hoy
                  titulo="Contratos por estado"
                  hint="Cada contrato está en una sola situación. «Vigentes» incluye los que vencen en 90 días. «Por completar» son contratos cargados como relleno (con fechas provisionales): no cuentan como vigentes ni como vencidos hasta que se complete su número y sus fechas. «Vencidos sin cerrar» siguen activos aunque su fecha de fin ya pasó: hay que finalizarlos o renovarlos."
                  accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/contratacion-publica/contratos')}>Contratos →</button>}
                >
                  {data.contratos.porEstado.every((x) => x.contratos === 0) ? (
                    <SinDatos texto="Todavía no hay contratos. Créalos en Contratos y aquí verás su estado y su valor." />
                  ) : (
                    data.contratos.porEstado.map((x) => (
                      <BarraH
                        key={x.clave}
                        etiqueta={x.etiqueta}
                        valor={x.contratos}
                        max={Math.max(1, ...data.contratos.porEstado.map((y) => y.contratos))}
                        color={COLOR_ESTADO[x.clave]}
                        detalle={`${x.contratos} contrato(s) · ${dinero(x.valor)}${x.clave === 'vigentes' && x.vencenEn90 > 0 ? ` · ${x.vencenEn90} vence(n) en 90 días` : ''}`}
                      />
                    ))
                  )}
                </Tarjeta>
                <Tarjeta
                  hoy
                  titulo="Vencen pronto"
                  hint="Contratos vigentes que terminan en los próximos 90 días: renuévalos o ciérralos a tiempo."
                  accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/contratacion-publica/contratos')}>Contratos →</button>}
                >
                              {data.contratos.porVencer.length === 0 ? (
                                <SinDatos texto="Ningún contrato vigente vence en los próximos 90 días." />
                              ) : (
                                <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', fontSize: 13 }}>
                                  {data.contratos.porVencer.slice(0, MAX_FILAS).map((c) => (
                                    <li key={c.contratoId} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0', borderBottom: '1px solid #edf2f7' }}>
                                      <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => navigate(`/contratacion-publica/contratos/${c.contratoId}`)}>
                                        {c.entidadNombre} · {c.numero}
                                      </button>
                                      <span style={{ whiteSpace: 'nowrap', fontWeight: 700, color: c.dias <= 30 ? '#c53030' : '#975a16' }}>
                                        {c.dias === 0 ? 'hoy' : `en ${c.dias} días`} ({formatoDia(c.fechaFin)})
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                </Tarjeta>
              </div>
            </>
          )}

          {pestana === 'entidades' && (
            <>
              <div className="dash-grid dash-grid--2">
                <Tarjeta
                  hoy
                  titulo="Públicas y privadas"
                  hint="Qué parte de las entidades, y del valor de los contratos vigentes, es del Estado y cuál de empresas privadas."
                >
                  {tipo !== '' ? (
                    <SinDatos texto="Estás viendo solo un tipo de entidad. Elige «Públicas y privadas» arriba para compararlas." />
                  ) : data.kpis.entidades === 0 ? (
                    <SinDatos texto="Todavía no hay entidades. Créalas en Entidades." />
                  ) : (
                    <div className="dash-dos-donas">
                      <div>
                        <h4>Por número de entidades</h4>
                        <Dona
                          aria="Entidades públicas y privadas"
                          centroValor={data.kpis.entidades}
                          centroTitulo="entidades"
                          segmentos={[
                            { key: 'pub', etiqueta: 'Públicas', valor: data.kpis.publicas, color: '#2b6cb0' },
                            { key: 'pri', etiqueta: 'Privadas', valor: data.kpis.privadas, color: '#d97706' },
                          ]}
                        />
                      </div>
                      <div>
                        <h4>Por valor de contratos vigentes</h4>
                        {data.contratos.valorPublicas + data.contratos.valorPrivadas === 0 ? (
                          <SinDatos texto="Ningún contrato vigente tiene valor cargado todavía." />
                        ) : (
                          <Dona
                            aria="Valor vigente de públicas y privadas"
                            centroValor={dinero(data.contratos.valorPublicas + data.contratos.valorPrivadas)}
                            centroTitulo="vigente"
                            formato={dinero}
                            segmentos={[
                              { key: 'pub', etiqueta: 'Públicas', valor: data.contratos.valorPublicas, color: '#2b6cb0' },
                              { key: 'pri', etiqueta: 'Privadas', valor: data.contratos.valorPrivadas, color: '#d97706' },
                            ]}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </Tarjeta>
                <Tarjeta
                  hoy
                  titulo="Por sector"
                  hint="Cuántas entidades hay en cada sector (salud, educación, ministerios...), cuántos contratos vigentes tienen y cuánto valen. El sector se elige al editar cada entidad."
                >
                  {data.porSector.length === 0 || data.kpis.entidades === 0 ? (
                    <SinDatos texto="Todavía no hay entidades. Créalas en Entidades." />
                  ) : (
                    <>
                      {data.porSector.slice(0, MAX_FILAS).map((s) => {
                        const porValor = data.porSector.some((x) => x.valor > 0);
                        return (
                          <BarraH
                            key={s.sector}
                            etiqueta={s.sector}
                            valor={porValor ? s.valor : s.entidades}
                            max={Math.max(1, ...data.porSector.map((x) => (porValor ? x.valor : x.entidades)))}
                            color={s.sector === 'Sin sector' ? '#a0aec0' : '#2b6cb0'}
                            detalle={`${s.entidades} entidad${s.entidades === 1 ? '' : 'es'} · ${s.contratosVigentes} vigente${s.contratosVigentes === 1 ? '' : 's'} · ${dinero(s.valor)}`}
                          />
                        );
                      })}
                      {data.porSector.length > MAX_FILAS && <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#718096' }}>y {data.porSector.length - MAX_FILAS} sector(es) más (en la Tabla dinámica, filas «Sector»).</p>}
                    </>
                  )}
                </Tarjeta>
              </div>

              <Tarjeta
                hoy
                titulo="Dónde están nuestras entidades"
                hint="Mapa de calor por provincia: cuanto más oscura, más entidades, puestos o valor vigente (elige arriba del mapa). Pasa el ratón por una provincia para ver el detalle."
              >
                {data.mapa.provincias.length === 0 ? (
                  <SinDatos texto="Ninguna entidad tiene provincia todavía. Ponla al editar cada entidad (en «Datos por completar» de abajo)." />
                ) : (
                  <MapaProvinciasCP provincias={data.mapa.provincias} />
                )}
                {data.mapa.sinProvincia > 0 && data.mapa.provincias.length > 0 && (
                  <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#975a16' }}>{data.mapa.sinProvincia} entidad(es) sin provincia no salen en el mapa.</p>
                )}
              </Tarjeta>

              <Tarjeta
                hoy
                titulo="Valor por entidad"
                hint="Valor de los contratos vigentes de cada entidad: azul públicas, naranja privadas."
                accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/contratacion-publica/contratos')}>Contratos →</button>}
              >
                            {data.contratos.valorPorEntidad.length === 0 ? (
                              <SinDatos texto="Ningún contrato vigente tiene valor cargado. Complétalo en Contratos para ver aquí cuánto vale cada entidad." />
                            ) : (
                              <>
                                <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#4a5568' }}>
                                  Públicas <strong>{dinero(data.contratos.valorPublicas)}</strong> · Privadas <strong>{dinero(data.contratos.valorPrivadas)}</strong>
                                </p>
                                {data.contratos.valorPorEntidad.slice(0, MAX_FILAS).map((x) => (
                                  <BarraH key={x.entidadId} etiqueta={x.nombre} valor={x.valor} max={data.contratos.valorPorEntidad[0].valor} detalle={dinero(x.valor)} color={x.tipo === 'PRIVADA' ? '#d97706' : '#2b6cb0'} />
                                ))}
                              </>
                            )}
              </Tarjeta>

              <Tarjeta
                hoy
                titulo="Datos por completar"
                hint="Entidades a las que les falta algo para que el resto de este tablero cuadre. La que más le falta, primero."
              >
                {data.datosPorCompletar.length === 0 ? (
                  <SinDatos texto={data.kpis.entidades === 0 ? 'No hay entidades con este filtro.' : 'Todas las entidades tienen sus datos completos.'} />
                ) : (
                  <>
                    <div className="tasks-table-wrapper">
                      <table className="tasks-table">
                        <thead>
                          <tr><th>Entidad</th><th>Tipo</th><th>Le falta</th>{puedeEditar && <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>}</tr>
                        </thead>
                        <tbody>
                          {(verTodas ? data.datosPorCompletar : data.datosPorCompletar.slice(0, MAX_FILAS)).map((f) => {
                            const deEntidad = f.faltan.filter((x) => !DATOS_DE_CONTRATO.includes(x) && x !== 'Contrato');
                            const deContrato = f.faltan.filter((x) => DATOS_DE_CONTRATO.includes(x));
                            const primero = deEntidad.length > 0 || !f.contratoId ? 'entidad' : 'contrato';
                            return (
                              <tr key={f.entidadId}>
                                <td><span className="truncate" title={f.nombre}>{f.nombre}</span></td>
                                <td>{f.tipo === 'PRIVADA' ? 'Privada' : 'Pública'}</td>
                                <td>
                                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                    {f.faltan.map((x) => (
                                      <span key={x} className="status-badge" style={{ background: '#fff5f5', color: '#c53030', textTransform: 'none', letterSpacing: 0 }}>{x}</span>
                                    ))}
                                  </div>
                                </td>
                                {puedeEditar && (
                                  <td className="col-acciones col-acciones--ancha">
                                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                      <button type="button" className="btn-secondary" style={botonPeq} onClick={() => (primero === 'entidad' ? irEntidad(f.entidadId) : irContrato(f.contratoId!))}>
                                        Completar
                                      </button>
                                      {deContrato.length > 0 && f.contratoId && primero === 'entidad' && (
                                        <RowActionsMenu actions={[{ label: 'Completar el contrato', onClick: () => irContrato(f.contratoId!) }]} />
                                      )}
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {data.datosPorCompletar.length > MAX_FILAS && (
                      <button type="button" className="btn-secondary" style={{ ...botonPeq, marginTop: 10 }} onClick={() => setVerTodas((v) => !v)}>
                        {verTodas ? 'Ver menos' : `Ver las ${data.datosPorCompletar.length}`}
                      </button>
                    )}
                  </>
                )}
              </Tarjeta>
            </>
          )}

          {pestana === 'puestos' && (
            <>
              <div className="dash-grid dash-grid--2">
                <Tarjeta
                  hoy
                  titulo="Puestos por tipo de turno"
                  hint="Cuántos puestos de 8, 12 y 24 horas tienen los contratos activos (también los «por completar», cuyos puestos ya existen) y cuántos guardias requieren en total."
                  accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/contratacion-publica/contratos')}>Contratos →</button>}
                >
                  <PuestosPorTurno tipos={data.turnos.tipos} puestos={data.turnos.puestos} guardias={data.turnos.guardias} />
                </Tarjeta>
                <Tarjeta
                  hoy
                  titulo="Puestos por provincia"
                  hint="Puestos de servicio de los contratos activos (también los «por completar»), según la provincia de la entidad."
                >
                  {data.mapa.provincias.filter((p) => p.puestos > 0).length === 0 ? (
                    <SinDatos texto="Todavía no hay puestos en contratos activos de entidades con provincia." />
                  ) : (
                    [...data.mapa.provincias].filter((p) => p.puestos > 0).sort((a, b) => b.puestos - a.puestos).slice(0, MAX_FILAS).map((p, _i, lista) => (
                      <BarraH key={p.provincia} etiqueta={p.provincia} valor={p.puestos} max={lista[0].puestos} detalle={`${p.puestos} puesto${p.puestos === 1 ? '' : 's'}`} color="#2b6cb0" />
                    ))
                  )}
                </Tarjeta>
              </div>
            </>
          )}

          {pestana === 'entregas' && (
            <>
              <div className="dash-grid dash-grid--2">
              <Tarjeta
                titulo="Entregas de documentos"
                hint="Documentos con fecha límite en el periodo: a tiempo, atrasados (vencidos sin entregar o entregados tarde), rechazados y pendientes."
                accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/contratacion-publica/entidades')}>Entidades →</button>}
              >
                {data.entregas.total === 0 ? (
                  <SinDatos texto="No hay documentos con fecha límite en este periodo. Se piden desde cada entidad, mes a mes." />
                ) : (
                  <>
                    <Dona
                      aria="Entregas de documentos del periodo"
                      centroValor={data.entregas.total}
                      centroTitulo="documentos"
                      segmentos={[
                        { key: 'aTiempo', etiqueta: 'A tiempo', valor: data.entregas.aTiempo, color: '#2f855a' },
                        { key: 'atrasadas', etiqueta: 'Atrasados', valor: data.entregas.atrasadas, color: '#c53030' },
                        { key: 'rechazadas', etiqueta: 'Rechazados', valor: data.entregas.rechazadas, color: '#d97706' },
                        { key: 'pendientes', etiqueta: 'Pendientes', valor: data.entregas.pendientes, color: '#a0aec0' },
                      ]}
                    />
                    <h4 style={{ margin: '14px 0 6px', fontSize: '0.88rem' }}>Por entidad (más atrasos primero)</h4>
                    {data.entregas.porEntidad.slice(0, MAX_FILAS).map((x) => (
                      <BarraH key={x.entidadId} etiqueta={x.nombre} valor={x.atrasadas} max={Math.max(1, ...data.entregas.porEntidad.map((y) => y.atrasadas))} color="#c53030" detalle={`${x.atrasadas} atrasado(s) de ${x.total}`} />
                    ))}
                  </>
                )}
              </Tarjeta>

              {data.operaciones && (
                <div className="dash-pila">
                  <Tarjeta
                    titulo="Bitácoras y hallazgos"
                    hint="Hojas de bitácora del periodo por entidad, las que salieron con errores y los hallazgos que siguen abiertos."
                    accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/operaciones/bitacoras')}>Bitácoras →</button>}
                  >
                    {data.operaciones.bitacoras.total === 0 ? (
                      <SinDatos texto="No se subieron bitácoras en este periodo. Se suben en Operaciones › Bitácoras." />
                    ) : (
                      <>
                        <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#4a5568' }}>
                          <strong>{data.operaciones.bitacoras.total}</strong> hoja(s) · <strong style={{ color: '#c53030' }}>{data.operaciones.bitacoras.conErrores}</strong> con errores · <strong>{data.operaciones.bitacoras.hallazgosAbiertos}</strong> hallazgo(s) abierto(s)
                        </p>
                        {data.operaciones.bitacoras.porEntidad.slice(0, MAX_FILAS).map((x) => (
                          <BarraH key={x.entidadId} etiqueta={x.nombre} valor={x.hallazgosAbiertos} max={Math.max(1, ...data.operaciones!.bitacoras.porEntidad.map((y) => y.hallazgosAbiertos))} color="#c53030" detalle={`${x.hojas} hoja(s) · ${x.conErrores} con errores · ${x.hallazgosAbiertos} abiertos`} />
                        ))}
                      </>
                    )}
                  </Tarjeta>

                  <Tarjeta
                    titulo="Faltas y supervisión"
                    hint="Faltas de guardias registradas con «No llegó» (cubiertas o no) y visitas de supervisión hechas en el periodo."
                    accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/operaciones/supervision')}>Supervisión →</button>}
                  >
                    {data.operaciones.faltas.total === 0 && data.operaciones.faltas.visitas === 0 ? (
                      <SinDatos texto="No hay faltas ni visitas de supervisión en este periodo. Las faltas se registran con «No llegó» en Operaciones › Resumen y las visitas en Supervisión." />
                    ) : (
                      <>
                        <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#4a5568' }}>
                          <strong>{data.operaciones.faltas.total}</strong> falta(s) · <strong style={{ color: '#c53030' }}>{data.operaciones.faltas.sinCubrir}</strong> sin cubrir · <strong>{data.operaciones.faltas.visitas}</strong> visita(s)
                        </p>
                        {data.operaciones.faltas.porEntidad.slice(0, MAX_FILAS).map((x) => (
                          <BarraH key={x.entidadId} etiqueta={x.nombre} valor={x.faltas} max={Math.max(1, ...data.operaciones!.faltas.porEntidad.map((y) => y.faltas))} color="#d97706" detalle={`${x.faltas} falta(s), ${x.sinCubrir} sin cubrir · ${x.visitas} visita(s)`} />
                        ))}
                      </>
                    )}
                  </Tarjeta>
                </div>
              )}
              </div>
            </>
          )}
        </div>
      )}

        </>
      )}
    </div>
  );
}
