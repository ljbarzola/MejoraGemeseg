import { useCallback, useEffect, useMemo, useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import FilterField from '../common/FilterField';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useToast } from '../../contexts/ToastContext';
import {
  generarFacturasContratos, getContratosDelMes,
  type ContratoDelMes, type GenerarContratosResultado,
} from '../../services/contabilidad.service';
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
 * Pestaña «Contratos»: los contratos de servicio vigentes en el mes. Se marcan los que se quieren facturar y se crean
 * sus borradores de una vez (un borrador por contrato y mes). Nada se emite solo: cada borrador se revisa y se emite aparte.
 */
export default function ContratosMesTab({
  puedeEscribir, version, onAbrir, onCambio,
}: {
  puedeEscribir: boolean;
  version: number;
  onAbrir: (facturaId: number) => void;
  onCambio: () => void;
}) {
  const { showToast } = useToast();
  const meses = useMemo(ultimosMeses, []);
  const [mes, setMes] = useState(meses[0]);
  const [filas, setFilas] = useState<ContratoDelMes[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  const [generando, setGenerando] = useState(false);
  const [resultado, setResultado] = useState<GenerarContratosResultado | null>(null);

  const cargar = useCallback(() => {
    setLoading(true);
    getContratosDelMes(mes)
      .then((d) => { setFilas(d.contratos); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los contratos. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [mes]);
  useEffect(() => { setResultado(null); }, [mes]);
  useEffect(() => { setElegidos(new Set()); cargar(); }, [cargar, version]);

  const cf = useColumnFilters<ContratoDelMes>(filas, [
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (c) => c.clienteNombre },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'texto', getValue: (c) => `${c.titulo} ${c.servicios.join(' ')}` },
    { key: 'valor', etiqueta: 'Valor mensual', tipo: 'numero', getValue: (c) => c.valorMensual ?? 0, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Factura', tipo: 'valores', etiquetasConocidas: ESTADO_LABEL, getValues: (c) => ({ valor: estadoDe(c), etiqueta: ESTADO_LABEL[estadoDe(c)] }) },
  ]);

  const generables = cf.filas.filter((c) => estadoDe(c) === 'SIN_FACTURA');
  const todosMarcados = generables.length > 0 && generables.every((c) => elegidos.has(c.agreementId));
  const alternar = (id: number) => setElegidos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const alternarTodos = () => setElegidos(todosMarcados ? new Set() : new Set(generables.map((c) => c.agreementId)));

  async function generar() {
    setGenerando(true);
    setError('');
    try {
      const r = await generarFacturasContratos(mes, [...elegidos]);
      setResultado(r);
      if (r.creadas.length) showToast(`${r.creadas.length} borrador(es) creado(s)`, 'success');
      onCambio();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudieron crear los borradores. Inténtalo de nuevo.'));
    } finally {
      setGenerando(false);
    }
  }

  const total = [...elegidos].reduce((s, id) => s + (filas.find((c) => c.agreementId === id)?.valorMensual ?? 0), 0);

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <FilterField label="Mes a facturar">
            <select className="filter-select" value={mes} onChange={(e) => setMes(e.target.value)}>
              {meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
            </select>
          </FilterField>
          <p style={{ margin: '0 0 6px', fontSize: 13, color: '#718096', flex: 1, minWidth: 220 }}>
            Contratos de servicio vigentes en el mes. El valor mensual se toma antes de IVA y se suma el 15 %; puedes corregirlo en cada borrador.
          </p>
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
          {puedeEscribir && (
            <button className="auth-btn" disabled={elegidos.size === 0 || generando} onClick={generar} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FilePlus2 size={16} /> {generando ? 'Creando…' : `Crear borradores (${elegidos.size})`}
            </button>
          )}
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      {resultado && (
        <div className="dash-aviso" role="status" style={{ marginBottom: 12 }}>
          <span>
            <strong>{resultado.creadas.length} borrador(es) creado(s) para {nombreMes(resultado.mes)}.</strong>
            {resultado.omitidas.length > 0 && (
              <> No se crearon {resultado.omitidas.length}: {resultado.omitidas.map((o) => `${o.clienteNombre || `contrato ${o.agreementId}`} (${o.motivo})`).join('; ')}</>
            )}
          </span>
        </div>
      )}

      <div className="admin-section">
        {loading && filas.length === 0 ? (
          <div className="loading-state">Cargando contratos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state"><div>No hay contratos de servicio vigentes en {nombreMes(mes)}.</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  {puedeEscribir && (
                    <th style={{ width: 36 }}>
                      <input type="checkbox" checked={todosMarcados} onChange={alternarTodos} disabled={generables.length === 0} aria-label="Marcar todos los que se pueden facturar" />
                    </th>
                  )}
                  <th>Cliente <ColumnFilter cf={cf} col="cliente" orden={cf.ordenDe('cliente')} /></th>
                  <th>Contrato <ColumnFilter cf={cf} col="contrato" orden={cf.ordenDe('contrato')} /></th>
                  <th style={{ textAlign: 'right' }}>Valor mensual <ColumnFilter cf={cf} col="valor" orden={cf.ordenDe('valor')} /></th>
                  <th>Factura <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && (
                  <FilaSinResultados columnas={puedeEscribir ? 6 : 5} mensaje="No hay contratos que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
                )}
                {cf.filas.map((c) => {
                  const est = estadoDe(c);
                  return (
                    <tr key={c.agreementId}>
                      {puedeEscribir && (
                        <td>
                          <input type="checkbox" checked={elegidos.has(c.agreementId)} disabled={est !== 'SIN_FACTURA'} onChange={() => alternar(c.agreementId)} aria-label={`Elegir ${c.clienteNombre}`} />
                        </td>
                      )}
                      <td><span className="truncate" style={{ fontWeight: 600 }} title={c.clienteNombre}>{c.clienteNombre}</span></td>
                      <td><span className="truncate" title={c.servicios.join(', ')}>{c.titulo || c.servicios.join(', ') || `Contrato #${c.agreementId}`}</span></td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{c.valorMensual ? dinero(c.valorMensual) : '—'}</td>
                      <td>
                        {c.factura ? (
                          <span className="status-badge" style={{ background: `${ESTADO_FACTURA_COLOR[c.factura.estado]}1f`, color: ESTADO_FACTURA_COLOR[c.factura.estado] }}>
                            {c.factura.numero ?? ESTADO_FACTURA_LABEL[c.factura.estado]}
                          </span>
                        ) : (
                          <span className="status-badge" style={{ background: est === 'SIN_VALOR' ? '#b7791f1f' : '#71809622', color: est === 'SIN_VALOR' ? '#b7791f' : '#4a5568' }}>{ESTADO_LABEL[est]}</span>
                        )}
                      </td>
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
        {elegidos.size > 0 && <p style={{ margin: '10px 4px 0', fontSize: 13, color: '#718096' }}>Elegidos: {elegidos.size} contrato(s), {dinero(total)} antes de IVA.</p>}
      </div>
    </>
  );
}
