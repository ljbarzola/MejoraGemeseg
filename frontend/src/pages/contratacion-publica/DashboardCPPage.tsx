import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownToLine } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import AvisoDatosPendientes from '../../components/datos-pendientes/AvisoDatosPendientes';
import FilterField from '../../components/common/FilterField';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import { Cargando } from '../../components/ventas/dashboard/DashboardBits';
import PageTabs from '../../components/common/PageTabs';
import DashboardPivot, { type ConfigPivot } from '../../components/ventas/dashboard/DashboardPivot';
import ResumenInforme from './informe/ResumenInforme';
import { TabCartera, TabCur, TabEntidades, TabEntregas, TabFacturacion, TabPuestos } from './informe/PestanasInforme';
import { TabProvincias, AvisosAsesorComercial } from './informe/TabProvincias';
import { TabInventario } from './informe/TabInventario';
import DocumentosTarjeta from '../../components/documentos/biblioteca/DocumentosTarjeta';
import { SeccionCP } from '../../components/contratacion-publica/GraficosCP';
import { HORAS_SERVICIO, OPCIONES_MES, REGIONES, TIPOS_ARMA_CATEGORIA, TIPOS_ARMA_CLASE, diaMes, mesActual, nombreMes, useInformeEco, type NavCP, type PestanaCP } from './informe/informeComun';
import { rutaContratosCP, rutaEntidadesCP } from '../../utils/enlacesDashboardCP';
import './informe/informePortada.css';
import { descargarInformeEconomista, getDashboardCP, getTablaDinamicaCP, type DashboardCP, type FiltrosEconomista } from '../../services/contratacion-publica.service';
import { useToast } from '../../contexts/ToastContext';
import { descargarBlob } from '../../utils/archivos';
import { getUser } from '../../services/auth.service';

// Dashboard de Contratación Pública (v3.1, 2026-12-16): el informe mensual siempre al día. «Resumen» es la portada con lo básico; cada
// tarjeta lleva a su pestaña o al submódulo (Contratos, Entidades) con los filtros ya puestos. Una sola barra (Mes, Tipo, Región) para
// todas las pestañas. Las cuentas las hace el servidor (dashboard/economista y cp-dashboard.util.ts); aquí solo se pinta.

type Tipo = '' | 'PUBLICA' | 'PRIVADA';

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


// Pestañas (v3.1, 2026-12-16). La pestaña y los filtros quedan en la URL (?tab=&mes=&tipo=&region=), así un botón de una tarjeta lleva
// a otra pestaña con los filtros ya puestos y el enlace se puede compartir. Frase de cada pestaña: 8 palabras o menos.
const PESTANAS: { key: PestanaCP; label: string; frase: string; soloGerencia?: boolean }[] = [
  { key: 'resumen', label: 'Resumen', frase: 'Lo esencial del mes, al día.' },
  { key: 'facturacion', label: 'Facturación y cobros', frase: 'Cuánto se factura, a quién y qué falta cobrar.' },
  { key: 'ordenes', label: 'Órdenes y entidades', frase: 'Órdenes vigentes, vencimientos y clientes del mes.' },
  { key: 'puestos', label: 'Puestos y provincias', frase: 'Dónde y cuántos puestos tenemos.' },
  { key: 'inventario', label: 'Inventario', frase: 'Qué armas tiene cada contrato y cuáles están libres.' },
  { key: 'entregas', label: 'Entregas', frase: 'Documentos, bitácoras y faltas del mes.' },
  { key: 'tabla', label: 'Tabla dinámica', frase: 'Cruza los contratos como necesites.', soloGerencia: true },
];
// Claves viejas (de 9 pestañas, 2026-12-17): un enlace guardado o una notificación que las traiga cae en la pestaña que las absorbió
// y baja hasta la sección que antes era la pestaña.
const ALIAS: Record<string, PestanaCP> = { ventas: 'facturacion', regiones: 'puestos', cur: 'facturacion', provincias: 'puestos', entidades: 'ordenes' };
const ALIAS_ANCLA: Record<string, string> = { cur: 'sec-cur', provincias: 'sec-provincias', entidades: 'sec-entidades' };
const CON_INFORME: PestanaCP[] = ['resumen', 'facturacion', 'ordenes', 'puestos'];
const CON_TABLERO: PestanaCP[] = ['ordenes', 'entregas'];
const CON_REGION: PestanaCP[] = ['resumen', 'facturacion', 'ordenes', 'puestos', 'inventario'];
// Horas del servicio contratado y tipo de arma (2026-12-17): solo donde se habla de puestos y órdenes.
const CON_HORAS_ARMA: PestanaCP[] = ['ordenes', 'puestos'];
const HORAS_VALIDAS: string[] = HORAS_SERVICIO.map(([k]) => k);
const ARMAS_VALIDAS: string[] = [...TIPOS_ARMA_CATEGORIA, ...TIPOS_ARMA_CLASE].map(([k]) => k as string).concat('SIN_DATO');
const REGIONES_VALIDAS = REGIONES.map(([k]) => k as string);
const ultimoDiaMes = (m: string) => `${m}-${String(new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate()).padStart(2, '0')}`;

export default function DashboardCPPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const rol = getUser()?.role;
  const esGerencia = rol === 'ADMIN' || rol === 'MANAGER';
  const [params, setParams] = useSearchParams();
  const pedidaCruda = params.get('tab') ?? '';
  const pedida = ALIAS[pedidaCruda] ?? pedidaCruda;
  const pestana: PestanaCP = PESTANAS.some((p) => p.key === pedida && (!p.soloGerencia || esGerencia)) ? (pedida as PestanaCP) : 'resumen';

  // Filtros comunes a todas las pestañas, en la URL.
  const mesUrl = params.get('mes') ?? '';
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesUrl) && mesUrl <= mesActual() ? mesUrl : mesActual();
  const tipoUrl = params.get('tipo') ?? '';
  const tipo: Tipo = tipoUrl === 'PUBLICA' || tipoUrl === 'PRIVADA' ? tipoUrl : '';
  const regionUrl = params.get('region') ?? '';
  const region = REGIONES_VALIDAS.includes(regionUrl) ? regionUrl : '';
  const regionEfectiva = CON_REGION.includes(pestana) ? region : '';
  const horasUrl = params.get('horas') ?? '';
  const horas = HORAS_VALIDAS.includes(horasUrl) ? horasUrl : '';
  const armaUrl = params.get('arma') ?? '';
  const arma = ARMAS_VALIDAS.includes(armaUrl) ? armaUrl : '';
  const horasEfectiva = CON_HORAS_ARMA.includes(pestana) ? horas : '';
  const armaEfectiva = CON_HORAS_ARMA.includes(pestana) ? arma : '';

  const [ancla, setAncla] = useState<string | null>(ALIAS_ANCLA[pedidaCruda] ?? null);
  const fijar = (cambios: Record<string, string | null>) => setParams((prev) => {
    const n = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) n.set(k, v);
      else n.delete(k);
    }
    if (n.get('mes') === mesActual()) n.delete('mes');
    return n;
  }, { replace: false });

  const informeEco = useInformeEco({ mes, tipo, region: regionEfectiva, horas: horasEfectiva, armamento: armaEfectiva }, CON_INFORME.includes(pestana));
  const inf = informeEco.informe;
  const [bajando, setBajando] = useState(false);

  // Cifras del tablero de siempre (entidades registradas, datos por completar, entregas, bitácoras), con el mismo mes.
  const [data, setData] = useState<DashboardCP | null>(null);
  const [error, setError] = useState(false);
  const necesitaTablero = CON_TABLERO.includes(pestana);
  const cargar = useCallback(async () => {
    setError(false);
    try {
      setData(await getDashboardCP({ tipo: tipo || undefined, desde: `${mes}-01`, hasta: ultimoDiaMes(mes) }));
    } catch {
      setError(true);
    }
  }, [tipo, mes]);
  useEffect(() => { if (!necesitaTablero) return; setData(null); void cargar(); }, [cargar, necesitaTablero]);

  // Al llegar a un bloque concreto de otra pestaña, baja hasta él cuando ya cargó (y abre el plegable).
  useEffect(() => {
    if (!ancla) return;
    const el = document.getElementById(ancla);
    if (el) {
      if (el instanceof HTMLDetailsElement) el.open = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setAncla(null);
    }
  }, [ancla, inf, data, pestana]);

  // Órdenes sin fechas reales (también las dadas de baja), con los filtros de arriba: aviso ámbar en todas las pestañas del informe.
  const sinFechas = inf?.datosFaltantes.sinFechas ?? [];
  const bajas = sinFechas.filter((o) => o.baja).length;
  // Las cerradas sin fechas siguen en el aviso (su dinero no cae en ningún mes), pero se dicen aparte (2026-12-21).
  const finalizadas = sinFechas.filter((o) => o.finalizada).length;
  const detalleSinFechas = [finalizadas > 0 ? `${finalizadas} ${finalizadas === 1 ? 'finalizada' : 'finalizadas'}` : '', bajas > 0 ? `${bajas} ${bajas === 1 ? 'dada' : 'dadas'} de baja` : ''].filter(Boolean).join(', ');

  const nav: NavCP = {
    mes, tipo, region: regionEfectiva, horas: horasEfectiva, arma: armaEfectiva,
    tab: (tab, c) => {
      setAncla(c?.ancla ?? null);
      fijar({ tab, ...(c?.mes !== undefined ? { mes: c.mes } : {}), ...(c?.region !== undefined ? { region: c.region } : {}) });
      if (!c?.ancla) window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    // Sin filas no se abre la lista: un enlace con «ids» vacío mostraría la lista entera, que no es lo que dice la cifra.
    contratos: (ids, que) => (ids.length ? navigate(rutaContratosCP({ ids, que })) : showToast('No hay órdenes con estos filtros.', 'info')),
    entidades: (ids, que) => (ids.length ? navigate(rutaEntidadesCP({ ids, que })) : showToast('No hay entidades con estos filtros.', 'info')),
    ruta: (r) => navigate(r),
  };

  // «Descargar informe»: el informe del mes elegido con los filtros de arriba.
  const descargar = async (formato: 'excel' | 'pdf') => {
    setBajando(true);
    try {
      const f: FiltrosEconomista = { mes, tipo, region: regionEfectiva || undefined, horas: horasEfectiva || undefined, armamento: armaEfectiva || undefined };
      descargarBlob(await descargarInformeEconomista(formato, f), `informe-contratacion-publica-${mes}.${formato === 'excel' ? 'xlsx' : 'pdf'}`);
    } catch {
      showToast('No se pudo generar el informe. Inténtalo de nuevo en un momento.', 'error');
    } finally {
      setBajando(false);
    }
  };

  const enCurso = mes === mesActual();
  const def = PESTANAS.find((p) => p.key === pestana)!;
  return (
    <div className="page-container">
      <CPPageHeader
        pantalla="dashboard"
        title="Dashboard"
        actions={
          <RowActionsMenu
            label="Descargar el informe del mes"
            boton={{ texto: <><ArrowDownToLine size={15} style={{ verticalAlign: -2, marginRight: 6 }} />{bajando ? 'Generando...' : `Descargar informe de ${nombreMes(mes)}`}</>, className: 'btn-secondary', title: 'El informe del mes con los filtros de arriba' }}
            actions={[
              { label: 'PDF', hint: 'Para imprimir o enviar: 4 páginas con gráficos', onClick: () => void descargar('pdf'), disabled: bajando },
              { label: 'Hoja de cálculo', hint: 'Una hoja por tema, con el listado completo', onClick: () => void descargar('excel'), disabled: bajando },
            ]}
          />
        }
      />

      <AvisoDatosPendientes area="CONTRATACION_PUBLICA" />

      <PageTabs
        label="Vistas del Dashboard"
        value={pestana}
        onChange={(p) => nav.tab(p)}
        tabs={PESTANAS.filter((p) => !p.soloGerencia || esGerencia).map((p) => ({ key: p.key, label: p.label }))}
      />

      {pestana === 'tabla' ? (
        <DashboardPivot config={CONFIG_PIVOT_CP} />
      ) : (
        <>
          <div className="dash-barra cp3-barra">
            {pestana !== 'inventario' && (
            <FilterField label="Mes">
              <select className="filter-select" value={mes} onChange={(e) => fijar({ mes: e.target.value })} aria-label="Mes">
                {OPCIONES_MES.map((m) => <option key={m} value={m}>{nombreMes(m)}{m === mesActual() ? ' (en curso)' : ''}</option>)}
              </select>
            </FilterField>
            )}
            <FilterField label="Tipo de entidad">
              <select className="filter-select" value={tipo} onChange={(e) => fijar({ tipo: e.target.value })} aria-label="Tipo de entidad">
                <option value="">Públicas y privadas</option>
                <option value="PUBLICA">Solo públicas</option>
                <option value="PRIVADA">Solo privadas</option>
              </select>
            </FilterField>
            {CON_REGION.includes(pestana) && (
              <FilterField label="Región">
                <select className="filter-select" value={region} onChange={(e) => fijar({ region: e.target.value })} aria-label="Región">
                  <option value="">Todas</option>
                  {REGIONES.filter(([k]) => k !== 'SIN_REGION').map(([k, et]) => <option key={k} value={k}>{et}</option>)}
                </select>
              </FilterField>
            )}
            {CON_HORAS_ARMA.includes(pestana) && (
              <>
                <FilterField label="Horas del servicio contratado">
                  <select className="filter-select" value={horas} onChange={(e) => fijar({ horas: e.target.value })} aria-label="Horas del servicio contratado">
                    <option value="">Todas</option>
                    {HORAS_SERVICIO.map(([k, et]) => <option key={k} value={k}>{et}</option>)}
                  </select>
                </FilterField>
                <FilterField label="Tipo de arma">
                  <select className="filter-select" value={arma} onChange={(e) => fijar({ arma: e.target.value })} aria-label="Tipo de arma">
                    <option value="">Todos</option>
                    <optgroup label="Por categoría">
                      {TIPOS_ARMA_CATEGORIA.map(([k, et]) => <option key={k} value={k}>{et}</option>)}
                    </optgroup>
                    <optgroup label="Por clase de arma">
                      {TIPOS_ARMA_CLASE.map(([k, et]) => <option key={k} value={k}>{et}</option>)}
                    </optgroup>
                    <option value="SIN_DATO">Sin dato</option>
                  </select>
                </FilterField>
              </>
            )}
            {(tipo || regionEfectiva || horasEfectiva || armaEfectiva || !enCurso) && (
              <button type="button" className="btn-secondary cp3-boton-ir" style={{ alignSelf: 'flex-end', marginBottom: 2 }} onClick={() => fijar({ mes: null, tipo: null, region: null, horas: null, arma: null })}>Quitar filtros</button>
            )}
            <div className="cp3-barra-frase">
              <strong>{def.frase}</strong>
              {pestana === 'inventario'
                ? <span>Lo que hay hoy: no depende del mes</span>
                : enCurso
                ? <span className="cp3-estimado">Mes en curso: cifras al {inf ? diaMes(inf.corte) : new Date().toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit' })}</span>
                : <span>Mes cerrado</span>}
            </div>
          </div>

          {CON_INFORME.includes(pestana) && !inf ? (
            <Cargando error={informeEco.error} onReintentar={informeEco.reintentar} />
          ) : pestana === 'entregas' && !data ? (
            <Cargando error={error} onReintentar={() => void cargar()} />
          ) : (
            <>
              {inf && CON_INFORME.includes(pestana) && sinFechas.length > 0 && (
                <ul className="cp3-avisos" aria-label="Órdenes sin fechas" style={{ marginBottom: 14 }}>
                  <li className="cp3-aviso--ambar">
                    <AlertTriangle size={16} aria-hidden />
                    <span>
                      {sinFechas.length === 1
                        ? <><strong>1 orden sin fechas</strong>: {sinFechas[0].entidad} ({sinFechas[0].numero}){sinFechas[0].baja ? ', dada de baja' : sinFechas[0].finalizada ? ', finalizada' : ''}. </>
                        : <><strong>{sinFechas.length} órdenes sin fechas</strong>{detalleSinFechas ? ` (${detalleSinFechas})` : ''}. </>}
                      No cuentan en ningún mes hasta tener sus fechas.
                    </span>
                    <button type="button" onClick={() => (sinFechas.length === 1 ? navigate(`/contratacion-publica/contratos/${sinFechas[0].id}`) : navigate(rutaContratosCP({ inicio: 'sin' })))}>Completar</button>
                  </li>
                </ul>
              )}
              {inf && pestana !== 'resumen' && CON_INFORME.includes(pestana) && inf.resumenMes.contratos === 0 && inf.datosFaltantes.porCompletar > 0 && sinFechas.length === 0 && (
                <ul className="cp3-avisos" aria-label="Aviso" style={{ marginBottom: 14 }}>
                  <li className="cp3-aviso--ambar">
                    <AlertTriangle size={16} aria-hidden />
                    <span>Sin órdenes con servicio en este mes: <strong>{inf.datosFaltantes.porCompletar}</strong> contratos{tipo === 'PRIVADA' ? ' privados' : tipo === 'PUBLICA' ? ' públicos' : ''} no tienen fechas y no cuentan</span>
                    <button type="button" onClick={() => nav.contratos(inf.datosFaltantes.porCompletarIds, 'Por completar')}>Completar</button>
                  </li>
                </ul>
              )}
              {pestana === 'resumen' && inf && <AvisosAsesorComercial inf={inf} nav={nav} />}
              {pestana === 'resumen' && inf && <ResumenInforme inf={inf} nav={nav} />}
              {/* Documentos de la empresa (2026-12-18, antes Permisos): tarjeta discreta al final del Resumen; no mueve las cifras de arriba. */}
              {pestana === 'resumen' && inf && <div style={{ marginTop: 16 }}><DocumentosTarjeta /></div>}
              {pestana === 'facturacion' && inf && (
                <div className="dash-pila">
                  <SeccionCP titulo="Facturación" texto="Cuánto se factura cada mes y a quién."><TabFacturacion inf={inf} nav={nav} /></SeccionCP>
                  <div id="sec-cur"><SeccionCP titulo="CUR y cobros" texto="Meses de cada orden que aún no se cobran, y a qué área le toca."><TabCur nav={nav} /></SeccionCP></div>
                </div>
              )}
              {pestana === 'ordenes' && inf && (
                <div className="dash-pila">
                  <SeccionCP titulo="Cartera y órdenes" texto="Órdenes vigentes, vencimientos y lo que viene."><TabCartera inf={inf} nav={nav} /></SeccionCP>
                  <div id="sec-entidades"><SeccionCP titulo="Entidades" texto="Qué clientes tuvieron servicio en el mes."><TabEntidades inf={inf} data={data} nav={nav} /></SeccionCP></div>
                </div>
              )}
              {pestana === 'puestos' && inf && (
                <div className="dash-pila">
                  <TabPuestos inf={inf} nav={nav} />
                  <div id="sec-provincias"><SeccionCP titulo="Provincias y ciudades" texto="Órdenes, puestos y valor por provincia y ciudad."><TabProvincias inf={inf} nav={nav} /></SeccionCP></div>
                </div>
              )}
              {pestana === 'inventario' && <TabInventario nav={nav} />}
              {pestana === 'entregas' && data && <TabEntregas data={data} nav={nav} />}
            </>
          )}
        </>
      )}
    </div>
  );
}
