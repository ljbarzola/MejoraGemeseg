import { conUnidad } from '../../utils/plural';
import { useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { Eye, Wallet } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { getCuentasPorPagar, getCuentasPorPagarExcel, type CuentasPorPagar, type Gasto } from '../../services/contabilidad-gastos.service';
import { ESTADO_PAGO_COLOR, ESTADO_PAGO_LABEL, situacionVencimiento } from '../../utils/gastos';
import { mensajeDe, textoDia } from '../../utils/facturacion';
import ExportTableButton, { tablaExportar } from '../common/ExportTableButton';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';

const num = { textAlign: 'right', fontFamily: 'monospace' } as const;
const COLUMNAS_TABLA = [
  { key: 'empresa', label: 'Empresa' }, { key: 'numero', label: 'Número' }, { key: 'emision', label: 'Emisión' }, { key: 'vence', label: 'Vence' },
  { key: 'total', label: 'Total' }, { key: 'saldo', label: 'Saldo' }, { key: 'estado', label: 'Situación' },
];
const ANCHO_COL: Record<string, number> = { empresa: 130, numero: 160, emision: 105, vence: 105, total: 105, saldo: 105, estado: 230 };
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Cuentas por pagar a hoy (espejo de la cartera de clientes): cuánto se debe, a quién, qué está vencido y qué vence pronto.
 * Arriba el resumen por proveedor (columnas fijas, como los reportes) y abajo los documentos con filtros por columna.
 */
export default function CuentasPorPagarTab({
  puedeEscribir, recarga, onVer, onPagar,
}: { puedeEscribir: boolean; recarga: number; onVer: (id: number) => void; onPagar: (g: Gasto) => void }) {
  // El filtro «Empresas» viaja solo en la consulta; aquí se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();
  const [datos, setDatos] = useState<CuentasPorPagar | null>(null);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');

  useEffect(() => {
    getCuentasPorPagar().then((d) => { setDatos(d); setError(''); }).catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las cuentas por pagar. Inténtalo de nuevo.')));
  }, [recarga, claveEmpresas]);

  const columnPrefs = useColumnPreferences('contabilidad-cuentas-por-pagar', ['empresa', 'numero', 'emision', 'vence', 'total', 'saldo', 'estado']);
  // «Empresa» solo se ofrece cuando hay varias empresas marcadas en el filtro.
  const columnasDisp = variasMarcadas ? COLUMNAS_TABLA : COLUMNAS_TABLA.filter((c) => c.key !== 'empresa');
  const visibles = columnPrefs.visible.filter((k) => columnasDisp.some((c) => c.key === k));
  const cf = useColumnFilters<Gasto>(datos?.documentos ?? [], [
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', vacio: 'Sin empresa', getValues: (g) => g.emisorNombre || null },
    { key: 'proveedor', etiqueta: 'Proveedor', tipo: 'valores', getValues: (g) => g.proveedorNombre },
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (g) => g.numero },
    { key: 'emision', etiqueta: 'Emisión', tipo: 'fecha', soloDia: true, getValue: (g) => g.fechaEmision },
    { key: 'vence', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (g) => g.fechaVencimiento },
    { key: 'total', etiqueta: 'Total', tipo: 'numero', getValue: (g) => g.total, formato: (n) => dinero(n) },
    { key: 'saldo', etiqueta: 'Saldo', tipo: 'numero', getValue: (g) => g.saldo, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Situación', tipo: 'valores', getValues: (g) => ({ valor: g.estadoPago === 'VENCIDO' ? 'V' : 'P', etiqueta: g.estadoPago === 'VENCIDO' ? 'Vencido' : 'Por vencer' }) },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    return q ? cf.filas.filter((g) => sinTildes(`${g.proveedorNombre} ${g.numero}`).includes(q)) : cf.filas;
  }, [cf.filas, busqueda]);


  if (!datos) return <div style={{ marginTop: 16 }}><ErrorBanner mensaje={error} />{!error && <div className="loading-state">Cargando...</div>}</div>;
  const t = datos.totales;
  const cols = visibles.length + 2;
  const acciones = (g: Gasto): RowAction[] => [
    { label: 'Ver detalle', icon: <Eye size={14} />, onClick: () => onVer(g.id) },
    ...(puedeEscribir ? [{ label: 'Registrar pago', icon: <Wallet size={14} />, onClick: () => onPagar(g) }] : []),
  ];

  return (
    <div className="dash-pila" style={{ marginTop: 16 }}>
      <ErrorBanner mensaje={error} />
      {datos.empresas && datos.empresas.length > 0 && <p className="gasto-ayuda" style={{ margin: 0 }}>Empresas incluidas: {datos.empresas.join(', ')}.</p>}
      <KpiFila>
        <Contador titulo="Se debe" valor={dinero(t.total)} color="#b7791f" detalle={`${conUnidad(t.documentos, 'documento', 'documentos')} de ${conUnidad(t.proveedores, 'proveedor', 'proveedores')}`} />
        <Contador titulo="Vencido" valor={dinero(t.vencido)} color="#c53030" detalle="Ya pasó la fecha de pago" />
        <Contador titulo="Por vencer" valor={dinero(t.porVencer)} color="#2b6cb0" detalle="Todavía a tiempo" />
        <Contador titulo="Vence en 7 días" valor={dinero(t.venceEn7)} color="#6b46c1" detalle="Pagar pronto" />
      </KpiFila>

      <div className="dash-barra" style={{ justifyContent: 'space-between' }}>
        <h4 style={{ margin: 0 }}>Por proveedor</h4>
        <ExportTableButton
          etiqueta="Descargar"
          titulo="Cuentas por pagar"
          otrasTablas={[
            tablaExportar('Por proveedor', datos.proveedores, [
              ['Proveedor', (p) => p.proveedorNombre], ['RUC o cédula', (p) => p.proveedorIdentificacion], ['Documentos', (p) => p.documentos],
              ['Vencido', (p) => p.vencido], ['Por vencer', (p) => p.porVencer], ['Saldo', (p) => p.saldo],
              ['Próximo vencimiento', (p) => (p.venceProximo ? textoDia(p.venceProximo) : '')],
            ]),
            tablaExportar('Documentos pendientes', filas, [
              ['Proveedor', (g) => g.proveedorNombre], ['Empresa', (g) => empresaCorta(g.emisorNombre)], ['Número', (g) => g.numero],
              ['Emisión', (g) => textoDia(g.fechaEmision)], ['Vence', (g) => (g.fechaVencimiento ? textoDia(g.fechaVencimiento) : '')],
              ['Total', (g) => g.total], ['Saldo', (g) => g.saldo], ['Estado', (g) => ESTADO_PAGO_LABEL[g.estadoPago]],
            ]),
          ]}
          documento={{
            nombre: 'Informe completo',
            detalle: 'El informe de cuentas por pagar ya armado, con sus totales y la antigüedad.',
            excel: async () => ({ blob: await getCuentasPorPagarExcel(), nombre: `cuentas_por_pagar_${datos.hoy}.xlsx` }),
          }}
        />
      </div>
      <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
        <table className="tasks-table">
          <thead><tr><th>Proveedor</th><th>RUC o cédula</th><th style={num}>Documentos</th><th style={num}>Vencido</th><th style={num}>Por vencer</th><th style={num}>Saldo</th><th>Próximo vencimiento</th></tr></thead>
          <tbody>
            {datos.proveedores.length === 0 && <tr><td colSpan={7} style={{ color: '#a0aec0' }}>No se le debe nada a ningún proveedor.</td></tr>}
            {datos.proveedores.map((p) => (
              <tr key={p.proveedorId}>
                <td><span className="truncate">{p.proveedorNombre}</span></td>
                <td style={{ fontFamily: 'monospace' }}>{p.proveedorIdentificacion}</td>
                <td style={num}>{p.documentos}</td>
                <td style={{ ...num, color: p.vencido > 0 ? '#c53030' : undefined }}>{p.vencido ? dinero(p.vencido) : '—'}</td>
                <td style={num}>{p.porVencer ? dinero(p.porVencer) : '—'}</td>
                <td style={{ ...num, fontWeight: 700 }}>{dinero(p.saldo)}</td>
                <td>{p.venceProximo ? textoDia(p.venceProximo) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="gasto-ayuda" style={{ margin: 0 }}>
        Antigüedad de lo vencido: 1-30 días {dinero(datos.tramos.d1a30)} · 31-60 {dinero(datos.tramos.d31a60)} · 61-90 {dinero(datos.tramos.d61a90)} · más de 90 {dinero(datos.tramos.mas90)}.
      </p>

      <h4 style={{ margin: '4px 0 0' }}>Documentos pendientes</h4>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por proveedor o número..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={columnasDisp} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Proveedor" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={() => { setBusqueda(''); cf.limpiar(); }} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
        <table className="tasks-table tabla-compacta" data-fijas={columnPrefs.fijas}>
          <thead>
            <tr>
              <th style={{ width: 220 }}>Proveedor <ColumnFilter cf={cf} col="proveedor" orden={cf.ordenDe('proveedor')} /></th>
              {visibles.map((k) => (
                <th key={k} style={{ width: ANCHO_COL[k], textAlign: k === 'total' || k === 'saldo' ? 'right' : undefined }}>
                  {COLUMNAS_TABLA.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                </th>
              ))}
              <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {datos.documentos.length === 0 && <tr><td colSpan={cols} style={{ color: '#a0aec0' }}>No hay documentos pendientes de pago.</td></tr>}
            {datos.documentos.length > 0 && filas.length === 0 && <FilaSinResultados columnas={cols} mensaje="No hay documentos que coincidan con los filtros." onLimpiar={() => { setBusqueda(''); cf.limpiar(); }} />}
            {filas.map((g) => (
              <tr key={g.id}>
                <td><button type="button" className="gasto-inline-btn" style={{ fontSize: 13, textDecoration: 'none', color: '#2b6cb0', fontWeight: 600, textAlign: 'left', display: 'block', maxWidth: '100%' }} onClick={() => onVer(g.id)}><span className="truncate">{g.proveedorNombre}</span></button></td>
                {visibles.map((k) => {
                  switch (k) {
                    case 'empresa': return <td key={k}><span className="truncate" title={g.emisorNombre}>{empresaCorta(g.emisorNombre) || '—'}</span></td>;
                    case 'numero': return <td key={k} style={{ fontFamily: 'monospace' }}>{g.numero}</td>;
                    case 'emision': return <td key={k}>{textoDia(g.fechaEmision)}</td>;
                    case 'vence': return <td key={k}>{g.fechaVencimiento ? textoDia(g.fechaVencimiento) : '—'}</td>;
                    case 'total': return <td key={k} style={num}>{dinero(g.total)}</td>;
                    case 'saldo': return <td key={k} style={{ ...num, fontWeight: 700 }}>{dinero(g.saldo)}</td>;
                    case 'estado': return (
                      <td key={k}>
                        <span className="gasto-pastilla" style={{ background: ESTADO_PAGO_COLOR[g.estadoPago] }}>{ESTADO_PAGO_LABEL[g.estadoPago]}</span>{' '}
                        <span style={{ fontSize: 12, color: g.estadoPago === 'VENCIDO' ? '#c53030' : '#718096' }}>{situacionVencimiento(g.diasParaVencer)}</span>
                      </td>
                    );
                    default: return null;
                  }
                })}
                <td className="col-acciones"><RowActionsMenu actions={acciones(g)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
