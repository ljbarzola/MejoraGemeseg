import { useCallback, useEffect, useMemo, useState } from 'react';
import SelectPropio from './SelectPropio';
import { FilePlus2 } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import FilterField from '../common/FilterField';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { dinero } from '../ventas/dashboard/DashboardBits';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import FacturarMesModal from './FacturarMesModal';
import { getContratosDelMes, type ContratoDelMes } from '../../services/contabilidad.service';
import { ESTADO_FACTURA_COLOR, ESTADO_FACTURA_LABEL, hoyIso, mensajeDe } from '../../utils/facturacion';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** Los últimos 12 meses (el actual primero). */
function ultimosMeses(): string[] {
  const [y, m] = hoyIso().split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(y, m - 1 - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

type EstadoContrato = 'SIN_FACTURA' | 'BORRADOR' | 'EMITIDA' | 'SIN_VALOR';
const ESTADO_LABEL: Record<EstadoContrato, string> = { SIN_FACTURA: 'Sin facturar', BORRADOR: 'Borrador', EMITIDA: 'Facturado', SIN_VALOR: 'Sin valor mensual' };
const estadoDe = (c: ContratoDelMes): EstadoContrato => (c.factura ? (c.factura.estado === 'EMITIDA' ? 'EMITIDA' : 'BORRADOR') : !c.valorMensual ? 'SIN_VALOR' : 'SIN_FACTURA');

/**
 * Pestaña «Contratos»: los contratos de servicio vigentes en el mes y si ya tienen factura. «Facturar el mes» abre la vista
 * previa por cliente donde se revisan, quitan o ajustan los valores y se crean los borradores (uno por cliente y mes).
 * Nada se emite solo: cada borrador se revisa y se emite aparte.
 */
const COLUMNAS_TABLA = [
  { key: 'empresa', label: 'Empresa' }, { key: 'contrato', label: 'Contrato' }, { key: 'valor', label: 'Valor mensual' }, { key: 'estado', label: 'Factura' },
];

export default function ContratosMesTab({
  puedeEscribir, version, onAbrir, onCambio,
}: {
  puedeEscribir: boolean;
  version: number;
  onAbrir: (facturaId: number) => void;
  onCambio: () => void;
}) {
  const meses = useMemo(ultimosMeses, []);
  const [mes, setMes] = useState(meses[0]);
  const [filas, setFilas] = useState<ContratoDelMes[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [facturando, setFacturando] = useState(false);
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getContratosDelMes(mes)
      .then((d) => { setFilas(d.contratos); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los contratos. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [mes, claveEmpresas]);
  useEffect(() => { cargar(); }, [cargar, version]);

  const columnPrefs = useColumnPreferences('contabilidad-contratos-mes', ['empresa', 'contrato', 'valor', 'estado']);
  const columnasDisp = variasMarcadas ? COLUMNAS_TABLA : COLUMNAS_TABLA.filter((c) => c.key !== 'empresa');
  const visibles = columnPrefs.visible.filter((k) => columnasDisp.some((c) => c.key === k));
  const cf = useColumnFilters<ContratoDelMes>(filas, [
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (c) => c.clienteNombre },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (c) => c.emisorNombre ?? 'Por asignar' },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'texto', getValue: (c) => `${c.titulo} ${c.servicios.join(' ')}` },
    { key: 'valor', etiqueta: 'Valor mensual', tipo: 'numero', getValue: (c) => c.valorMensual ?? 0, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Factura', tipo: 'valores', etiquetasConocidas: ESTADO_LABEL, getValues: (c) => ({ valor: estadoDe(c), etiqueta: ESTADO_LABEL[estadoDe(c)] }) },
  ]);

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <FilterField label="Mes a facturar">
            <SelectPropio className="filter-select" value={mes} onChange={(e) => setMes(e.target.value)}>
              {meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
            </SelectPropio>
          </FilterField>
          <p style={{ margin: '0 0 6px', fontSize: 13, color: '#718096', flex: 1, minWidth: 220 }}>
            Contratos de servicio vigentes en el mes. El valor mensual se toma de cada contrato antes de IVA y se suma el 15 %. «Facturar el mes» te deja revisarlo, ajustarlo o escribirlo si falta, antes de crear los borradores.
          </p>
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={columnasDisp} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Cliente" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
          {puedeEscribir && (
            <button className="auth-btn" onClick={() => setFacturando(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FilePlus2 size={16} /> Facturar el mes
            </button>
          )}
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && filas.length === 0 ? (
          <div className="loading-state">Cargando contratos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state"><div>No hay contratos de servicio vigentes en {nombreMes(mes)}.</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table" data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th>Cliente <ColumnFilter cf={cf} col="cliente" orden={cf.ordenDe('cliente')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: k === 'empresa' ? 150 : undefined, textAlign: k === 'valor' ? 'right' : undefined }}>
                      {columnasDisp.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay contratos que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
                )}
                {cf.filas.map((c) => {
                  const est = estadoDe(c);
                  return (
                    <tr key={c.agreementId}>
                      <td><span className="truncate" style={{ fontWeight: 600 }} title={c.clienteNombre}>{c.clienteNombre}</span></td>
                      {visibles.map((k) => {
                        switch (k) {
                          case 'empresa': return (
                            <td key={k}>
                              {c.emisorNombre
                            ? <span className="truncate" title={c.empresaSugerida ? `Sugerida por la línea de servicio: ${c.emisorNombre}` : c.emisorNombre} style={c.empresaSugerida ? { fontStyle: 'italic' } : undefined}>{empresaCorta(c.emisorNombre)}</span>
                            : <span style={{ color: '#a0aec0' }}>Por asignar</span>}
                            </td>
                          );
                          case 'contrato': return (
                            <td key={k}><span className="truncate" title={c.servicios.join(', ')}>{c.titulo || c.servicios.join(', ') || `Contrato #${c.agreementId}`}</span></td>
                          );
                          case 'valor': return (
                            <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{c.valorMensual ? dinero(c.valorMensual) : '—'}</td>
                          );
                          case 'estado': return (
                            <td key={k}>
                        {c.factura ? (
                          <span className="status-badge" style={{ background: `${ESTADO_FACTURA_COLOR[c.factura.estado]}1f`, color: ESTADO_FACTURA_COLOR[c.factura.estado] }}>
                            {c.factura.numero ?? ESTADO_FACTURA_LABEL[c.factura.estado]}
                          </span>
                        ) : (
                          <span className="status-badge" style={{ background: est === 'SIN_VALOR' ? '#b7791f1f' : '#71809622', color: est === 'SIN_VALOR' ? '#b7791f' : '#4a5568' }}>{ESTADO_LABEL[est]}</span>
                        )}
                      </td>
                          );
                          default: return null;
                        }
                      })}
                      <td className="col-acciones">
                        {c.factura && <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12 }} onClick={() => onAbrir(c.factura!.id)}>Ver</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {facturando && <FacturarMesModal mesInicial={mes} onClose={() => setFacturando(false)} onCreado={onCambio} />}
    </>
  );
}
