import { useCallback, useEffect, useMemo, useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import FiltroFecha from '../common/FiltroFecha';
import FormModal from '../common/FormModal';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useToast } from '../../contexts/ToastContext';
import { facturarViajes, getViajesPorFacturar, type ViajePorFacturar } from '../../services/contabilidad.service';
import CampoEmpresa from './CampoEmpresa';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { mensajeDe, textoDia } from '../../utils/facturacion';

const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };

/**
 * Pestaña «Viajes»: viajes de custodia que ya llegaron y todavía no están en ninguna factura. Se marcan los de UN cliente,
 * se escribe cuánto se cobra por viaje de cada tipo y se crea un borrador con una línea por tipo (las guías van en las observaciones).
 */
export default function ViajesFacturarTab({
  puedeEscribir, version, onAbrir, onCambio,
}: {
  puedeEscribir: boolean;
  version: number;
  onAbrir: (facturaId: number) => void;
  onCambio: () => void;
}) {
  const [periodo, setPeriodo] = useState<FiltroFechaValor>({ atajo: 'mes', ...rangoDeAtajo('mes') });
  const [viajes, setViajes] = useState<ViajePorFacturar[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  const [precios, setPrecios] = useState(false);
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getViajesPorFacturar({ desde: periodo.desde || undefined, hasta: periodo.hasta || undefined })
      .then((d) => { setViajes(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los viajes. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [periodo.desde, periodo.hasta]);
  useEffect(() => { setElegidos(new Set()); cargar(); }, [cargar, version, claveEmpresas]);

  const cf = useColumnFilters<ViajePorFacturar>(viajes, [
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (v) => v.cliente },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (v) => v.emisorSugeridoNombre ?? 'Por asignar' },
    { key: 'guia', etiqueta: 'Guía', tipo: 'texto', getValue: (v) => v.numeroGuia },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', etiquetasConocidas: TIPO_LABEL, getValues: (v) => ({ valor: v.tipo, etiqueta: TIPO_LABEL[v.tipo] ?? v.tipo }) },
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (v) => v.fecha },
  ]);

  const elegidosLista = viajes.filter((v) => elegidos.has(v.id));
  const clienteElegido = elegidosLista[0]?.cliente ?? null;
  const alternar = (v: ViajePorFacturar) => setElegidos((s) => {
    const n = new Set(s);
    if (n.has(v.id)) n.delete(v.id);
    else if (!clienteElegido || clienteElegido === v.cliente) n.add(v.id);
    return n;
  });
  const tipos = useMemo(() => [...new Set(elegidosLista.map((v) => v.tipo))], [elegidosLista]);

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <p style={{ margin: '0 0 6px', fontSize: 13, color: '#718096', flex: 1, minWidth: 220 }}>
            Viajes que llegaron y aún no están facturados. Marca los de un mismo cliente.
          </p>
          <FiltroFecha label="Fecha del viaje" valor={periodo} onChange={setPeriodo} title="Día de salida del viaje (hora de Ecuador)" />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
          {puedeEscribir && (
            <button className="auth-btn" disabled={elegidos.size === 0} onClick={() => setPrecios(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FilePlus2 size={16} /> Facturar viajes ({elegidos.size})
            </button>
          )}
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && viajes.length === 0 ? (
          <div className="loading-state">Cargando viajes...</div>
        ) : viajes.length === 0 ? (
          <div className="empty-state"><div>No hay viajes por facturar en estas fechas.</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  {puedeEscribir && <th style={{ width: 36 }}><span className="visually-hidden">Elegir</span></th>}
                  <th>Cliente <ColumnFilter cf={cf} col="cliente" orden={cf.ordenDe('cliente')} /></th>
                  {variasMarcadas && <th style={{ width: 130 }}>Empresa <ColumnFilter cf={cf} col="empresa" orden={cf.ordenDe('empresa')} /></th>}
                  <th>Guía <ColumnFilter cf={cf} col="guia" orden={cf.ordenDe('guia')} /></th>
                  <th>Tipo <ColumnFilter cf={cf} col="tipo" orden={cf.ordenDe('tipo')} /></th>
                  <th>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                  <th>Ruta</th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && (
                  <FilaSinResultados columnas={(puedeEscribir ? 6 : 5) + (variasMarcadas ? 1 : 0)} mensaje="No hay viajes que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
                )}
                {cf.filas.map((v) => {
                  const otroCliente = !!clienteElegido && clienteElegido !== v.cliente;
                  return (
                    <tr key={v.id} style={otroCliente ? { opacity: 0.5 } : undefined}>
                      {puedeEscribir && (
                        <td>
                          <input type="checkbox" checked={elegidos.has(v.id)} disabled={otroCliente} onChange={() => alternar(v)}
                            title={otroCliente ? 'Una factura es de un solo cliente' : undefined} aria-label={`Elegir viaje ${v.numeroGuia}`} />
                        </td>
                      )}
                      <td><span className="truncate" style={{ fontWeight: 600 }} title={v.cliente}>{v.cliente}</span></td>
                      {variasMarcadas && (
                        <td>
                          {v.emisorSugeridoNombre
                            ? <span className="truncate" title={`Sugerida por la línea de servicio: ${v.emisorSugeridoNombre}`} style={{ fontStyle: 'italic' }}>{empresaCorta(v.emisorSugeridoNombre)}</span>
                            : <span style={{ color: '#a0aec0' }} title="No se puede deducir: se elige al facturar">Por asignar</span>}
                        </td>
                      )}
                      <td style={{ fontFamily: 'monospace' }}>{v.numeroGuia}</td>
                      <td>{TIPO_LABEL[v.tipo] ?? v.tipo}</td>
                      <td>{textoDia(v.fecha)}</td>
                      <td><span className="truncate" title={`${v.origen} → ${v.destino}`}>{v.origen || '—'} → {v.destino || '—'}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {precios && clienteElegido && (
        <PreciosViajesModal
          cliente={clienteElegido}
          sugerida={elegidosLista.every((v) => v.emisorSugeridoId === elegidosLista[0].emisorSugeridoId) ? elegidosLista[0].emisorSugeridoId : null}
          tipos={tipos}
          cantidades={Object.fromEntries(tipos.map((t) => [t, elegidosLista.filter((v) => v.tipo === t).length]))}
          ids={elegidosLista.map((v) => v.id)}
          onClose={() => setPrecios(false)}
          onCreada={(id) => { setPrecios(false); onCambio(); onAbrir(id); }}
        />
      )}
    </>
  );
}

function PreciosViajesModal({
  cliente, sugerida, tipos, cantidades, ids, onClose, onCreada,
}: {
  cliente: string;
  sugerida: number | null;
  tipos: string[];
  cantidades: Record<string, number>;
  ids: number[];
  onClose: () => void;
  onCreada: (facturaId: number) => void;
}) {
  const { showToast } = useToast();
  const [valores, setValores] = useState<Record<string, string>>({});
  const [emisorId, setEmisorId] = useState<number | null>(sugerida);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function crear() {
    setError('');
    if (!emisorId) { setError('Elige la empresa que factura.'); return; }
    const precios: Record<string, number> = {};
    for (const t of tipos) {
      const n = Number(valores[t]);
      if (valores[t] === undefined || valores[t] === '' || !Number.isFinite(n) || n < 0) { setError(`Indica el precio por viaje de ${TIPO_LABEL[t] ?? t}.`); return; }
      precios[t] = n;
    }
    setGuardando(true);
    try {
      const f = await facturarViajes({ cliente, custodiaIds: ids, precios, emisorId });
      showToast('Borrador creado con los viajes', 'success');
      onCreada(f.id);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo crear la factura. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title="Facturar viajes"
      descripcion={`${ids.length} viaje(s) de ${cliente}. Escribe cuánto cobras por viaje, antes de IVA; se crea un borrador que revisas y emites.`}
      onClose={onClose}
      onSubmit={crear}
      submitLabel="Crear borrador"
      saving={guardando}
      error={error}
      tamano="sm"
    >
      <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa que factura" ayuda="La factura sale con el RUC y la numeración de esta empresa." />
      {tipos.map((t) => (
        <div className="form-group" key={t}>
          <label>Precio por viaje {TIPO_LABEL[t] ?? t} ({cantidades[t]} viaje{cantidades[t] === 1 ? '' : 's'}) *</label>
          <input type="number" min={0} step="0.01" value={valores[t] ?? ''} onChange={(e) => setValores((v) => ({ ...v, [t]: e.target.value }))} placeholder="0.00" />
        </div>
      ))}
    </FormModal>
  );
}
