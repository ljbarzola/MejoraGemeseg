import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import FiltroFecha from '../common/FiltroFecha';
import FilterField from '../common/FilterField';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import {
  getReporteGastos, getReporteGastosExcel, getResultadoGestion, type ReporteGastos, type ResultadoGestion,
} from '../../services/contabilidad-gastos.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { mensajeDe } from '../../utils/facturacion';
import { descargarBlob } from '../../utils/archivos';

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
const CABEZA = <><th style={num}>Gastos</th><th style={num}>Sin IVA</th><th style={num}>IVA</th><th style={num}>Total</th><th style={num}>Por pagar</th></>;
const celdas = (a: { gastos: number; subtotal: number; iva: number; total: number; saldo: number }) => (
  <><td style={num}>{a.gastos}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(a.subtotal)}</td><td style={num}>{dinero(a.iva)}</td><td style={num}>{dinero(a.total)}</td><td style={num}>{a.saldo ? dinero(a.saldo) : '—'}</td></>
);

/**
 * Reporte de gastos (resumen de solo lectura, columnas fijas como los demás reportes de Contabilidad) con su Excel, y el
 * «resultado de gestión» de un mes: lo facturado sin IVA menos los gastos sin IVA. No es el estado de resultados contable.
 */
export default function ReporteGastosTab({ recarga }: { recarga: number }) {
  // El filtro «Empresas» viaja solo en la consulta; aquí se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas } = useEmpresasContab();
  const meses = useMemo(ultimosMeses, []);
  const [mes, setMes] = useState(mesActual());
  const [resultado, setResultado] = useState<ResultadoGestion | null>(null);
  const [periodo, setPeriodo] = useState<FiltroFechaValor>({ atajo: 'anio', ...rangoDeAtajo('anio') });
  const [datos, setDatos] = useState<ReporteGastos | null>(null);
  const [error, setError] = useState('');
  const [bajando, setBajando] = useState(false);
  const valido = !!periodo.desde && !!periodo.hasta && periodo.desde <= periodo.hasta;

  useEffect(() => {
    getResultadoGestion(mes).then(setResultado).catch((e) => setError(mensajeDe(e, 'No se pudo calcular el resultado del mes.')));
  }, [mes, recarga, claveEmpresas]);
  useEffect(() => {
    if (!valido) return;
    getReporteGastos({ desde: periodo.desde, hasta: periodo.hasta }).then((d) => { setDatos(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar el reporte. Inténtalo de nuevo.')));
  }, [periodo.desde, periodo.hasta, valido, recarga, claveEmpresas]);

  async function excel() {
    setBajando(true);
    try { descargarBlob(await getReporteGastosExcel({ desde: periodo.desde, hasta: periodo.hasta }), `gastos_${periodo.desde}_${periodo.hasta}.xlsx`); }
    catch { setError('No se pudo generar el Excel. Inténtalo de nuevo.'); } finally { setBajando(false); }
  }

  const r = resultado;
  return (
    <div className="dash-pila" style={{ marginTop: 16 }}>
      <ErrorBanner mensaje={error} />
      {datos?.empresas && datos.empresas.length > 0 && <p className="gasto-ayuda" style={{ margin: 0 }}>Empresas incluidas: {datos.empresas.join(', ')}.</p>}
      <div className="dash-barra" style={{ justifyContent: 'space-between' }}>
        <h4 style={{ margin: 0 }}>Resultado de gestión del mes</h4>
        <FilterField label="Mes">
          <select className="filter-select" value={mes} onChange={(e) => setMes(e.target.value)}>
            {meses.map((m) => <option key={m} value={m}>{etiquetaMes(m)}</option>)}
          </select>
        </FilterField>
      </div>
      {r && (
        <>
          <KpiFila>
            {/* Con notas de crédito la cifra es la neta: se dice de dónde sale para que cuadre con Facturas (verificación 2026-12-07). */}
            <Contador titulo={r.notasCredito > 0 ? 'Facturado neto sin IVA' : 'Facturado sin IVA'} valor={dinero(r.ventasNetas)} color="#2b6cb0"
              detalle={r.notasCredito > 0
                ? `${dinero(r.facturado)} en ${r.facturas} facturas menos ${dinero(r.notasCredito)} en notas de crédito`
                : `${r.facturas} facturas emitidas`} />
            <Contador titulo="Gastos sin IVA" valor={dinero(r.gastos)} color="#6b46c1" detalle={`${r.cantidadGastos} comprobantes del mes`} />
            <Contador titulo="Resultado" valor={`${r.resultado < 0 ? '−' : ''}${dinero(Math.abs(r.resultado))}`} color={r.resultado >= 0 ? '#2f855a' : '#c53030'}
              detalle={r.resultado >= 0 ? 'Facturado menos gastos: a favor' : 'Facturado menos gastos: los gastos fueron mayores'} />
          </KpiFila>
          <p className="gasto-ayuda" style={{ margin: 0 }}>
            Es una cuenta rápida para gerencia, no el estado de resultados contable: no incluye lo pagado al personal de custodias, la nómina ni las depreciaciones, y compara sin IVA porque el IVA no es ingreso ni gasto de la empresa.
          </p>
        </>
      )}

      <div className="dash-barra" style={{ justifyContent: 'space-between', marginTop: 8 }}>
        <FiltroFecha label="Periodo" valor={periodo} onChange={setPeriodo} sinVacio etiquetaPersonalizado="Personalizado" atajos={['mes', 'mes_pasado', '90', 'anio']} title="Fecha de emisión de los comprobantes" />
        <button type="button" className="btn-secondary" onClick={excel} disabled={bajando || !valido} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <FileSpreadsheet size={15} /> {bajando ? 'Generando…' : 'Descargar Excel'}
        </button>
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
          <h4 style={{ margin: '4px 0 0' }}>Por categoría</h4>
          <Tabla vacio={datos.categorias.length === 0} cabeza={<tr><th>Categoría</th>{CABEZA}<th style={num}>% del gasto</th></tr>}>
            {datos.categorias.map((c) => (
              <tr key={c.categoria}><td>{c.etiqueta}</td>{celdas(c)}<td style={num}>{datos.totales.subtotal > 0 ? `${Math.round((c.subtotal / datos.totales.subtotal) * 100)} %` : '—'}</td></tr>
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
