import { useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import AyudaTermino from './AyudaTermino';
import SelectPropio from './SelectPropio';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Download, ShieldCheck } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ExportTableButton from '../common/ExportTableButton';
import FilterField from '../common/FilterField';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { getXmlAts, validarAts, type ProblemaAts, type SeccionAts, type ValidacionAts } from '../../services/contabilidad-ats.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { descargarBlob } from '../../utils/archivos';
import { mensajeDe, plural } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';
import '../../pages/contabilidad/cajachica.css';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const etiquetaMes = (m: string) => { const [a, n] = m.split('-').map(Number); return `${MESES[n - 1]} ${a}`; };
const mesActual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const ultimosMeses = () => {
  const d = new Date();
  return Array.from({ length: 24 }, (_, i) => {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
  });
};
const SECCION_LABEL: Record<SeccionAts, string> = { INFORMANTE: 'Informante', COMPRAS: 'Compras', VENTAS: 'Ventas', ANULADOS: 'Anulados' };
const COLUMNAS_PROBLEMAS = [{ key: 'seccion', label: 'Sección' }, { key: 'documento', label: 'Documento' }, { key: 'detalle', label: 'Qué hacer' }];
const ANCHO_COL: Record<string, number> = { seccion: 110, documento: 280, detalle: 460 };
const NIVEL_LABEL = { ERROR: 'Error', AVISO: 'Aviso' } as const;
const num = { textAlign: 'right', fontFamily: 'monospace' } as const;

/** Un error de descarga con respuesta en blob trae el mensaje del servidor dentro del blob: se lee para mostrarlo corto. */
async function mensajeDeBlob(e: any, porDefecto: string): Promise<string> {
  const d = e?.response?.data;
  if (d instanceof Blob) {
    try { const j = JSON.parse(await d.text()); const m = j?.message; if (typeof m === 'string') return m; if (Array.isArray(m)) return m.join(' '); } catch { /* texto no JSON */ }
    return porDefecto;
  }
  return mensajeDe(e, porDefecto);
}

/**
 * ATS (Anexo Transaccional Simplificado) del mes: valida lo que hay en la app contra lo que exige el SRI, muestra el resumen
 * de compras, ventas y retenciones, lista cada problema con su enlace «Corregir» y descarga el XML cuando no quedan errores.
 */
export default function AtsPanel() {
  const navigate = useNavigate();
  const meses = useMemo(ultimosMeses, []);
  const [mes, setMes] = useEstadoRecordado('mes', mesActual());
  // El ATS se presenta por RUC: se elige UNA empresa (la única marcada en el filtro de arriba o, si hay varias, la principal).
  const { emisores, ids, cargado } = useEmpresasContab();
  const [emisorId, setEmisorId] = useState<number | null>(null);
  useEffect(() => {
    if (!cargado || emisorId) return;
    const marcada = ids.length === 1 ? ids[0] : null;
    setEmisorId(marcada ?? emisores.find((e) => e.esPrincipal)?.id ?? emisores[0]?.id ?? null);
  }, [cargado, emisorId, ids, emisores]);
  const empresaElegida = emisores.find((e) => e.id === emisorId);
  const [datos, setDatos] = useState<ValidacionAts | null>(null);
  const [validando, setValidando] = useState(false);
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState('');

  const cf = useColumnFilters<ProblemaAts>(datos?.problemas ?? [], [
    { key: 'nivel', etiqueta: 'Nivel', tipo: 'valores', orden: ['ERROR', 'AVISO'], etiquetasConocidas: NIVEL_LABEL, getValues: (p) => ({ valor: p.nivel, etiqueta: NIVEL_LABEL[p.nivel] }) },
    { key: 'seccion', etiqueta: 'Sección', tipo: 'valores', getValues: (p) => ({ valor: p.seccion, etiqueta: SECCION_LABEL[p.seccion] ?? p.seccion }) },
    { key: 'documento', etiqueta: 'Documento', tipo: 'texto', getValue: (p) => p.documento },
    { key: 'detalle', etiqueta: 'Qué hacer', tipo: 'texto', getValue: (p) => p.detalle },
  ]);
  const columnPrefs = useColumnPreferences('contabilidad-ats-problemas', ['seccion', 'documento', 'detalle']);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_PROBLEMAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-ats-problemas', ['nivel', ...visibles, 'acciones']);

  const errores = datos?.problemas.filter((p) => p.nivel === 'ERROR').length ?? 0;
  const avisos = datos ? datos.problemas.length - errores : 0;
  const puede = !!datos && datos.puedeGenerar && errores === 0;

  async function validar() {
    setValidando(true);
    setError('');
    try { setDatos(await validarAts(mes, emisorId)); } catch (e) { setDatos(null); setError(mensajeDe(e, 'No se pudo validar el ATS. Inténtalo de nuevo.')); } finally { setValidando(false); }
  }
  async function descargar() {
    setBajando(true);
    setError('');
    try { descargarBlob(await getXmlAts(mes, emisorId), `ATS-${empresaElegida?.ruc || emisorId}-${mes}.xml`); } catch (e) { setError(await mensajeDeBlob(e, 'No se pudo generar el XML. Inténtalo de nuevo.')); } finally { setBajando(false); }
  }
  const cambiarMes = (m: string) => { setMes(m); setDatos(null); setError(''); cf.limpiar(); };
  const cambiarEmpresa = (id: number) => { setEmisorId(id); setDatos(null); setError(''); cf.limpiar(); };

  const c = datos?.resumen.compras;
  const v = datos?.resumen.ventas;
  const nc = datos?.resumen.notasCredito;
  const fila = (etiqueta: string, valor: number, fuerte = false) => (
    <tr style={fuerte ? { fontWeight: 700 } : undefined}><td>{etiqueta}</td><td style={num}>{dinero(valor)}</td></tr>
  );

  return (
    <div className="dash-pila">
      <p style={{ margin: 0, fontSize: 13, color: '#4a5568' }}>
        ATS: el anexo mensual de compras y ventas que se presenta al SRI.
        <AyudaTermino titulo="ATS (Anexo Transaccional Simplificado)">Es el reporte del mes con todas tus compras, ventas y retenciones que el SRI pide a quien lleva contabilidad. Aquí se revisa que no falte ni sobre nada antes de descargar el archivo XML y subirlo al portal del SRI.</AyudaTermino>
      </p>
      <div className="dash-barra">
        <FilterField label="Empresa (RUC)">
          <SelectPropio className="filter-select" value={emisorId ?? ''} onChange={(e) => cambiarEmpresa(Number(e.target.value))} aria-label="Empresa del ATS"
            title="El ATS se presenta por RUC: se arma solo con lo de esta empresa">
            {emisores.map((e) => <option key={e.id} value={e.id}>{e.nombre}{e.ruc ? ` · ${e.ruc}` : ''}</option>)}
          </SelectPropio>
        </FilterField>
        <FilterField label="Mes">
          <SelectPropio className="filter-select" value={mes} onChange={(e) => cambiarMes(e.target.value)} aria-label="Mes del ATS">
            {meses.map((m) => <option key={m} value={m}>{etiquetaMes(m)}</option>)}
          </SelectPropio>
        </FilterField>
        <button type="button" className="btn-secondary" onClick={validar} disabled={validando || !emisorId} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={15} /> {validando ? 'Validando…' : 'Validar'}
        </button>
        <button type="button" className={puede ? 'auth-btn' : 'btn-secondary'} onClick={descargar} disabled={!puede || bajando}
          title={!datos ? 'Primero valida el mes' : puede ? undefined : `Corrige primero ${errores} ${errores === 1 ? 'problema' : 'problemas'}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Download size={15} /> {bajando ? 'Generando…' : 'Descargar XML del ATS'}
          {datos && !puede && errores > 0 && <span style={{ fontWeight: 400 }}> · Corrige primero {errores} {errores === 1 ? 'problema' : 'problemas'}</span>}
        </button>
      </div>
      <div className="dash-aviso" role="status">
        <span><strong>Qué no incluye:</strong> exportaciones, reembolsos, pagos al exterior, ICE, partes relacionadas, comprobantes electrónicos emitidos fuera de esta app (no los conoce) ni anulados de facturas internas. Revisa el XML en el DIMM del SRI antes de subirlo. <AyudaTermino titulo="DIMM">Es el programa gratuito del SRI (DIMM Formularios) donde se cargan los anexos antes de enviarlos: lo abres, importas el XML y él avisa si algo no cuadra.</AyudaTermino></span>
      </div>
      <ErrorBanner mensaje={error} />

      {!datos && !validando && !error && (
        <p style={{ margin: 0, color: '#718096', fontSize: 13 }}>Elige el mes y pulsa «Validar»: se revisan las compras, ventas y retenciones y se te dice qué corregir antes de descargar el XML.</p>
      )}

      {datos && c && v && nc && (
        <>
          <div className="ats-informante">
            <span>Informante: <strong>{datos.informante.razonSocial || 'Sin razón social'}</strong></span>
            <span>RUC: <strong style={{ fontFamily: 'monospace' }}>{datos.informante.ruc || 'Sin RUC'}</strong></span>
            <span>Establecimientos: <strong>{datos.informante.establecimientos}</strong></span>
            <span>Mes: <strong>{etiquetaMes(datos.mes)}</strong></span>
          </div>
          <KpiFila>
            <Contador titulo="Compras" valor={c.documentos} color="#6b46c1" detalle={`IVA ${dinero(c.montoIva)} · base ${dinero(c.baseImpGrav + c.baseImponible + c.baseNoGraIva + c.baseImpExe)}`} />
            <Contador titulo="Ventas (sin IVA)" valor={dinero(datos.resumen.totalVentas)} color="#2b6cb0" detalle={`${v.documentos} ${v.documentos === 1 ? "documento" : "documentos"} a ${v.clientes} ${v.clientes === 1 ? "cliente" : "clientes"}`} />
            <Contador titulo="Retenciones emitidas" valor={dinero(c.retenidoRenta + c.retenidoIva)} color="#d97706" detalle={`Renta ${dinero(c.retenidoRenta)} · IVA ${dinero(c.retenidoIva)}`} />
            <Contador titulo="Retenciones recibidas" valor={dinero(v.retenidoRenta + v.retenidoIva)} color="#0e7490" detalle={`Renta ${dinero(v.retenidoRenta)} · IVA ${dinero(v.retenidoIva)}`} />
          </KpiFila>

          <div className="tasks-table-wrapper" style={{ flexShrink: 0 }} data-tablas-vivas="off">
            <table className="tasks-table">
              <thead><tr><th>Resumen de {etiquetaMes(datos.mes)}</th><th style={num}>USD</th></tr></thead>
              <tbody>
                {fila('Compras: base con IVA', c.baseImpGrav)}
                {fila('Compras: base 0 %', c.baseImponible)}
                {fila('Compras: no objeto y exentas', c.baseNoGraIva + c.baseImpExe)}
                {fila('Compras: IVA', c.montoIva, true)}
                {fila('Ventas: base con IVA', v.baseImpGrav)}
                {fila('Ventas: base 0 %', v.baseImponible)}
                {fila('Ventas: IVA', v.montoIva)}
                {fila(`Notas de crédito (${nc.documentos})`, nc.total)}
                {fila('Total de ventas del ATS (neto)', datos.resumen.totalVentas, true)}
              </tbody>
            </table>
          </div>
          {datos.resumen.anulados > 0 && <p style={{ margin: 0, color: '#718096', fontSize: 13 }}>{datos.resumen.anulados} {plural(datos.resumen.anulados, 'retención')} {plural(datos.resumen.anulados, 'anulada')} con autorización irán en la sección de anulados.</p>}

          <div className={errores ? 'gasto-nota gasto-nota--error' : avisos ? 'gasto-nota gasto-nota--aviso' : 'gasto-nota'} role="status" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {errores === 0 && <CheckCircle2 size={16} />}
            <span>
              {errores > 0 ? `Hay ${errores} ${errores === 1 ? 'error que impide' : 'errores que impiden'} generar el XML` : 'Sin errores: el XML se puede generar'}
              {avisos > 0 ? ` y ${avisos} ${avisos === 1 ? 'aviso' : 'avisos'}.` : '.'}
            </span>
          </div>

          {datos.problemas.length > 0 && (
            <>
              <div className="filter-bar" style={{ marginTop: 0 }}>
                <div className="filter-bar-fields" />
                <div className="filter-bar-actions">
                  <ColumnPickerMenu columns={COLUMNAS_PROBLEMAS} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
                    fixedLabel="Nivel" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
                  <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
                  <ExportTableButton
                    titulo={`ATS ${mes} detalle de revisión`}
                    columns={[{ key: 'nivel', label: 'Nivel' }, { key: 'seccion', label: 'Sección' }, { key: 'documento', label: 'Documento' }, { key: 'detalle', label: 'Qué hacer' }]}
                    defaultKeys={['nivel', 'seccion', 'documento', 'detalle']} rows={cf.filas}
                    getValue={(p, k) => (k === 'nivel' ? NIVEL_LABEL[p.nivel] : k === 'seccion' ? SECCION_LABEL[p.seccion] ?? p.seccion : k === 'documento' ? p.documento : p.detalle)}
                  />
                </div>
              </div>
              <ChipsFiltros cf={cf} />
              <div className="tasks-table-wrapper" data-tablas-vivas="off" data-viva-en-modal="">
                <table className="tasks-table resizable-table tabla-compacta ats-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                  <thead>
                    <tr>
                      <th style={{ width: 90 }}>Nivel <ColumnFilter cf={cf} col="nivel" orden={cf.ordenDe('nivel')} /></th>
                      {visibles.map((k) => (
                        <th key={k} style={{ width: ANCHO_COL[k] }}>
                          {COLUMNAS_PROBLEMAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                        </th>
                      ))}
                      <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {cf.filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay problemas que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
                    {cf.filas.map((p, i) => (
                      <tr key={i}>
                        <td><span className={`ats-niv ats-niv--${p.nivel}`}>{NIVEL_LABEL[p.nivel]}</span></td>
                        {visibles.map((k) => {
                          switch (k) {
                            case 'seccion': return <td key={k}>{SECCION_LABEL[p.seccion] ?? p.seccion}</td>;
                            case 'documento': return <td key={k} style={{ whiteSpace: 'normal' }}>{p.documento}</td>;
                            case 'detalle': return <td key={k} style={{ whiteSpace: 'normal' }}>{p.detalle}</td>;
                            default: return null;
                          }
                        })}
                        <td className="col-acciones col-acciones--ancha">
                          {p.enlace ? <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => navigate(p.enlace!)}>{p.nivel === 'ERROR' ? 'Corregir' : 'Ver documento'}</button> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
