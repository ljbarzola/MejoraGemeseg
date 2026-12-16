import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import FilterField from '../../components/common/FilterField';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import { Cargando } from '../../components/ventas/dashboard/DashboardBits';
import PageTabs from '../../components/common/PageTabs';
import DashboardPivot, { type ConfigPivot } from '../../components/ventas/dashboard/DashboardPivot';
import ResumenInforme, { type Destino } from './informe/ResumenInforme';
import { TabCartera, TabCur, TabEntidades, TabEntregas, TabFacturacion, TabPuestos } from './informe/PestanasInforme';
import { OPCIONES_MES, diaMes, mesActual, nombreMes, useInformeEco } from './informe/informeComun';
import './informe/informePortada.css';
import { descargarInformeEconomista, getDashboardCP, getTablaDinamicaCP, type DashboardCP, type FiltrosEconomista } from '../../services/contratacion-publica.service';
import { useToast } from '../../contexts/ToastContext';
import { descargarBlob } from '../../utils/archivos';
import { getUser } from '../../services/auth.service';

// Dashboard de Contratación Pública (v3, 2026-12-15): el informe mensual siempre al día. «Resumen» es la portada con lo básico; cada
// cifra lleva a la pestaña o al submódulo con el detalle. Un solo filtro (Mes + Tipo) para todas las pestañas del informe. Las cuentas
// las hace el servidor (dashboard/economista y cp-dashboard.util.ts); aquí solo se pinta.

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


// Pestañas (v3). Cinco temas del informe y, después, las pantallas de siempre (Entidades, Entregas y Tabla dinámica). La pestaña queda en
// la URL (?tab=); «Puestos y turnos» conserva su clave «puestos» y ahora junta también las regiones.
type Pestana = 'resumen' | 'facturacion' | 'ordenes' | 'cur' | 'puestos' | 'entidades' | 'entregas' | 'tabla';
const PESTANAS: { key: Pestana; label: string; frase: string; soloGerencia?: boolean }[] = [
  { key: 'resumen', label: 'Resumen', frase: 'Lo esencial del mes, siempre al día.' },
  { key: 'facturacion', label: 'Facturación', frase: 'Cuánto se factura cada mes y a quién.' },
  { key: 'ordenes', label: 'Cartera y órdenes', frase: 'Órdenes vigentes, vencimientos y lo que viene.' },
  { key: 'cur', label: 'CUR y cobros', frase: 'Comprobantes pendientes para poder cobrar.' },
  { key: 'puestos', label: 'Puestos y regiones', frase: 'Dónde y cuántos puestos tenemos.' },
  { key: 'entidades', label: 'Entidades', frase: 'Quiénes son nuestros clientes y cuánto pesan.' },
  { key: 'entregas', label: 'Entregas', frase: 'Documentos, bitácoras y faltas del mes.' },
  { key: 'tabla', label: 'Tabla dinámica', frase: 'Cruza los contratos como necesites.', soloGerencia: true },
];
// Claves viejas de la versión anterior (nunca publicadas, pero pueden estar en un enlace guardado de prueba).
const ALIAS: Record<string, Pestana> = { ventas: 'facturacion', regiones: 'puestos' };
const CON_INFORME: Pestana[] = ['resumen', 'facturacion', 'ordenes', 'cur', 'puestos', 'entidades'];
const CON_TABLERO: Pestana[] = ['puestos', 'entidades', 'entregas'];
const ultimoDiaMes = (m: string) => `${m}-${String(new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate()).padStart(2, '0')}`;

export default function DashboardCPPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const rol = getUser()?.role;
  const esGerencia = rol === 'ADMIN' || rol === 'MANAGER';
  const [params, setParams] = useSearchParams();
  const pedidaCruda = params.get('tab') ?? '';
  const pedida = ALIAS[pedidaCruda] ?? pedidaCruda;
  const pestana: Pestana = PESTANAS.some((p) => p.key === pedida && (!p.soloGerencia || esGerencia)) ? (pedida as Pestana) : 'resumen';
  const [ancla, setAncla] = useState<string | null>(null);
  const cambiarPestana = (p: Pestana, a?: string) => {
    setAncla(a ?? null);
    setParams((prev) => { const n = new URLSearchParams(prev); n.set('tab', p); return n; }, { replace: true });
  };

  // Un solo filtro para todo el informe: el mes (por defecto el mes en curso) y el tipo de entidad.
  const [tipo, setTipo] = useState<Tipo>('');
  const [mes, setMes] = useState(mesActual());
  const informeEco = useInformeEco({ mes, tipo }, CON_INFORME.includes(pestana));
  const inf = informeEco.informe;
  const [bajando, setBajando] = useState(false);

  // Cifras del tablero de siempre (entidades, entregas, turnos de Operaciones), con el mismo mes.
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

  // Al llegar desde un enlace del Resumen a un bloque concreto de otra pestaña, baja hasta él cuando ya cargó (y abre el plegable).
  useEffect(() => {
    if (!ancla) return;
    const el = document.getElementById(ancla);
    if (el) {
      if (el instanceof HTMLDetailsElement) el.open = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setAncla(null);
    }
  }, [ancla, inf, data, pestana]);

  const ir = (d: Destino) => ('ruta' in d ? navigate(d.ruta) : cambiarPestana((ALIAS[d.tab] ?? d.tab) as Pestana, d.ancla));

  // «Descargar informe»: el informe del mes elegido (portada, facturación, cartera y CUR, servicio y entidades), con el tipo elegido.
  const descargar = async (formato: 'excel' | 'pdf') => {
    setBajando(true);
    try {
      const f: FiltrosEconomista = { mes, tipo };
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
            boton={{ texto: <><ArrowDownToLine size={15} style={{ verticalAlign: -2, marginRight: 6 }} />{bajando ? 'Generando...' : `Descargar informe de ${nombreMes(mes)}`}</>, className: 'btn-secondary', title: 'El informe del mes en PDF (4 páginas) o Excel' }}
            actions={[
              { label: 'PDF', hint: 'Para imprimir o enviar: 4 páginas con gráficos', onClick: () => void descargar('pdf'), disabled: bajando },
              { label: 'Excel', hint: 'Una hoja por tema, con el listado completo', onClick: () => void descargar('excel'), disabled: bajando },
            ]}
          />
        }
      />

      <PageTabs
        label="Vistas del Dashboard"
        value={pestana}
        onChange={(p) => cambiarPestana(p)}
        tabs={PESTANAS.filter((p) => !p.soloGerencia || esGerencia).map((p) => ({ key: p.key, label: p.label }))}
      />

      {pestana === 'tabla' ? (
        <DashboardPivot config={CONFIG_PIVOT_CP} />
      ) : (
        <>
          <div className="dash-barra cp3-barra">
            <FilterField label="Mes del informe">
              <select className="filter-select" value={mes} onChange={(e) => setMes(e.target.value)} aria-label="Mes del informe">
                {OPCIONES_MES.map((m) => <option key={m} value={m}>{nombreMes(m)}{m === mesActual() ? ' (en curso)' : ''}</option>)}
              </select>
            </FilterField>
            <FilterField label="Tipo de entidad">
              <select className="filter-select" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)} aria-label="Tipo de entidad">
                <option value="">Públicas y privadas</option>
                <option value="PUBLICA">Solo públicas</option>
                <option value="PRIVADA">Solo privadas</option>
              </select>
            </FilterField>
            <div className="cp3-barra-frase">
              <strong>{def.frase}</strong>
              {enCurso
                ? <span className="cp3-estimado">Mes en curso: cifras al {inf ? diaMes(inf.corte) : new Date().toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit' })}</span>
                : <span>Mes cerrado · <button type="button" className="cp3-link" onClick={() => setMes(mesActual())}>volver al mes en curso</button></span>}
            </div>
          </div>

          {CON_INFORME.includes(pestana) && !inf ? (
            <Cargando error={informeEco.error} onReintentar={informeEco.reintentar} />
          ) : necesitaTablero && !data && pestana !== 'puestos' ? (
            <Cargando error={error} onReintentar={() => void cargar()} />
          ) : (
            <>
              {pestana === 'resumen' && inf && <ResumenInforme inf={inf} ir={ir} />}
              {pestana === 'facturacion' && inf && <TabFacturacion inf={inf} />}
              {pestana === 'ordenes' && inf && <TabCartera inf={inf} />}
              {pestana === 'cur' && inf && <TabCur inf={inf} />}
              {pestana === 'puestos' && inf && <TabPuestos inf={inf} data={data} />}
              {pestana === 'entidades' && data && <TabEntidades inf={inf} data={data} tipo={tipo} />}
              {pestana === 'entregas' && data && <TabEntregas data={data} mes={mes} />}
            </>
          )}
        </>
      )}
    </div>
  );
}
