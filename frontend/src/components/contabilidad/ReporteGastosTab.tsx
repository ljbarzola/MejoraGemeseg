import { conUnidad } from '../../utils/plural';
import { useNavigate } from 'react-router-dom';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import SelectPropio from './SelectPropio';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import ErrorBanner from '../common/ErrorBanner';
import FiltroFecha from '../common/FiltroFecha';
import FilterField from '../common/FilterField';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import {
  getReporteGastos, getReporteGastosExcel, getResultadoGestion, type ReporteGastos, type ResultadoGestion,
} from '../../services/contabilidad-gastos.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { mensajeDe, plural } from '../../utils/facturacion';
import ExportTableButton, { tablaExportar } from '../common/ExportTableButton';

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
const num = { textAlign: 'right', fontFamily: 'monospace' } as const;

function Tabla({ cabeza, children, vacio }: { cabeza: ReactNode; children: ReactNode; vacio: boolean }) {
  return (
    <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
      <table className="tasks-table">{!vacio && <thead>{cabeza}</thead>}<tbody>{children}</tbody></table>
      {vacio && <p style={{ margin: '14px 12px', color: '#a0aec0', fontSize: 13 }}>No hay gastos en este periodo.</p>}
    </div>
  );
}
const CABEZA = <><th style={num}>Gastos</th><th style={num}>Subtotal (sin IVA)</th><th style={num}>IVA</th><th style={num}>Total</th><th style={num}>Por pagar</th></>;
const celdas = (a: { gastos: number; subtotal: number; iva: number; total: number; saldo: number }) => (
  <><td style={num}>{a.gastos}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(a.subtotal)}</td><td style={num}>{dinero(a.iva)}</td><td style={num}>{dinero(a.total)}</td><td style={num}>{a.saldo ? dinero(a.saldo) : '—'}</td></>
);

/**
 * Reporte de gastos (resumen de solo lectura, columnas fijas como los demás reportes de Contabilidad) con su Excel, y el
 * «resultado de gestión» de un mes: lo facturado sin IVA menos los gastos sin IVA. No es el estado de resultados contable.
 */
export default function ReporteGastosTab({ recarga }: { recarga: number }) {
  const navigate = useNavigate();
  // El filtro «Empresas» viaja solo en la consulta; aquí se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas } = useEmpresasContab();
  const meses = useMemo(ultimosMeses, []);
  const [mes, setMes] = useEstadoRecordado('mes', mesActual());
  const [resultado, setResultado] = useState<ResultadoGestion | null>(null);
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo', { atajo: '90', ...rangoDeAtajo('90') });
  const [datos, setDatos] = useState<ReporteGastos | null>(null);
  const [error, setError] = useState('');
  const valido = !!periodo.desde && !!periodo.hasta && periodo.desde <= periodo.hasta;

  useEffect(() => {
    getResultadoGestion(mes).then(setResultado).catch((e) => setError(mensajeDe(e, 'No se pudo calcular el resultado del mes.')));
  }, [mes, recarga, claveEmpresas]);
  useEffect(() => {
    if (!valido) return;
    getReporteGastos({ desde: periodo.desde, hasta: periodo.hasta }).then((d) => { setDatos(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar el reporte. Inténtalo de nuevo.')));
  }, [periodo.desde, periodo.hasta, valido, recarga, claveEmpresas]);


  // «Qué gasto creció»: el mes elegido contra el anterior, rubro por rubro. Si el mes aún no termina se avisa.
  const [compara, setCompara] = useState<{ actual: ReporteGastos; antes: ReporteGastos } | null>(null);
  const mesAnterior = useMemo(() => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7); }, [mes]);
  const diasDe = (m: string) => { const [a, n] = m.split('-').map(Number); return { desde: `${m}-01`, hasta: `${m}-${String(new Date(a, n, 0).getDate()).padStart(2, '0')}` }; };
  useEffect(() => {
    Promise.all([getReporteGastos(diasDe(mes)), getReporteGastos(diasDe(mesAnterior))])
      .then(([actual, antes]) => setCompara({ actual, antes }))
      .catch((e) => { setCompara(null); setError(mensajeDe(e, 'No se pudo comparar con el mes anterior.')); });
  }, [mes, mesAnterior, recarga, claveEmpresas]);
  const cambios = useMemo(() => {
    if (!compara) return [];
    const m = new Map<string, { categoria: string; etiqueta: string; antes: number; actual: number }>();
    for (const c of compara.antes.categorias) m.set(c.categoria, { categoria: c.categoria, etiqueta: c.etiqueta, antes: c.total, actual: 0 });
    for (const c of compara.actual.categorias) m.set(c.categoria, { categoria: c.categoria, etiqueta: c.etiqueta, antes: m.get(c.categoria)?.antes ?? 0, actual: c.total });
    return [...m.values()].sort((a, b) => (b.actual - b.antes) - (a.actual - a.antes));
  }, [compara]);
  const verGastos = (categoria: string, m: string) => navigate(`/contabilidad/gastos?${new URLSearchParams({ ...diasDe(m), categoria })}`);
  const enlace = (texto: string, al: () => void) => (
    <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit' }} onClick={al}>{texto}</button>
  );

  const r = resultado;
  return (
    <div className="dash-pila" style={{ marginTop: 16 }}>
      <ErrorBanner mensaje={error} />
      {datos?.empresas && datos.empresas.length > 0 && <p className="gasto-ayuda" style={{ margin: 0 }}>Empresas incluidas: {datos.empresas.join(', ')}.</p>}
      <div className="dash-barra" style={{ justifyContent: 'space-between' }}>
        <h4 style={{ margin: 0 }}>Resultado de gestión del mes</h4>
        <FilterField label="Mes">
          <SelectPropio className="filter-select" value={mes} onChange={(e) => setMes(e.target.value)}>
            {meses.map((m) => <option key={m} value={m}>{etiquetaMes(m)}</option>)}
          </SelectPropio>
        </FilterField>
      </div>
      {r && (
        <>
          <KpiFila>
            {/* Con notas de crédito la cifra es la neta: se dice de dónde sale para que cuadre con Facturas (verificación 2026-12-07). */}
            <Contador titulo={r.notasCredito > 0 ? 'Facturado neto sin IVA' : 'Facturado sin IVA'} valor={dinero(r.ventasNetas)} color="#2b6cb0"
              detalle={r.notasCredito > 0
                ? `${dinero(r.facturado)} en ${conUnidad(r.facturas, 'factura', 'facturas')} menos ${dinero(r.notasCredito)} en notas de crédito`
                : conUnidad(r.facturas, 'factura emitida', 'facturas emitidas')} />
            <Contador titulo="Gastos sin IVA" valor={dinero(r.gastos)} color="#6b46c1" detalle={`${r.cantidadGastos} comprobantes del mes`} />
            <Contador titulo="Resultado de gestión" valor={`${r.resultado < 0 ? '−' : ''}${dinero(Math.abs(r.resultado))}`} color={r.resultado >= 0 ? '#2f855a' : '#c53030'}
              detalle={r.resultado >= 0 ? 'Facturado menos gastos: a favor' : 'Facturado menos gastos: los gastos fueron mayores'} />
          </KpiFila>
          <p className="gasto-ayuda" style={{ margin: 0 }}>
            Es una cuenta rápida para gerencia (facturado menos gastos, sin IVA); no es lo mismo que «Custodias: cobrado menos pagado al personal» del Dashboard, que compara lo cobrado por viajes de custodia con lo pagado a los custodios. Tampoco es el estado de resultados contable: no incluye lo pagado al personal de custodias, la nómina ni las depreciaciones, y compara sin IVA porque el IVA no es ingreso ni gasto de la empresa.
          </p>
        </>
      )}

      {compara && (
        <>
          <h4 style={{ margin: '4px 0 0' }}>Qué rubro subió o bajó: {etiquetaMes(mes)} contra {etiquetaMes(mesAnterior)}</h4>
          <p className="gasto-ayuda" style={{ margin: 0 }}>
            Con IVA, de lo que más subió a lo que más bajó. Toca un monto para ver esos comprobantes.
            {mes === mesActual() ? ' El mes elegido todavía no termina.' : ''}
          </p>
          <Tabla vacio={cambios.length === 0} cabeza={<tr><th>Rubro</th><th style={num}>{etiquetaMes(mesAnterior)}</th><th style={num}>{etiquetaMes(mes)}</th><th style={num}>Diferencia</th></tr>}>
            {cambios.map((c) => {
              const dif = c.actual - c.antes;
              return (
                <tr key={c.categoria}>
                  <td>{c.etiqueta}</td>
                  <td style={num}>{c.antes ? enlace(dinero(c.antes), () => verGastos(c.categoria, mesAnterior)) : '—'}</td>
                  <td style={num}>{c.actual ? enlace(dinero(c.actual), () => verGastos(c.categoria, mes)) : '—'}</td>
                  <td style={{ ...num, fontWeight: 700, color: dif > 0 ? '#c53030' : dif < 0 ? '#2f855a' : undefined }}>
                    {dif > 0 ? '+' : ''}{dinero(dif)}{c.antes > 0 ? ` (${dif > 0 ? '+' : ''}${Math.round((dif / c.antes) * 100)} %)` : ' (nuevo)'}
                  </td>
                </tr>
              );
            })}
          </Tabla>
        </>
      )}

      <div className="dash-barra" style={{ justifyContent: 'space-between', marginTop: 8 }}>
        <FiltroFecha propio label="Periodo" valor={periodo} onChange={setPeriodo} sinVacio etiquetaPersonalizado="Personalizado" atajos={['quincena', 'mes', 'mes_pasado', '90', 'anio']} title="Fecha de emisión de los comprobantes" />
        <ExportTableButton
          etiqueta="Descargar"
          titulo="Reporte de gastos"
          disabled={!valido}
          disabledTitle="Elige un periodo válido"
          otrasTablas={[
            tablaExportar('Por mes', datos?.meses ?? [], [['Mes', (m) => etiquetaMes(m.mes)], ['Gastos', (m) => m.gastos], ['Subtotal (sin IVA)', (m) => m.subtotal], ['IVA', (m) => m.iva], ['Total', (m) => m.total], ['Por pagar', (m) => m.saldo]]),
            tablaExportar('Por rubro', datos?.categorias ?? [], [['Rubro', (x) => x.etiqueta], ['Gastos', (x) => x.gastos], ['Subtotal (sin IVA)', (x) => x.subtotal], ['IVA', (x) => x.iva], ['Total', (x) => x.total], ['Por pagar', (x) => x.saldo]]),
            tablaExportar('Por proveedor', datos?.proveedores ?? [], [['Proveedor', (x) => x.proveedorNombre], ['RUC o cédula', (x) => x.proveedorIdentificacion], ['Gastos', (a) => a.gastos], ['Subtotal (sin IVA)', (a) => a.subtotal], ['IVA', (a) => a.iva], ['Total', (a) => a.total], ['Por pagar', (a) => a.saldo]]),
            tablaExportar('Viáticos y pasajes por viaje', datos?.viaticosPasajes?.viajes ?? [], [
              ['Viaje o guía', (v) => v.viaje || 'Sin viaje indicado'], ['Comprobantes', (v) => v.gastos], ['Viáticos', (v) => v.viaticos], ['Pasajes', (v) => v.pasajes], ['Total', (v) => v.total],
            ]),
            tablaExportar('Pasajes por medio', datos?.viaticosPasajes?.mediosTransporte ?? [], [
              ['Medio', (m) => m.etiqueta], ['Pasajes', (m) => m.gastos], ['Total sin IVA', (m) => m.total], ['Promedio por pasaje', (m) => m.promedio],
            ]),
          ]}
          documento={{
            nombre: 'Informe completo',
            detalle: 'El reporte de gastos del periodo ya armado, con todas sus hojas.',
            excel: async () => ({ blob: await getReporteGastosExcel({ desde: periodo.desde, hasta: periodo.hasta }), nombre: `gastos_${periodo.desde}_${periodo.hasta}.xlsx` }),
          }}
        />
      </div>
      {datos && (
        <>
          <KpiFila>
            <Contador titulo="Comprobantes" valor={datos.totales.gastos} color="#2b6cb0" detalle="En el periodo, sin anulados" />
            <Contador titulo="Gastado sin IVA" valor={dinero(datos.totales.subtotal)} color="#6b46c1" detalle={`IVA ${dinero(datos.totales.iva)}`} />
            <Contador titulo="Total con IVA" valor={dinero(datos.totales.total)} color="#2b6cb0" detalle="Lo que dicen los comprobantes" />
            <Contador titulo="Aún por pagar" valor={dinero(datos.totales.saldo)} color="#b7791f" detalle="De estos comprobantes" />
          </KpiFila>
          <h4 style={{ margin: '4px 0 0' }}>Por mes</h4>
          <Tabla vacio={datos.meses.length === 0} cabeza={<tr><th>Mes</th>{CABEZA}</tr>}>
            {datos.meses.map((m) => <tr key={m.mes}><td>{etiquetaMes(m.mes)}</td>{celdas(m)}</tr>)}
          </Tabla>
          <h4 style={{ margin: '4px 0 0' }}>Por rubro (categoría)</h4>
          <p className="gasto-ayuda" style={{ margin: 0 }}>De mayor a menor. «Acumulado» suma el peso de cada rubro: los marcados en naranja son los que juntos pasan del 60 % del gasto. La nómina entra cuando esté el rol de pagos en la plataforma.</p>
          <Tabla vacio={datos.categorias.length === 0} cabeza={<tr><th>Rubro</th>{CABEZA}<th style={num}>% del gasto</th><th style={num}>Acumulado</th></tr>}>
            {(() => {
              let acum = 0;
              return datos.categorias.map((c) => {
                const pct = datos.totales.subtotal > 0 ? (c.subtotal / datos.totales.subtotal) * 100 : 0;
                const antes = acum;
                acum += pct;
                // El rubro que cruza el 60 % también cuenta: hasta él se junta ese 60 %.
                const clave = antes < 60;
                return (
                  <tr key={c.categoria} style={clave ? { background: '#fffaf0' } : undefined}>
                    <td>{c.etiqueta}</td>{celdas(c)}
                    <td style={num}>{datos.totales.subtotal > 0 ? `${Math.round(pct)} %` : '—'}</td>
                    <td style={{ ...num, fontWeight: clave ? 700 : undefined, color: clave ? '#b7791f' : undefined }}>{datos.totales.subtotal > 0 ? `${Math.round(acum)} %` : '—'}</td>
                  </tr>
                );
              });
            })()}
          </Tabla>

          <h4 style={{ margin: '4px 0 0' }}>Viáticos y pasajes por viaje</h4>
          <p className="gasto-ayuda" style={{ margin: 0 }}>
            Gastos de «Alimentación y viáticos» y «Pasajes y transporte del personal», sin IVA, agrupados por el viaje o guía que se anotó al registrarlos.
            {datos.viaticosPasajes && datos.viaticosPasajes.sinViaje > 0 && ` ${datos.viaticosPasajes.sinViaje} ${plural(datos.viaticosPasajes.sinViaje, 'comprobante')} no tienen viaje indicado.`}
          </p>
          <Tabla vacio={!datos.viaticosPasajes || datos.viaticosPasajes.viajes.length === 0}
            cabeza={<tr><th>Viaje o guía</th><th style={num}>Comprobantes</th><th style={num}>Viáticos</th><th style={num}>Pasajes</th><th style={num}>Total</th></tr>}>
            {datos.viaticosPasajes?.viajes.map((v) => (
              <tr key={v.viaje || '(sin)'}>
                <td>{v.viaje ? <span className="truncate">{v.viaje}</span> : <span style={{ color: '#718096' }}>Sin viaje indicado</span>}</td>
                <td style={num}>{v.gastos}</td><td style={num}>{v.viaticos ? dinero(v.viaticos) : '—'}</td><td style={num}>{v.pasajes ? dinero(v.pasajes) : '—'}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(v.total)}</td>
              </tr>
            ))}
          </Tabla>
          <h4 style={{ margin: '4px 0 0' }}>Pasajes por medio de transporte</h4>
          <p className="gasto-ayuda" style={{ margin: 0 }}>Para comparar cuánto cuesta cada medio: el promedio es el valor típico de un pasaje con ese medio.</p>
          <Tabla vacio={!datos.viaticosPasajes || datos.viaticosPasajes.mediosTransporte.length === 0}
            cabeza={<tr><th>Medio</th><th style={num}>Pasajes</th><th style={num}>Total sin IVA</th><th style={num}>Promedio por pasaje</th></tr>}>
            {datos.viaticosPasajes?.mediosTransporte.map((m) => (
              <tr key={m.medio || '(sin)'}><td>{m.etiqueta}</td><td style={num}>{m.gastos}</td><td style={num}>{dinero(m.total)}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(m.promedio)}</td></tr>
            ))}
          </Tabla>
          <h4 style={{ margin: '4px 0 0' }}>Por proveedor</h4>
          <Tabla vacio={datos.proveedores.length === 0} cabeza={<tr><th>Proveedor</th><th>RUC o cédula</th>{CABEZA}</tr>}>
            {datos.proveedores.map((p) => (
              <tr key={p.proveedorId}><td><span className="truncate">{p.proveedorNombre}</span></td><td style={{ fontFamily: 'monospace' }}>{p.proveedorIdentificacion}</td>{celdas(p)}</tr>
            ))}
          </Tabla>
        </>
      )}
    </div>
  );
}
