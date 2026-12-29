import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import SelectPropio from './SelectPropio';
import { Link } from 'react-router-dom';
import { BellRing } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import FormModal from '../common/FormModal';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import {
  enviarRecordatorios, getConfigRecordatorios, getFacturacionDashboard, getFacturasPorCobrar, getHistorialRecordatorios,
  type ConfigRecordatorios, type EnvioRecordatoriosRespuesta, type FacturaPorCobrar, type RecordatorioHistorial,
} from '../../services/contabilidad.service';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { mensajeDe, textoDia, plural } from '../../utils/facturacion';
import { diaEcuador } from '../../utils/rangoFechas';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fechaHora = (iso: string) => {
  const d = new Date(iso.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? iso.slice(0, 16) : d.toLocaleString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const dia = (iso: string) => {
  const d = new Date(iso.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const SITUACION_COLOR: Record<FacturaPorCobrar['situacion'], string> = { VENCIDA: '#c53030', POR_VENCER: '#b7791f' };
const textoDias = (d: number) => (d > 0 ? `Vencida hace ${d} día${d === 1 ? '' : 's'}` : d === 0 ? 'Vence hoy' : `Vence en ${-d} día${d === -1 ? '' : 's'}`);

const badge = (texto: string, color: string) => <span className="status-badge" style={{ background: `${color}1f`, color }}>{texto}</span>;

/**
 * «Por cobrar»: facturas emitidas con saldo que ya vencieron o vencen pronto, con los días de atraso, y el botón
 * «Enviar recordatorio» (una o varias). El texto del correo sale de la plantilla de Configuración y se puede ajustar en cada envío.
 */
const COLS_POR_COBRAR = [
  { key: 'empresa', label: 'Empresa' }, { key: 'cliente', label: 'Cliente' }, { key: 'correo', label: 'Correo' }, { key: 'vence', label: 'Vence' },
  { key: 'dias', label: 'Situación' }, { key: 'saldo', label: 'Saldo' }, { key: 'ultimo', label: 'Último recordatorio' },
];
const ANCHO_POR_COBRAR: Record<string, number> = { empresa: 100, cliente: 150, correo: 130, vence: 95, dias: 140, saldo: 100, ultimo: 120 };
const COLS_ENVIADOS = [
  { key: 'factura', label: 'Factura' }, { key: 'cliente', label: 'Cliente' }, { key: 'destino', label: 'Enviado a' }, { key: 'tipo', label: 'Tipo' },
  { key: 'resultado', label: 'Resultado' }, { key: 'quien', label: 'Enviado por' },
];
const ANCHO_ENVIADOS: Record<string, number> = { factura: 170, cliente: 190, destino: 190, tipo: 110, resultado: 120, quien: 150 };

export function PorCobrarTab({ puedeEscribir, version, onCambio }: { puedeEscribir: boolean; version: number; onCambio: () => void }) {
  const [filas, setFilas] = useState<FacturaPorCobrar[]>([]);
  const [ventana, setVentana] = useState(15);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [enviando, setEnviando] = useState<FacturaPorCobrar[] | null>(null);
  // Todo lo que se debe hoy, venza cuando venza: es la MISMA cifra «Por cobrar» del Dashboard (esta lista solo trae lo vencido o próximo a vencer).
  const [totalDebido, setTotalDebido] = useState<{ monto: number; vencido: number } | null>(null);
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getFacturasPorCobrar(ventana)
      .then((d) => { setFilas(d); setError(''); setElegidas(new Set()); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las facturas por cobrar. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
    getFacturacionDashboard({ mes: diaEcuador().slice(0, 7) })
      .then((d) => setTotalDebido({ monto: d.porCobrar, vencido: d.vencido }))
      .catch((err) => { console.error(err); setTotalDebido(null); });
  }, [ventana, claveEmpresas]);
  useEffect(cargar, [cargar, version]);

  const columnPrefs = useColumnPreferences('contabilidad-por-cobrar', ['empresa', 'cliente', 'correo', 'vence', 'dias', 'saldo', 'ultimo']);
  const columnasDisp = variasMarcadas ? COLS_POR_COBRAR : COLS_POR_COBRAR.filter((c) => c.key !== 'empresa');
  const colsVis = columnPrefs.visible.filter((k) => columnasDisp.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-por-cobrar', [...(puedeEscribir ? ['sel'] : []), 'factura', ...colsVis, ...(puedeEscribir ? ['acciones'] : [])]);

  const cf = useColumnFilters<FacturaPorCobrar>(filas, [
    { key: 'factura', etiqueta: 'Factura', tipo: 'texto', getValue: (f) => f.numero },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (f) => f.emisorNombre ?? 'Sin empresa' },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (f) => f.clienteNombre },
    { key: 'correo', etiqueta: 'Correo', tipo: 'valores', vacio: 'Sin correo', getValues: (f) => f.clienteEmail || null },
    { key: 'vence', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaVencimiento.slice(0, 10) },
    { key: 'dias', etiqueta: 'Situación', tipo: 'numero', getValue: (f) => f.diasAtraso },
    { key: 'saldo', etiqueta: 'Saldo', tipo: 'numero', getValue: (f) => f.saldo, formato: (n) => dinero(n) },
    {
      key: 'ultimo', etiqueta: 'Último recordatorio', tipo: 'valores', vacio: 'Sin recordatorios',
      getValues: (f) => (f.ultimoRecordatorio ? { valor: f.ultimoRecordatorio.slice(0, 10), etiqueta: dia(f.ultimoRecordatorio) } : null),
    },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const visibles = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((f) => sinTildes([f.numero, f.clienteNombre, f.clienteEmail].filter(Boolean).join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  const resumen = useMemo(() => {
    const venc = filas.filter((f) => f.situacion === 'VENCIDA');
    const prox = filas.filter((f) => f.situacion === 'POR_VENCER');
    return {
      vencidas: venc.length, montoVencido: venc.reduce((s, f) => s + f.saldo, 0),
      porVencer: prox.length, montoPorVencer: prox.reduce((s, f) => s + f.saldo, 0),
      sinCorreo: filas.filter((f) => !f.clienteEmail).length,
    };
  }, [filas]);

  const marcadas = visibles.filter((f) => elegidas.has(f.facturaId));
  const todasMarcadas = visibles.length > 0 && visibles.every((f) => elegidas.has(f.facturaId));
  const alternar = (id: number) => setElegidas((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const alternarTodas = () => setElegidas(todasMarcadas ? new Set() : new Set(visibles.map((f) => f.facturaId)));

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div style={{ marginTop: 16 }}>
        <KpiFila>
          {totalDebido && <Contador titulo="Total por cobrar" valor={dinero(totalDebido.monto)} color="#2b6cb0" detalle={totalDebido.monto > resumen.montoVencido + resumen.montoPorVencer + 0.004 ? 'Incluye lo que vence más adelante' : 'Todo lo que se debe hoy'} />}
          <Contador titulo="Vencidas" valor={dinero(resumen.montoVencido)} color="#c53030" detalle={`${resumen.vencidas} ${plural(resumen.vencidas, 'factura')} con atraso`} />
          <Contador titulo={`Por vencer (${ventana} días)`} valor={dinero(resumen.montoPorVencer)} color="#b7791f" detalle={`${resumen.porVencer} ${plural(resumen.porVencer, 'factura')}`} />
          <Contador titulo="Sin correo del cliente" valor={resumen.sinCorreo} color={resumen.sinCorreo ? '#c05621' : '#718096'} detalle="No se les puede enviar recordatorio" />
        </KpiFila>
      </div>

      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por factura, cliente o correo..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
          />
          <SelectPropio className="filter-select" value={ventana} onChange={(e) => setVentana(Number(e.target.value))} aria-label="Incluir facturas que vencen en los próximos días" title="Además de las vencidas, incluye las que vencen dentro de este plazo">
            <option value={7}>Vencidas y por vencer en 7 días</option>
            <option value={15}>Vencidas y por vencer en 15 días</option>
            <option value={30}>Vencidas y por vencer en 30 días</option>
            <option value={90}>Vencidas y por vencer en 90 días</option>
            <option value={0}>Solo vencidas</option>
          </SelectPropio>
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={columnasDisp} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Factura" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          {puedeEscribir && (
            <button className="auth-btn" disabled={marcadas.length === 0} onClick={() => setEnviando(marcadas)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <BellRing size={16} /> Enviar recordatorio{marcadas.length ? ` (${marcadas.length})` : ''}
            </button>
          )}
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && filas.length === 0 ? (
          <div className="loading-state">Cargando facturas por cobrar...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state"><div>{totalDebido && totalDebido.monto > 0.004
            ? `${ventana === 0 ? 'Ninguna factura está vencida.' : `Ninguna factura está vencida ni vence en los próximos ${ventana} días.`} Hay ${dinero(totalDebido.monto)} por cobrar que vence más adelante: amplía el plazo de arriba para verlas.`
            : 'No hay facturas por cobrar. Todo está al día.'}</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  {puedeEscribir && (
                    <th style={{ width: 36 }}>
                      <input type="checkbox" checked={todasMarcadas} onChange={alternarTodas} aria-label="Marcar todas las facturas de la lista" />
                    </th>
                  )}
                  <th style={{ width: 140 }}>Factura <ColumnFilter cf={cf} col="factura" orden={cf.ordenDe('factura')} /></th>
                  {colsVis.map((k) => (
                    <th key={k} style={{ width: ANCHO_POR_COBRAR[k], textAlign: k === 'saldo' ? 'right' : undefined }}>
                      {columnasDisp.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  {puedeEscribir && <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && (
                  <FilaSinResultados columnas={colsVis.length + 1 + (puedeEscribir ? 2 : 0)} mensaje="No hay facturas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {visibles.map((f) => (
                  <tr key={f.facturaId}>
                    {puedeEscribir && (
                      <td><input type="checkbox" checked={elegidas.has(f.facturaId)} onChange={() => alternar(f.facturaId)} aria-label={`Elegir ${f.numero ?? 'factura'}`} /></td>
                    )}
                    <td style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{f.numero ?? '—'}</td>
                    {colsVis.map((k) => {
                      switch (k) {
                        case 'empresa': return <td key={k}><span className="truncate" title={f.emisorNombre ?? ''}>{empresaCorta(f.emisorNombre) || '—'}</span></td>;
                        case 'cliente': return <td key={k}><span className="truncate" title={f.clienteNombre}>{f.clienteNombre}</span></td>;
                        case 'correo': return <td key={k}>{f.clienteEmail ? <span className="truncate" title={f.clienteEmail}>{f.clienteEmail}</span> : <span style={{ color: '#c05621', fontSize: 12.5 }}>Sin correo</span>}</td>;
                        case 'vence': return <td key={k}>{textoDia(f.fechaVencimiento)}</td>;
                        case 'dias': return <td key={k}>{badge(textoDias(f.diasAtraso), SITUACION_COLOR[f.situacion])}</td>;
                        case 'saldo': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(f.saldo)}</td>;
                        case 'ultimo': return <td key={k}>{f.ultimoRecordatorio ? <span title={`${f.recordatorios} ${plural(f.recordatorios, 'enviado')}`}>{dia(f.ultimoRecordatorio)} <span style={{ color: '#718096', fontSize: 12 }}>({f.recordatorios})</span></span> : <span style={{ color: '#a0aec0' }}>—</span>}</td>;
                        default: return null;
                      }
                    })}
                    {puedeEscribir && (
                      <td className="col-acciones">
                        <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }} onClick={() => setEnviando([f])}>
                          <BellRing size={13} /> Enviar recordatorio
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {enviando && (
        <EnviarRecordatorioModal
          facturas={enviando}
          onClose={() => setEnviando(null)}
          onHecho={() => { setEnviando(null); cargar(); onCambio(); }}
        />
      )}
    </>
  );
}

/** Ventana de envío: muestra a quién sale, el texto de la plantilla (ajustable solo para este envío) y el resultado de cada factura. */
function EnviarRecordatorioModal({ facturas, onClose, onHecho }: { facturas: FacturaPorCobrar[]; onClose: () => void; onHecho: () => void }) {
  const [cfg, setCfg] = useState<ConfigRecordatorios | null>(null);
  const [personalizar, setPersonalizar] = useState(false);
  const [asunto, setAsunto] = useState('');
  const [cuerpo, setCuerpo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState<EnvioRecordatoriosRespuesta | null>(null);

  useEffect(() => {
    getConfigRecordatorios().then((c) => { setCfg(c); setAsunto(c.asuntoVencida); setCuerpo(c.cuerpoVencida); }).catch(() => setError('No se pudo cargar la plantilla. Inténtalo de nuevo.'));
  }, []);

  const sinCorreo = facturas.filter((f) => !f.clienteEmail);
  const primera = facturas[0];
  const vencida = primera.situacion === 'VENCIDA';
  const plantilla = cfg ? (vencida ? { asunto: cfg.asuntoVencida, cuerpo: cfg.cuerpoVencida } : { asunto: cfg.asuntoPorVencer, cuerpo: cfg.cuerpoPorVencer }) : null;
  const rellenar = (t: string) => t
    .replace(/\{cliente\}/g, primera.clienteNombre).replace(/\{numero\}/g, primera.numero ?? '').replace(/\{saldo\}/g, primera.saldo.toFixed(2))
    .replace(/\{total\}/g, primera.total.toFixed(2)).replace(/\{vence\}/g, textoDia(primera.fechaVencimiento)).replace(/\{dias\}/g, String(Math.abs(primera.diasAtraso)))
    .replace(/\{empresa\}/g, 'tu empresa');

  async function enviar() {
    setError('');
    if (personalizar && (!asunto.trim() || !cuerpo.trim())) { setError('Escribe el asunto y el mensaje, o desmarca «Cambiar el texto de este envío».'); return; }
    setEnviando(true);
    try {
      setResultado(await enviarRecordatorios({ facturaIds: facturas.map((f) => f.facturaId), ...(personalizar ? { asunto: asunto.trim(), cuerpo: cuerpo.trim() } : {}) }));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudieron enviar los recordatorios. Inténtalo de nuevo.'));
    } finally {
      setEnviando(false);
    }
  }

  if (resultado) {
    const color = { ENVIADO: '#2f855a', OMITIDO: '#b7791f', ERROR: '#c53030' };
    const label = { ENVIADO: 'Enviado', OMITIDO: 'No enviado', ERROR: 'Falló' };
    return (
      <div className="modal-overlay" onClick={onHecho}>
        <div className="modal modal-ventas-md" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header"><h3>Resultado del envío</h3></div>
          <div className="modal-body">
            <p style={{ margin: 0, fontWeight: 700 }}>
              {resultado.enviados} {plural(resultado.enviados, 'enviado')}{resultado.omitidos ? `, ${resultado.omitidos} no ${plural(resultado.omitidos, 'enviado')}` : ''}{resultado.errores ? `, ${resultado.errores} con error` : ''}.
            </p>
            <div className="tasks-table-wrapper" style={{ maxHeight: 280, overflow: 'auto' }}>
              <table className="tasks-table tabla-compacta">
                <tbody>
                  {resultado.resultados.map((r) => (
                    <tr key={r.facturaId}>
                      <td style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{r.numero ?? '—'}</td>
                      <td>{r.cliente}</td>
                      <td>{badge(label[r.estado], color[r.estado])}</td>
                      <td style={{ fontSize: 12.5, color: '#4a5568' }}>{r.mensaje}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="modal-actions"><button type="button" className="auth-btn" onClick={onHecho}>Listo</button></div>
        </div>
      </div>
    );
  }

  return (
    <FormModal avisarAlDescartar
      title="Enviar recordatorio de cobro"
      descripcion={facturas.length === 1 ? `Factura ${primera.numero ?? ''} de ${primera.clienteNombre}.` : `${facturas.length} facturas seleccionadas. Cada cliente recibe su propio correo con la factura adjunta.`}
      onClose={onClose}
      onSubmit={enviar}
      submitLabel={`Enviar ${facturas.length - sinCorreo.length} ${plural(facturas.length - sinCorreo.length, 'correo')}`}
      saving={enviando}
      error={error}
      tamano="md"
      faltan={facturas.length === sinCorreo.length ? [{ id: 'rc-sin-correo', etiqueta: 'Ninguna factura tiene correo del cliente' }] : []}
    >
      {sinCorreo.length > 0 && (
        <div className="dash-aviso" role="status" id="rc-sin-correo">
          <span><strong>{sinCorreo.length} sin correo:</strong> {sinCorreo.map((f) => `${f.clienteNombre} (${f.numero ?? 'factura'})`).join(', ')}. No se les enviará; completa el correo del cliente en la factura.</span>
        </div>
      )}
      {!cfg ? <div className="loading-state">Cargando plantilla...</div> : (
        <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={personalizar} onChange={(e) => setPersonalizar(e.target.checked)} />
            Cambiar el texto de este envío (no modifica la plantilla)
          </label>
          {personalizar ? (
            <>
              <div className="form-group">
                <label htmlFor="rc-asunto">Asunto</label>
                <input id="rc-asunto" value={asunto} onChange={(e) => setAsunto(e.target.value)} maxLength={200} />
              </div>
              <div className="form-group">
                <label htmlFor="rc-cuerpo">Mensaje</label>
                <textarea id="rc-cuerpo" className="form-textarea" rows={9} value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} maxLength={4000} />
                <p style={{ fontSize: 12, color: '#718096', margin: '4px 0 0' }}>Puedes usar {cfg.variables.join(' ')}: se reemplazan por los datos de cada factura.</p>
              </div>
            </>
          ) : plantilla && (
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, background: '#f7fafc' }}>
              <div style={{ fontSize: 12, color: '#718096', marginBottom: 4 }}>
                Así se verá{facturas.length > 1 ? ' (con los datos de la primera factura; cada una usa los suyos y su plantilla: vencida o por vencer)' : ''}:
              </div>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>{rellenar(plantilla.asunto)}</div>
              <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, color: '#2d3748' }}>{rellenar(plantilla.cuerpo)}</div>
            </div>
          )}
          <p style={{ margin: 0, fontSize: 12.5, color: '#718096' }}>
            Sale desde el correo de envío de Contabilidad (Configuración → Correo de envío). La plantilla se cambia en <Link to="/contabilidad/configuracion?pestana=recordatorios">Configuración → Recordatorios de cobro</Link>.
          </p>
        </>
      )}
    </FormModal>
  );
}

/** «Recordatorios enviados»: cuándo salió cada recordatorio, a quién y con qué resultado (manuales y automáticos). */
export function RecordatoriosEnviadosTab({ version }: { version: number }) {
  const [filas, setFilas] = useState<RecordatorioHistorial[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda2', '');
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();

  useEffect(() => {
    setLoading(true);
    getHistorialRecordatorios()
      .then((d) => { setFilas(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar el historial. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [version, claveEmpresas]);

  const columnPrefs = useColumnPreferences('contabilidad-recordatorios-enviados', ['factura', 'cliente', 'destino', 'tipo', 'resultado', 'quien']);
  const colsVis = columnPrefs.visible.filter((k) => COLS_ENVIADOS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-recordatorios-enviados', ['fecha', ...colsVis]);
  const ESTADO: Record<RecordatorioHistorial['estado'], string> = { ENVIADO: 'Enviado', OMITIDO: 'No enviado', ERROR: 'Falló' };
  const ESTADO_COLOR: Record<RecordatorioHistorial['estado'], string> = { ENVIADO: '#2f855a', OMITIDO: '#b7791f', ERROR: '#c53030' };
  const cf = useColumnFilters<RecordatorioHistorial>(filas, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (f) => f.createdAt.slice(0, 10) },
    { key: 'factura', etiqueta: 'Factura', tipo: 'texto', getValue: (f) => f.facturaNumero },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (f) => f.clienteNombre },
    { key: 'destino', etiqueta: 'Enviado a', tipo: 'texto', getValue: (f) => f.destinatario },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (f) => ({ valor: f.tipo, etiqueta: f.tipo === 'AUTO' ? 'Automático' : 'Manual' }) },
    { key: 'resultado', etiqueta: 'Resultado', tipo: 'valores', etiquetasConocidas: ESTADO, getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO[f.estado] }) },
    { key: 'quien', etiqueta: 'Enviado por', tipo: 'valores', vacio: 'Sistema', getValues: (f) => f.enviadoPor },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const visibles = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((f) => sinTildes([f.facturaNumero, f.clienteNombre, f.destinatario].filter(Boolean).join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por factura, cliente o correo..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={COLS_ENVIADOS} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Fecha" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="admin-section">
        {loading && filas.length === 0 ? (
          <div className="loading-state">Cargando historial...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state"><div>Todavía no se ha enviado ningún recordatorio.</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 150 }}>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                  {colsVis.map((k) => (
                    <th key={k} style={{ width: ANCHO_ENVIADOS[k] }}>
                      {COLS_ENVIADOS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && <FilaSinResultados columnas={colsVis.length + 1} mensaje="No hay recordatorios que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                {visibles.map((f) => (
                  <tr key={f.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fechaHora(f.createdAt)}</td>
                    {colsVis.map((k) => {
                      switch (k) {
                        case 'factura': return (
                          <td key={k} style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ fontFamily: 'monospace' }}>{f.facturaNumero ?? '—'}</span>
                      {variasMarcadas && f.emisorNombre && <div style={{ fontSize: 11, color: '#718096' }}>{f.emisorNombre}</div>}
                    </td>
                        );
                        case 'cliente': return <td key={k}><span className="truncate" title={f.clienteNombre}>{f.clienteNombre}</span></td>;
                        case 'destino': return <td key={k}><span className="truncate" title={f.destinatario}>{f.destinatario || '—'}</span></td>;
                        case 'tipo': return <td key={k}>{f.tipo === 'AUTO' ? 'Automático' : 'Manual'}</td>;
                        case 'resultado': return <td key={k} title={f.error || undefined}>{badge(ESTADO[f.estado], ESTADO_COLOR[f.estado])}</td>;
                        case 'quien': return <td key={k}><span className="truncate">{f.enviadoPor ?? 'Sistema'}</span></td>;
                        default: return null;
                      }
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
